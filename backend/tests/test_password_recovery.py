import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

import auth
from main import create_app


class PasswordRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory(prefix="sta-pw-recovery-")
        self.db_path = Path(self.tmpdir.name) / "recovery_test.sqlite3"
        self.db_patch = patch.object(auth, "DB_PATH", self.db_path)
        self.db_patch.start()
        self.env_patch = patch.dict(
            os.environ,
            {
                "SMTP_HOST": "",
                "STA_EXPOSE_DEV_OTP": "true",
            },
            clear=False,
        )
        self.env_patch.start()
        self.app = create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)
        self.env_patch.stop()
        self.db_patch.stop()
        self.tmpdir.cleanup()

    def test_01_full_otp_recovery_by_username_and_email_revokes_all_old_sessions(self):
        # Register user with recovery email
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "linh_dalat",
                "password": "OldPassword123",
                "recovery_email": "Linh.DaLat@Example.com",
            },
        )
        self.assertEqual(reg.status_code, 201)
        old_token_1 = reg.json()["access_token"]
        self.assertEqual(reg.json()["recovery_email"], "linh.dalat@example.com")

        # Open a second active session
        login2 = self.client.post(
            "/api/v1/auth/login",
            json={"username": "linh_dalat", "password": "OldPassword123"},
        )
        self.assertEqual(login2.status_code, 200)
        old_token_2 = login2.json()["access_token"]

        # Step 1: Request OTP by email (case-insensitive)
        req = self.client.post(
            "/api/v1/auth/password-recovery/request",
            json={"identifier": "LINH.DALAT@EXAMPLE.COM"},
        )
        self.assertEqual(req.status_code, 200)
        req_body = req.json()
        self.assertEqual(req_body["delivery_channel"], "LOCAL_PREVIEW")
        self.assertEqual(req_body["masked_email"], "l****t@example.com")
        self.assertRegex(req_body["dev_otp_code"], r"^\d{6}$")

        # Verify raw OTP is NOT stored in plaintext in SQLite
        with closing(sqlite3.connect(self.db_path)) as db:
            stored = db.execute(
                "SELECT otp_hash FROM password_reset_tokens WHERE token_id = ?",
                (req_body["request_id"],),
            ).fetchone()
            self.assertIsNotNone(stored)
            self.assertNotEqual(stored[0], req_body["dev_otp_code"])

        # Step 2: Verify OTP
        ver = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={
                "identifier": "linh_dalat",
                "request_id": req_body["request_id"],
                "otp_code": req_body["dev_otp_code"],
            },
        )
        self.assertEqual(ver.status_code, 200)
        reset_token = ver.json()["reset_token"]
        self.assertEqual(ver.json()["username"], "linh_dalat")
        self.assertEqual(ver.json()["verified_via"], "OTP")

        # Step 3: Reset password
        rst = self.client.post(
            "/api/v1/auth/password-recovery/reset",
            json={"reset_token": reset_token, "new_password": "BrandNewPassword456"},
        )
        self.assertEqual(rst.status_code, 200)
        self.assertEqual(rst.json()["status"], "ok")
        self.assertEqual(rst.json()["sessions_revoked"], 2)

        # Replay of same reset_token must fail
        replay = self.client.post(
            "/api/v1/auth/password-recovery/reset",
            json={"reset_token": reset_token, "new_password": "AnotherPassword789"},
        )
        self.assertEqual(replay.status_code, 400)

        # Both old sessions must be immediately revoked
        for old_tok in (old_token_1, old_token_2):
            me_res = self.client.get(
                "/api/v1/auth/me", headers={"Authorization": f"Bearer {old_tok}"}
            )
            self.assertEqual(me_res.status_code, 401)

        # Old password must fail; new password must succeed
        old_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "linh_dalat", "password": "OldPassword123"},
        )
        self.assertEqual(old_login.status_code, 401)

        new_login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "linh_dalat", "password": "BrandNewPassword456"},
        )
        self.assertEqual(new_login.status_code, 200)

    def test_02_wrong_otp_lockout_after_5_attempts_and_expired_otp_rejected(self):
        self.client.post(
            "/api/v1/auth/register",
            json={"username": "brute_check", "password": "SafePassword1"},
        )
        req = self.client.post(
            "/api/v1/auth/password-recovery/request",
            json={"identifier": "brute_check"},
        )
        self.assertEqual(req.status_code, 200)
        req_id = req.json()["request_id"]
        real_otp = req.json()["dev_otp_code"]
        wrong_otp = "000000" if real_otp != "000000" else "999999"

        # 4 wrong tries -> 400 with decreasing remaining_attempts
        for expected_remaining in (4, 3, 2, 1):
            res = self.client.post(
                "/api/v1/auth/password-recovery/verify",
                json={"identifier": "brute_check", "request_id": req_id, "otp_code": wrong_otp},
            )
            self.assertEqual(res.status_code, 400)
            self.assertEqual(res.json()["code"], "INVALID_OTP")
            self.assertEqual(res.json()["remaining_attempts"], expected_remaining)

        # 5th wrong try -> 429 TOO_MANY_ATTEMPTS and token permanently invalidated
        fifth = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={"identifier": "brute_check", "request_id": req_id, "otp_code": wrong_otp},
        )
        self.assertEqual(fifth.status_code, 429)
        self.assertEqual(fifth.json()["code"], "TOO_MANY_ATTEMPTS")

        # Even the real OTP can no longer unlock that burned token
        after_lock = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={"identifier": "brute_check", "request_id": req_id, "otp_code": real_otp},
        )
        self.assertEqual(after_lock.status_code, 400)

        # New request works, then test expiry
        req2 = self.client.post(
            "/api/v1/auth/password-recovery/request",
            json={"identifier": "brute_check"},
        )
        req2_id = req2.json()["request_id"]
        req2_otp = req2.json()["dev_otp_code"]
        past_iso = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        with closing(sqlite3.connect(self.db_path)) as db, db:
            db.execute(
                "UPDATE password_reset_tokens SET expires_at = ? WHERE token_id = ?",
                (past_iso, req2_id),
            )
        expired_res = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={"identifier": "brute_check", "request_id": req2_id, "otp_code": req2_otp},
        )
        self.assertEqual(expired_res.status_code, 400)
        self.assertEqual(expired_res.json()["code"], "OTP_EXPIRED")

    def test_03_backup_recovery_key_resets_password_and_is_single_use(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={"username": "backup_traveler", "password": "InitialPassword1"},
        )
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        # Generate backup recovery key in Profile settings
        gen = self.client.put(
            "/api/v1/auth/recovery-settings",
            headers=headers,
            json={"generate_recovery_key": True},
        )
        self.assertEqual(gen.status_code, 200)
        key = gen.json()["generated_recovery_key"]
        self.assertRegex(key, r"^SOLO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$")
        self.assertTrue(gen.json()["has_recovery_key"])

        # Wrong key fails
        bad_ver = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={"identifier": "backup_traveler", "recovery_key": "SOLO-AAAA-BBBB-CCCC"},
        )
        self.assertEqual(bad_ver.status_code, 400)
        self.assertEqual(bad_ver.json()["code"], "INVALID_RECOVERY_KEY")

        # Valid backup key (even lowercase without dashes) verifies
        compact_key = key.lower().replace("-", "")
        good_ver = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={"identifier": "backup_traveler", "recovery_key": compact_key},
        )
        self.assertEqual(good_ver.status_code, 200)
        self.assertEqual(good_ver.json()["verified_via"], "RECOVERY_KEY")

        rst = self.client.post(
            "/api/v1/auth/password-recovery/reset",
            json={
                "reset_token": good_ver.json()["reset_token"],
                "new_password": "RecoveredPassword99",
            },
        )
        self.assertEqual(rst.status_code, 200)
        self.assertTrue(rst.json()["recovery_key_consumed"])

        # Same backup key cannot be reused a second time
        reuse = self.client.post(
            "/api/v1/auth/password-recovery/verify",
            json={"identifier": "backup_traveler", "recovery_key": key},
        )
        self.assertEqual(reuse.status_code, 400)
        self.assertEqual(reuse.json()["code"], "RECOVERY_KEY_NOT_CONFIGURED")

        # Login with new password works
        login = self.client.post(
            "/api/v1/auth/login",
            json={"username": "backup_traveler", "password": "RecoveredPassword99"},
        )
        self.assertEqual(login.status_code, 200)

    def test_04_authenticated_recovery_settings_duplicate_email_and_change_password(self):
        reg1 = self.client.post(
            "/api/v1/auth/register",
            json={"username": "user_one", "password": "PasswordOne1"},
        )
        h1 = {"Authorization": f"Bearer {reg1.json()['access_token']}"}
        reg2 = self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "user_two",
                "password": "PasswordTwo2",
                "recovery_email": "taken@example.com",
            },
        )
        self.assertEqual(reg2.status_code, 201)

        # Invalid email rejected
        bad_email = self.client.put(
            "/api/v1/auth/recovery-settings",
            headers=h1,
            json={"recovery_email": "not-an-email"},
        )
        self.assertEqual(bad_email.status_code, 422)

        # Duplicate email rejected with 409
        dup_email = self.client.put(
            "/api/v1/auth/recovery-settings",
            headers=h1,
            json={"recovery_email": "taken@example.com"},
        )
        self.assertEqual(dup_email.status_code, 409)
        self.assertEqual(dup_email.json()["code"], "RECOVERY_EMAIL_TAKEN")

        # Valid email saved & readable via GET
        ok_email = self.client.put(
            "/api/v1/auth/recovery-settings",
            headers=h1,
            json={"recovery_email": "user.one@example.com"},
        )
        self.assertEqual(ok_email.status_code, 200)
        get_cfg = self.client.get("/api/v1/auth/recovery-settings", headers=h1)
        self.assertEqual(get_cfg.status_code, 200)
        self.assertEqual(get_cfg.json()["recovery_email"], "user.one@example.com")

        # Open a second session on user_one before changing password
        sess2 = self.client.post(
            "/api/v1/auth/login",
            json={"username": "user_one", "password": "PasswordOne1"},
        )
        h1_other = {"Authorization": f"Bearer {sess2.json()['access_token']}"}

        # Wrong current password rejected
        wrong_pw = self.client.post(
            "/api/v1/auth/change-password",
            headers=h1,
            json={"current_password": "WrongPassword", "new_password": "UpdatedPassword1"},
        )
        self.assertEqual(wrong_pw.status_code, 401)

        # Valid password change preserves caller session & revokes other sessions
        changed = self.client.post(
            "/api/v1/auth/change-password",
            headers=h1,
            json={"current_password": "PasswordOne1", "new_password": "UpdatedPassword1"},
        )
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(changed.json()["other_sessions_revoked"], 1)

        self.assertEqual(self.client.get("/api/v1/auth/me", headers=h1).status_code, 200)
        self.assertEqual(self.client.get("/api/v1/auth/me", headers=h1_other).status_code, 401)

    def test_05_demo_account_blocked_and_smtp_mode_sends_email_without_leaking_otp(self):
        # Create demo account via demo-login
        demo = self.client.post("/api/v1/auth/demo-login")
        self.assertEqual(demo.status_code, 200)

        blocked = self.client.post(
            "/api/v1/auth/password-recovery/request",
            json={"identifier": "demo_rider"},
        )
        self.assertEqual(blocked.status_code, 400)
        self.assertEqual(blocked.json()["code"], "DEMO_ACCOUNT_LOCKED")

        # Register normal user with email and simulate SMTP configured
        self.client.post(
            "/api/v1/auth/register",
            json={
                "username": "smtp_user",
                "password": "SmtpPassword1",
                "recovery_email": "smtp.user@example.com",
            },
        )
        mock_smtp_instance = MagicMock()
        mock_smtp_cls = MagicMock()
        mock_smtp_cls.return_value.__enter__.return_value = mock_smtp_instance

        with patch.dict(
            os.environ,
            {
                "SMTP_HOST": "smtp.example.com",
                "SMTP_PORT": "587",
                "SMTP_USER": "noreply@example.com",
                "SMTP_PASS": "secret",
            },
            clear=False,
        ), patch("auth.smtplib.SMTP", mock_smtp_cls):
            res = self.client.post(
                "/api/v1/auth/password-recovery/request",
                json={"identifier": "smtp_user"},
            )
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["delivery_channel"], "EMAIL")
            self.assertNotIn("dev_otp_code", body)
            self.assertEqual(mock_smtp_instance.send_message.call_count, 1)


if __name__ == "__main__":
    unittest.main()
