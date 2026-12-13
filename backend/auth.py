import logging
import os
import re
import smtplib
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from hashlib import sha256
from pathlib import Path
from secrets import choice, randbelow, token_urlsafe
from uuid import uuid4

from argon2 import PasswordHasher
from argon2.exceptions import HashingError, InvalidHashError, VerificationError, VerifyMismatchError
from argon2.low_level import Type
from fastapi import APIRouter, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer
from pydantic import BaseModel, StrictStr

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/auth", tags=["Tài khoản"])
DB_PATH = Path(os.environ.get("STA_DATABASE_PATH") or Path(__file__).with_name("app.sqlite3"))
USERNAME_PATTERN = re.compile(r"[a-z0-9_]{3,30}")
EMAIL_PATTERN = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,63}$")
OTP_PATTERN = re.compile(r"^\d{6}$")
RECOVERY_KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
DEMO_USERNAME = "demo_rider"
GUEST_USERNAME_PREFIX = "guest_"
GUEST_USERNAME_PATTERN = re.compile(r"^guest_[0-9a-f]{12}$")
GUEST_SESSION_DAYS = 30
OTP_TTL_MINUTES = 10
RESET_TOKEN_TTL_MINUTES = 10
OTP_MAX_ATTEMPTS = 5


def is_guest_username(username: str | None) -> bool:
    return bool(GUEST_USERNAME_PATTERN.fullmatch((username or "").strip().lower()))


def is_guest_or_demo_username(username: str | None) -> bool:
    cleaned = (username or "").strip().lower()
    return cleaned == DEMO_USERNAME or is_guest_username(cleaned)

password_hasher = PasswordHasher(
    time_cost=2, memory_cost=19456, parallelism=1, type=Type.ID
)


class RegisterInput(BaseModel):
    username: StrictStr
    password: StrictStr
    recovery_email: StrictStr | None = None


class LoginInput(BaseModel):
    username: StrictStr
    password: StrictStr


class RecoveryRequestInput(BaseModel):
    identifier: StrictStr


class RecoveryVerifyInput(BaseModel):
    identifier: StrictStr
    request_id: StrictStr | None = None
    otp_code: StrictStr | None = None
    recovery_key: StrictStr | None = None


class RecoveryResetInput(BaseModel):
    reset_token: StrictStr
    new_password: StrictStr


class RecoverySettingsInput(BaseModel):
    recovery_email: StrictStr | None = None
    generate_recovery_key: bool = False


class ChangePasswordInput(BaseModel):
    current_password: StrictStr
    new_password: StrictStr


def connect():
    db_path = Path(DB_PATH)
    if str(db_path) != ":memory:":
        db_path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(db_path, timeout=15.0)
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA busy_timeout = 15000")
    if str(db_path) != ":memory:":
        try:
            db.execute("PRAGMA journal_mode = WAL")
            db.execute("PRAGMA synchronous = NORMAL")
        except sqlite3.Error:
            pass
    return db


def _ensure_auth_tables(db: sqlite3.Connection) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            user_id TEXT PRIMARY KEY NOT NULL,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            recovery_email TEXT,
            recovery_code_hash TEXT
        )
        """
    )
    existing_cols = {
        row[1] for row in db.execute("PRAGMA table_info(users)").fetchall()
    }
    if "recovery_email" not in existing_cols:
        db.execute("ALTER TABLE users ADD COLUMN recovery_email TEXT")
    if "recovery_code_hash" not in existing_cols:
        db.execute("ALTER TABLE users ADD COLUMN recovery_code_hash TEXT")

    db.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_recovery_email
        ON users(recovery_email)
        WHERE recovery_email IS NOT NULL AND recovery_email != ''
        """
    )
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY NOT NULL,
            user_id TEXT NOT NULL REFERENCES users(user_id),
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL
        )
        """
    )
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
            token_id TEXT PRIMARY KEY NOT NULL,
            user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            otp_hash TEXT NOT NULL,
            reset_token_hash TEXT,
            verified_via TEXT,
            verified_at TEXT,
            expires_at TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            max_attempts INTEGER NOT NULL DEFAULT 5,
            used_at TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    db.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user
        ON password_reset_tokens(user_id, created_at DESC)
        """
    )
    db.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_reset_hash
        ON password_reset_tokens(reset_token_hash)
        """
    )


def init_auth_db():
    with closing(connect()) as db, db:
        _ensure_auth_tables(db)


def init_sessions_db():
    with closing(connect()) as db, db:
        _ensure_auth_tables(db)


def error(status, code, message, field=None, extra=None):
    content = {"code": code, "message": message}
    if field is not None:
        content["field"] = field
    if extra:
        content.update(extra)
    return JSONResponse(status_code=status, content=content)


def invalid(field=None):
    messages = {
        "username": "Tên đăng nhập cần 3–30 ký tự, gồm chữ a–z, số hoặc dấu gạch dưới.",
        "password": "Mật khẩu cần từ 6 đến 128 ký tự.",
        "new_password": "Mật khẩu mới cần từ 6 đến 128 ký tự.",
        "current_password": "Mật khẩu hiện tại không hợp lệ.",
        "recovery_email": "Địa chỉ email khôi phục không hợp lệ.",
        "identifier": "Vui lòng nhập tên đăng nhập hoặc email khôi phục.",
        "otp_code": "Mã xác nhận gồm đúng 6 chữ số.",
        "recovery_key": "Mã khôi phục dự phòng không đúng định dạng.",
        "reset_token": "Phiên đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.",
    }
    return error(
        422,
        "VALIDATION_ERROR",
        messages.get(field, "Dữ liệu gửi lên không hợp lệ."),
        field,
    )


def handle_validation_error(_request, exc: RequestValidationError):
    location = exc.errors()[0]["loc"]
    known_fields = (
        "username",
        "password",
        "new_password",
        "current_password",
        "recovery_email",
        "identifier",
        "otp_code",
        "recovery_key",
        "reset_token",
    )
    if len(location) == 2 and location[0] == "body" and location[1] in known_fields:
        return invalid(location[1])
    return invalid()


def normalize_recovery_email(raw: str | None) -> tuple[str | None, bool]:
    """Returns (normalized_email_or_none, is_valid)."""
    if raw is None:
        return None, True
    cleaned = raw.strip().lower()
    if not cleaned:
        return None, True
    if len(cleaned) > 120 or not EMAIL_PATTERN.fullmatch(cleaned):
        return None, False
    return cleaned, True


def mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    local, domain = email.split("@", 1)
    if len(local) <= 2:
        masked_local = local[:1] + "***"
    else:
        masked_local = local[0] + ("*" * min(4, len(local) - 2)) + local[-1]
    return f"{masked_local}@{domain}"


def _hash_otp(token_id: str, otp_code: str) -> str:
    return sha256(f"{token_id}:{otp_code}".encode("utf-8")).hexdigest()


def _hash_token(raw_token: str) -> str:
    return sha256(raw_token.encode("utf-8")).hexdigest()


def _generate_recovery_key() -> str:
    groups = [
        "".join(choice(RECOVERY_KEY_ALPHABET) for _ in range(4))
        for _ in range(3)
    ]
    return f"SOLO-{groups[0]}-{groups[1]}-{groups[2]}"


def _normalize_recovery_key(raw: str) -> str:
    alnum = re.sub(r"[^A-Za-z0-9]", "", raw.strip().upper())
    if alnum.startswith("SOLO") and len(alnum) == 16:
        body = alnum[4:]
        return f"SOLO-{body[0:4]}-{body[4:8]}-{body[8:12]}"
    if len(alnum) == 12:
        return f"SOLO-{alnum[0:4]}-{alnum[4:8]}-{alnum[8:12]}"
    return raw.strip().upper()


def _smtp_configured() -> bool:
    return bool((os.environ.get("SMTP_HOST") or "").strip())


def _send_recovery_otp_email(recipient: str, username: str, otp_code: str) -> bool:
    host = (os.environ.get("SMTP_HOST") or "").strip()
    if not host:
        return False
    port = int((os.environ.get("SMTP_PORT") or "587").strip() or "587")
    smtp_user = (os.environ.get("SMTP_USER") or "").strip()
    smtp_pass = (os.environ.get("SMTP_PASS") or "").strip()
    sender = (os.environ.get("SMTP_FROM") or smtp_user or "no-reply@solotravelling.local").strip()
    use_ssl = (os.environ.get("SMTP_USE_SSL") or "false").strip().lower() in ("1", "true", "yes")

    msg = EmailMessage()
    msg["Subject"] = f"[Solo Travelling] Mã khôi phục mật khẩu: {otp_code}"
    msg["From"] = sender
    msg["To"] = recipient
    msg.set_content(
        f"Xin chào {username},\n\n"
        f"Mã xác nhận đặt lại mật khẩu Solo Travelling của bạn là: {otp_code}\n"
        f"Mã có hiệu lực trong {OTP_TTL_MINUTES} phút và chỉ sử dụng được một lần.\n\n"
        f"Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.\n"
    )

    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=10) as client:
                if smtp_user and smtp_pass:
                    client.login(smtp_user, smtp_pass)
                client.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=10) as client:
                client.ehlo()
                try:
                    client.starttls()
                    client.ehlo()
                except smtplib.SMTPException:
                    pass
                if smtp_user and smtp_pass:
                    client.login(smtp_user, smtp_pass)
                client.send_message(msg)
        return True
    except Exception as exc:
        logger.warning("SMTP password recovery delivery failed: %s", exc)
        return False


def _find_user_by_identifier(db: sqlite3.Connection, identifier: str):
    cleaned = identifier.strip().lower()
    if not cleaned:
        return None
    if "@" in cleaned:
        return db.execute(
            """
            SELECT user_id, username, password_hash, recovery_email, recovery_code_hash
            FROM users
            WHERE lower(recovery_email) = ?
            """,
            (cleaned,),
        ).fetchone()
    return db.execute(
        """
        SELECT user_id, username, password_hash, recovery_email, recovery_code_hash
        FROM users
        WHERE username = ?
        """,
        (cleaned,),
    ).fetchone()


@router.post("/register", status_code=201)
def register(payload: RegisterInput):
    username = payload.username.strip().lower()
    if not USERNAME_PATTERN.fullmatch(username):
        return invalid("username")

    password = payload.password
    if not 6 <= len(password) <= 128:
        return invalid("password")

    recovery_email, email_ok = normalize_recovery_email(payload.recovery_email)
    if not email_ok:
        return invalid("recovery_email")

    try:
        password_bytes = password.encode("utf-8")
    except UnicodeEncodeError:
        return invalid("password")

    user_id = str(uuid4())
    try:
        password_hash = password_hasher.hash(password_bytes)
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            if recovery_email:
                dup_email = db.execute(
                    "SELECT 1 FROM users WHERE lower(recovery_email) = ?",
                    (recovery_email,),
                ).fetchone()
                if dup_email is not None:
                    return error(
                        409,
                        "RECOVERY_EMAIL_TAKEN",
                        "Email khôi phục này đã được liên kết với một tài khoản khác.",
                        "recovery_email",
                    )

            result = db.execute(
                """
                INSERT INTO users (user_id, username, password_hash, recovery_email)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(username) DO NOTHING
                """,
                (user_id, username, password_hash, recovery_email),
            )
            if result.rowcount == 0:
                return error(409, "USERNAME_TAKEN", "Tên đăng nhập đã được sử dụng.", "username")

            token = token_urlsafe(32)
            created_at = datetime.now(timezone.utc)
            expires_at = created_at + timedelta(days=7)
            db.execute(
                """
                INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    sha256(token.encode("ascii")).hexdigest(),
                    user_id,
                    created_at.isoformat(),
                    expires_at.isoformat(),
                ),
            )
    except (HashingError, sqlite3.Error):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")

    return {
        "user_id": user_id,
        "username": username,
        "recovery_email": recovery_email,
        "access_token": token,
        "user": {"user_id": user_id, "username": username},
    }


@router.post("/login")
def login(payload: LoginInput):
    username = payload.username.strip().lower()
    invalid_credentials = "Tên đăng nhập hoặc mật khẩu không đúng."

    if not USERNAME_PATTERN.fullmatch(username) or not 6 <= len(payload.password) <= 128:
        return error(401, "INVALID_CREDENTIALS", invalid_credentials)

    try:
        password_bytes = payload.password.encode("utf-8")
    except UnicodeEncodeError:
        return error(401, "INVALID_CREDENTIALS", invalid_credentials)

    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            user = db.execute(
                "SELECT user_id, username, password_hash FROM users WHERE username = ?",
                (username,),
            ).fetchone()

            if user is None:
                return error(401, "INVALID_CREDENTIALS", invalid_credentials)

            user_id, saved_username, password_hash = user
            password_hasher.verify(password_hash, password_bytes)

            token = token_urlsafe(32)
            created_at = datetime.now(timezone.utc)
            expires_at = created_at + timedelta(days=7)
            db.execute(
                """
                INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    sha256(token.encode("ascii")).hexdigest(),
                    user_id,
                    created_at.isoformat(),
                    expires_at.isoformat(),
                ),
            )
    except VerifyMismatchError:
        return error(401, "INVALID_CREDENTIALS", invalid_credentials)
    except (sqlite3.Error, InvalidHashError, VerificationError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")

    return {
        "access_token": token,
        "user": {"user_id": user_id, "username": saved_username},
    }


bearer = HTTPBearer(auto_error=False)


def _resolve_session_user(db: sqlite3.Connection, credentials):
    if credentials is None:
        return None, error(401, "AUTH_REQUIRED", "Vui lòng đăng nhập.")

    token_hash = sha256(credentials.credentials.encode("utf-8")).hexdigest()
    session = db.execute(
        """
        SELECT users.user_id, users.username, sessions.expires_at
        FROM sessions
        JOIN users ON users.user_id = sessions.user_id
        WHERE sessions.token_hash = ?
        """,
        (token_hash,),
    ).fetchone()

    if session is None:
        return None, error(401, "INVALID_SESSION", "Phiên đăng nhập không hợp lệ.")

    user_id, username, expires_at = session
    if datetime.fromisoformat(expires_at) <= datetime.now(timezone.utc):
        return None, error(401, "SESSION_EXPIRED", "Phiên đăng nhập đã hết hạn.")

    return {"user_id": user_id, "username": username, "token_hash": token_hash}, None


def session_response(credentials, *, revoke=False):
    if credentials is None:
        return error(401, "AUTH_REQUIRED", "Vui lòng đăng nhập.")

    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            resolved, err = _resolve_session_user(db, credentials)
            if err is not None:
                return err

            if revoke:
                db.execute(
                    "DELETE FROM sessions WHERE token_hash = ?",
                    (resolved["token_hash"],),
                )
                return {"message": "Đã đăng xuất."}

            return {"user_id": resolved["user_id"], "username": resolved["username"]}
    except (sqlite3.Error, ValueError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


@router.get("/me")
def me(credentials=Depends(bearer)):
    return session_response(credentials)


@router.post("/logout")
def logout(credentials=Depends(bearer)):
    return session_response(credentials, revoke=True)


# ==============================================================================
# Password Recovery (3-Step Cryptographic Flow + Backup Recovery Key)
# ==============================================================================


@router.post("/password-recovery/request")
def request_password_recovery(payload: RecoveryRequestInput):
    identifier = payload.identifier.strip().lower()
    if not identifier:
        return invalid("identifier")

    if "@" in identifier:
        _, email_ok = normalize_recovery_email(identifier)
        if not email_ok:
            return invalid("recovery_email")
    elif not USERNAME_PATTERN.fullmatch(identifier):
        return invalid("username")

    smtp_enabled = _smtp_configured()
    expose_dev_otp = (
        not smtp_enabled
        and (os.environ.get("STA_EXPOSE_DEV_OTP") or "true").strip().lower()
        not in ("0", "false", "no")
    )

    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            user = _find_user_by_identifier(db, identifier)

            if user is None:
                if smtp_enabled:
                    # Non-enumerating response in production SMTP mode
                    return {
                        "request_id": str(uuid4()),
                        "delivery_channel": "EMAIL",
                        "masked_email": mask_email(identifier) if "@" in identifier else None,
                        "expires_in_seconds": OTP_TTL_MINUTES * 60,
                        "has_recovery_key": False,
                        "message": "Nếu tài khoản tồn tại, mã xác nhận 6 chữ số đã được gửi tới email khôi phục.",
                    }
                return error(
                    404,
                    "ACCOUNT_NOT_FOUND",
                    "Không tìm thấy tài khoản khớp với tên đăng nhập hoặc email này.",
                    "identifier",
                )

            user_id, username, _pw_hash, recovery_email, recovery_code_hash = user
            if is_guest_or_demo_username(username):
                return error(
                    400,
                    "DEMO_ACCOUNT_LOCKED",
                    "Tài khoản Khách dùng thử không hỗ trợ đặt lại mật khẩu. Vui lòng đăng nhập trực tiếp bằng chế độ Khách.",
                    "identifier",
                )

            now = datetime.now(timezone.utc)
            expires_at = now + timedelta(minutes=OTP_TTL_MINUTES)
            token_id = str(uuid4())
            otp_code = f"{randbelow(1_000_000):06d}"
            otp_hash = _hash_otp(token_id, otp_code)

            # Invalidate prior unconsumed recovery codes for this user so only the latest code is active.
            db.execute(
                """
                UPDATE password_reset_tokens
                SET used_at = ?
                WHERE user_id = ? AND used_at IS NULL
                """,
                (now.isoformat(), user_id),
            )
            db.execute(
                """
                INSERT INTO password_reset_tokens (
                    token_id, user_id, otp_hash, expires_at, attempts, max_attempts, created_at
                )
                VALUES (?, ?, ?, ?, 0, ?, ?)
                """,
                (
                    token_id,
                    user_id,
                    otp_hash,
                    expires_at.isoformat(),
                    OTP_MAX_ATTEMPTS,
                    now.isoformat(),
                ),
            )

        delivery_channel = "LOCAL_PREVIEW"
        masked = mask_email(recovery_email)
        has_recovery_key = bool(recovery_code_hash)

        if smtp_enabled:
            if not recovery_email:
                return error(
                    400,
                    "RECOVERY_EMAIL_MISSING",
                    "Tài khoản này chưa liên kết email khôi phục. Nếu bạn đã tạo Mã khôi phục dự phòng, hãy dùng mã đó để xác minh.",
                    "identifier",
                    extra={"has_recovery_key": has_recovery_key},
                )
            sent = _send_recovery_otp_email(recovery_email, username, otp_code)
            if not sent:
                return error(
                    502,
                    "EMAIL_DELIVERY_FAILED",
                    "Chưa gửi được email xác nhận. Vui lòng thử lại sau hoặc dùng Mã khôi phục dự phòng.",
                )
            delivery_channel = "EMAIL"
            message = f"Đã gửi mã xác nhận 6 chữ số tới {masked}."
        else:
            logger.info("[LOCAL PASSWORD RECOVERY] user=%s otp=%s", username, otp_code)
            message = (
                f"Đã tạo mã xác nhận 6 chữ số cho {masked or username} "
                "(chế độ cục bộ chưa cấu hình SMTP)."
            )

        response = {
            "request_id": token_id,
            "delivery_channel": delivery_channel,
            "masked_email": masked,
            "expires_in_seconds": OTP_TTL_MINUTES * 60,
            "has_recovery_key": has_recovery_key,
            "message": message,
        }
        if expose_dev_otp:
            response["dev_otp_code"] = otp_code
        return response
    except sqlite3.Error:
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


@router.post("/password-recovery/verify")
def verify_password_recovery(payload: RecoveryVerifyInput):
    identifier = payload.identifier.strip().lower()
    if not identifier:
        return invalid("identifier")

    raw_otp = (payload.otp_code or "").strip()
    raw_key = (payload.recovery_key or "").strip()
    if not raw_otp and not raw_key:
        return invalid("otp_code")
    if raw_otp and not OTP_PATTERN.fullmatch(raw_otp):
        return invalid("otp_code")

    now = datetime.now(timezone.utc)
    reset_token = token_urlsafe(32)
    reset_token_hash = _hash_token(reset_token)
    reset_expires = now + timedelta(minutes=RESET_TOKEN_TTL_MINUTES)

    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            user = _find_user_by_identifier(db, identifier)
            if user is None:
                return error(
                    400,
                    "INVALID_RECOVERY_PROOF",
                    "Thông tin xác minh không chính xác hoặc đã hết hạn.",
                )

            user_id, username, _pw_hash, _recovery_email, recovery_code_hash = user
            if is_guest_or_demo_username(username):
                return error(
                    400,
                    "DEMO_ACCOUNT_LOCKED",
                    "Tài khoản Khách dùng thử không hỗ trợ đặt lại mật khẩu.",
                )

            # Channel B: Personal Backup Recovery Key (SOLO-XXXX-XXXX-XXXX)
            if raw_key:
                if not recovery_code_hash:
                    return error(
                        400,
                        "RECOVERY_KEY_NOT_CONFIGURED",
                        "Tài khoản này chưa thiết lập mã khôi phục dự phòng.",
                        "recovery_key",
                    )
                normalized_key = _normalize_recovery_key(raw_key)
                try:
                    password_hasher.verify(
                        recovery_code_hash, normalized_key.encode("utf-8")
                    )
                except (VerifyMismatchError, InvalidHashError, VerificationError):
                    return error(
                        400,
                        "INVALID_RECOVERY_KEY",
                        "Mã khôi phục dự phòng không chính xác.",
                        "recovery_key",
                    )

                token_id = str(uuid4())
                db.execute(
                    """
                    UPDATE password_reset_tokens
                    SET used_at = ?
                    WHERE user_id = ? AND used_at IS NULL
                    """,
                    (now.isoformat(), user_id),
                )
                db.execute(
                    """
                    INSERT INTO password_reset_tokens (
                        token_id, user_id, otp_hash, reset_token_hash, verified_via,
                        verified_at, expires_at, attempts, max_attempts, created_at
                    )
                    VALUES (?, ?, ?, ?, 'RECOVERY_KEY', ?, ?, 0, ?, ?)
                    """,
                    (
                        token_id,
                        user_id,
                        _hash_token(token_id),
                        reset_token_hash,
                        now.isoformat(),
                        reset_expires.isoformat(),
                        OTP_MAX_ATTEMPTS,
                        now.isoformat(),
                    ),
                )
                return {
                    "reset_token": reset_token,
                    "expires_in_seconds": RESET_TOKEN_TTL_MINUTES * 60,
                    "username": username,
                    "verified_via": "RECOVERY_KEY",
                }

            # Channel A: Time-limited 6-digit OTP
            req_id = (payload.request_id or "").strip()
            if req_id:
                row = db.execute(
                    """
                    SELECT token_id, otp_hash, expires_at, attempts, max_attempts, used_at
                    FROM password_reset_tokens
                    WHERE token_id = ? AND user_id = ?
                    """,
                    (req_id, user_id),
                ).fetchone()
            else:
                row = db.execute(
                    """
                    SELECT token_id, otp_hash, expires_at, attempts, max_attempts, used_at
                    FROM password_reset_tokens
                    WHERE user_id = ? AND used_at IS NULL
                    ORDER BY created_at DESC
                    LIMIT 1
                    """,
                    (user_id,),
                ).fetchone()

            if row is None:
                return error(
                    400,
                    "OTP_NOT_FOUND",
                    "Chưa có mã xác nhận đang hoạt động. Vui lòng yêu cầu gửi lại mã mới.",
                    "otp_code",
                )

            token_id, otp_hash, expires_at_str, attempts, max_attempts, used_at = row
            if used_at is not None:
                return error(
                    400,
                    "OTP_ALREADY_USED",
                    "Mã xác nhận này đã được sử dụng hoặc bị thay thế. Vui lòng yêu cầu mã mới.",
                    "otp_code",
                )

            if datetime.fromisoformat(expires_at_str) <= now:
                db.execute(
                    "UPDATE password_reset_tokens SET used_at = ? WHERE token_id = ?",
                    (now.isoformat(), token_id),
                )
                return error(
                    400,
                    "OTP_EXPIRED",
                    "Mã xác nhận đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.",
                    "otp_code",
                )

            if attempts >= max_attempts:
                db.execute(
                    "UPDATE password_reset_tokens SET used_at = ? WHERE token_id = ?",
                    (now.isoformat(), token_id),
                )
                return error(
                    429,
                    "TOO_MANY_ATTEMPTS",
                    "Bạn đã nhập sai mã quá số lần quy định. Vui lòng yêu cầu mã mới.",
                    "otp_code",
                    extra={"remaining_attempts": 0},
                )

            if _hash_otp(token_id, raw_otp) != otp_hash:
                next_attempts = attempts + 1
                remaining = max(0, max_attempts - next_attempts)
                if next_attempts >= max_attempts:
                    db.execute(
                        """
                        UPDATE password_reset_tokens
                        SET attempts = ?, used_at = ?
                        WHERE token_id = ?
                        """,
                        (next_attempts, now.isoformat(), token_id),
                    )
                    return error(
                        429,
                        "TOO_MANY_ATTEMPTS",
                        "Bạn đã nhập sai mã quá 5 lần. Mã hiện tại đã bị hủy — vui lòng gửi lại mã mới.",
                        "otp_code",
                        extra={"remaining_attempts": 0},
                    )
                db.execute(
                    "UPDATE password_reset_tokens SET attempts = ? WHERE token_id = ?",
                    (next_attempts, token_id),
                )
                return error(
                    400,
                    "INVALID_OTP",
                    f"Mã xác nhận chưa chính xác. Bạn còn {remaining} lần thử.",
                    "otp_code",
                    extra={"remaining_attempts": remaining},
                )

            # OTP matched — bind single-use reset token
            db.execute(
                """
                UPDATE password_reset_tokens
                SET reset_token_hash = ?, verified_via = 'OTP', verified_at = ?, expires_at = ?
                WHERE token_id = ?
                """,
                (reset_token_hash, now.isoformat(), reset_expires.isoformat(), token_id),
            )
            return {
                "reset_token": reset_token,
                "expires_in_seconds": RESET_TOKEN_TTL_MINUTES * 60,
                "username": username,
                "verified_via": "OTP",
            }
    except (sqlite3.Error, ValueError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


@router.post("/password-recovery/reset")
def reset_password_with_token(payload: RecoveryResetInput):
    raw_token = payload.reset_token.strip()
    if not raw_token:
        return invalid("reset_token")

    new_password = payload.new_password
    if not 6 <= len(new_password) <= 128:
        return invalid("new_password")

    try:
        new_password_bytes = new_password.encode("utf-8")
    except UnicodeEncodeError:
        return invalid("new_password")

    now = datetime.now(timezone.utc)
    token_hash = _hash_token(raw_token)

    try:
        new_password_hash = password_hasher.hash(new_password_bytes)
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            row = db.execute(
                """
                SELECT t.token_id, t.user_id, u.username, t.verified_via, t.expires_at, t.used_at
                FROM password_reset_tokens t
                JOIN users u ON u.user_id = t.user_id
                WHERE t.reset_token_hash = ?
                """,
                (token_hash,),
            ).fetchone()

            if row is None:
                return error(
                    400,
                    "INVALID_RESET_TOKEN",
                    "Phiên đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng thực hiện lại.",
                    "reset_token",
                )

            token_id, user_id, username, verified_via, expires_at_str, used_at = row
            if used_at is not None or datetime.fromisoformat(expires_at_str) <= now:
                return error(
                    400,
                    "RESET_TOKEN_EXPIRED",
                    "Phiên đặt lại mật khẩu đã được sử dụng hoặc hết hạn. Vui lòng yêu cầu mã mới.",
                    "reset_token",
                )

            if is_guest_or_demo_username(username):
                return error(
                    400,
                    "DEMO_ACCOUNT_LOCKED",
                    "Tài khoản Khách dùng thử không hỗ trợ đặt lại mật khẩu.",
                )

            # Update password and rotate single-use backup recovery key if it was consumed
            if verified_via == "RECOVERY_KEY":
                db.execute(
                    """
                    UPDATE users
                    SET password_hash = ?, recovery_code_hash = NULL
                    WHERE user_id = ?
                    """,
                    (new_password_hash, user_id),
                )
            else:
                db.execute(
                    "UPDATE users SET password_hash = ? WHERE user_id = ?",
                    (new_password_hash, user_id),
                )

            # Consume all reset tokens for this user
            db.execute(
                """
                UPDATE password_reset_tokens
                SET used_at = ?
                WHERE user_id = ? AND used_at IS NULL
                """,
                (now.isoformat(), user_id),
            )

            # Revoke all existing sessions so stolen tokens cannot persist post-reset
            revoked = db.execute(
                "DELETE FROM sessions WHERE user_id = ?",
                (user_id,),
            ).rowcount

            return {
                "status": "ok",
                "username": username,
                "sessions_revoked": revoked,
                "recovery_key_consumed": verified_via == "RECOVERY_KEY",
                "message": "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.",
            }
    except (HashingError, sqlite3.Error, ValueError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


# ==============================================================================
# Authenticated Security & Recovery Settings (Profile Tab)
# ==============================================================================


@router.get("/recovery-settings")
def get_recovery_settings(credentials=Depends(bearer)):
    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            resolved, err = _resolve_session_user(db, credentials)
            if err is not None:
                return err

            row = db.execute(
                "SELECT username, recovery_email, recovery_code_hash FROM users WHERE user_id = ?",
                (resolved["user_id"],),
            ).fetchone()
            if row is None:
                return error(404, "USER_NOT_FOUND", "Không tìm thấy tài khoản.")

            username, recovery_email, recovery_code_hash = row
            return {
                "username": username,
                "recovery_email": recovery_email or "",
                "masked_email": mask_email(recovery_email),
                "has_recovery_key": bool(recovery_code_hash),
                "is_demo_account": is_guest_or_demo_username(username),
            }
    except (sqlite3.Error, ValueError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


@router.put("/recovery-settings")
def update_recovery_settings(payload: RecoverySettingsInput, credentials=Depends(bearer)):
    normalized_email, email_ok = normalize_recovery_email(payload.recovery_email)
    if not email_ok:
        return invalid("recovery_email")

    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            resolved, err = _resolve_session_user(db, credentials)
            if err is not None:
                return err

            user_id = resolved["user_id"]
            username = resolved["username"]
            if is_guest_or_demo_username(username):
                return error(
                    400,
                    "DEMO_ACCOUNT_LOCKED",
                    "Tài khoản Khách dùng thử không lưu cài đặt bảo mật riêng.",
                )

            if payload.recovery_email is not None:
                if normalized_email:
                    dup = db.execute(
                        """
                        SELECT 1 FROM users
                        WHERE lower(recovery_email) = ? AND user_id != ?
                        """,
                        (normalized_email, user_id),
                    ).fetchone()
                    if dup is not None:
                        return error(
                            409,
                            "RECOVERY_EMAIL_TAKEN",
                            "Email khôi phục này đã được liên kết với một tài khoản khác.",
                            "recovery_email",
                        )
                db.execute(
                    "UPDATE users SET recovery_email = ? WHERE user_id = ?",
                    (normalized_email, user_id),
                )

            generated_key = None
            if payload.generate_recovery_key:
                generated_key = _generate_recovery_key()
                key_hash = password_hasher.hash(generated_key.encode("utf-8"))
                db.execute(
                    "UPDATE users SET recovery_code_hash = ? WHERE user_id = ?",
                    (key_hash, user_id),
                )

            row = db.execute(
                "SELECT recovery_email, recovery_code_hash FROM users WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            saved_email = row[0] if row else None
            has_key = bool(row[1]) if row else False

            resp = {
                "username": username,
                "recovery_email": saved_email or "",
                "masked_email": mask_email(saved_email),
                "has_recovery_key": has_key,
                "is_demo_account": False,
            }
            if generated_key is not None:
                resp["generated_recovery_key"] = generated_key
            return resp
    except (HashingError, sqlite3.Error, ValueError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


@router.post("/change-password")
def change_password(payload: ChangePasswordInput, credentials=Depends(bearer)):
    if not 6 <= len(payload.current_password) <= 128:
        return invalid("current_password")
    if not 6 <= len(payload.new_password) <= 128:
        return invalid("new_password")
    if payload.current_password == payload.new_password:
        return error(
            400,
            "SAME_PASSWORD",
            "Mật khẩu mới cần khác mật khẩu hiện tại.",
            "new_password",
        )

    try:
        current_bytes = payload.current_password.encode("utf-8")
        new_bytes = payload.new_password.encode("utf-8")
    except UnicodeEncodeError:
        return invalid("new_password")

    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            resolved, err = _resolve_session_user(db, credentials)
            if err is not None:
                return err

            user_id = resolved["user_id"]
            username = resolved["username"]
            if is_guest_or_demo_username(username):
                return error(
                    400,
                    "DEMO_ACCOUNT_LOCKED",
                    "Tài khoản Khách dùng thử không hỗ trợ đổi mật khẩu.",
                )

            row = db.execute(
                "SELECT password_hash FROM users WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            if row is None:
                return error(404, "USER_NOT_FOUND", "Không tìm thấy tài khoản.")

            try:
                password_hasher.verify(row[0], current_bytes)
            except VerifyMismatchError:
                return error(
                    401,
                    "INVALID_CURRENT_PASSWORD",
                    "Mật khẩu hiện tại chưa chính xác.",
                    "current_password",
                )

            new_hash = password_hasher.hash(new_bytes)
            db.execute(
                "UPDATE users SET password_hash = ? WHERE user_id = ?",
                (new_hash, user_id),
            )
            # Revoke all OTHER sessions while keeping the caller's active session intact
            revoked_others = db.execute(
                "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                (user_id, resolved["token_hash"]),
            ).rowcount

            return {
                "status": "ok",
                "other_sessions_revoked": revoked_others,
                "message": "Đã cập nhật mật khẩu mới thành công.",
            }
    except (HashingError, InvalidHashError, VerificationError, sqlite3.Error, ValueError):
        return error(500, "SERVER_ERROR", "Hệ thống đang gặp lỗi. Vui lòng thử lại.")


def _prune_expired_guest_sessions(db: sqlite3.Connection, now_iso: str) -> None:
    """Safely remove expired guest sessions and orphaned guest user rows without affecting active guests."""
    try:
        db.execute(
            """
            DELETE FROM sessions
            WHERE expires_at <= ?
              AND user_id IN (SELECT user_id FROM users WHERE username LIKE 'guest_%')
            """,
            (now_iso,),
        )
        orphan_rows = db.execute(
            """
            SELECT u.user_id
            FROM users u
            LEFT JOIN sessions s ON s.user_id = u.user_id
            WHERE u.username LIKE 'guest_%' AND s.user_id IS NULL
            LIMIT 50
            """
        ).fetchall()
        for (uid,) in orphan_rows:
            try:
                db.execute("DELETE FROM users WHERE user_id = ?", (uid,))
            except sqlite3.IntegrityError:
                # Legacy tables without ON DELETE CASCADE may still reference this row; skip safely.
                continue
    except sqlite3.Error:
        pass


@router.post("/guest-login")
def guest_login():
    """Create a strictly isolated ephemeral guest account per browser/device session.

    Prevents cross-user leakage of profile info, trips, saved places, and AI chat history.
    """
    try:
        user_id = str(uuid4())
        username = f"{GUEST_USERNAME_PREFIX}{uuid4().hex[:12]}"
        random_secret = token_urlsafe(24).encode("ascii")
        password_hash = password_hasher.hash(random_secret)
        token = token_urlsafe(32)
        created_at = datetime.now(timezone.utc)
        expires_at = created_at + timedelta(days=GUEST_SESSION_DAYS)

        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            _prune_expired_guest_sessions(db, created_at.isoformat())
            db.execute(
                "INSERT INTO users (user_id, username, password_hash) VALUES (?, ?, ?)",
                (user_id, username, password_hash),
            )
            db.execute(
                """
                INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    sha256(token.encode("ascii")).hexdigest(),
                    user_id,
                    created_at.isoformat(),
                    expires_at.isoformat(),
                ),
            )
    except (HashingError, sqlite3.Error):
        return error(500, "SERVER_ERROR", "Không thể khởi tạo phiên khách riêng.")

    return {
        "access_token": token,
        "user": {"user_id": user_id, "username": username, "is_guest": True},
    }


@router.post("/demo-login")
def demo_login():
    """One-tap demo account creation/sign-in for quick presentation & testing."""
    username = DEMO_USERNAME
    try:
        with closing(connect()) as db, db:
            _ensure_auth_tables(db)
            row = db.execute(
                "SELECT user_id, username FROM users WHERE username = ?",
                (username,),
            ).fetchone()
            if row is None:
                user_id = str(uuid4())
                password_hash = password_hasher.hash(b"demo-rider-dalat-2026")
                db.execute(
                    "INSERT INTO users (user_id, username, password_hash) VALUES (?, ?, ?)",
                    (user_id, username, password_hash),
                )
            else:
                user_id, username = row

            token = token_urlsafe(32)
            created_at = datetime.now(timezone.utc)
            expires_at = created_at + timedelta(days=7)
            db.execute(
                """
                INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    sha256(token.encode("ascii")).hexdigest(),
                    user_id,
                    created_at.isoformat(),
                    expires_at.isoformat(),
                ),
            )
    except (HashingError, sqlite3.Error):
        return error(500, "SERVER_ERROR", "Không thể khởi tạo phiên dùng thử.")

    return {
        "access_token": token,
        "user": {"user_id": user_id, "username": username},
    }
