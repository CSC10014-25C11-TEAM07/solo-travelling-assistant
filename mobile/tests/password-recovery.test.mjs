import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  evaluatePasswordRules,
  formatCountdown,
  isPlausibleRecoveryKey,
  isValidOtpCode,
  isValidRecoveryEmail,
  normalizeOtpDigits,
  normalizeRecoveryIdentifier,
  normalizeRecoveryKey,
} from '../src/utils/password-recovery.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '../src');

test('isValidRecoveryEmail and normalizeRecoveryIdentifier validate usernames and emails cleanly', () => {
  assert.equal(isValidRecoveryEmail('minh.travel@gmail.com'), true);
  assert.equal(isValidRecoveryEmail('MINH+trip@example.vn'), true);
  assert.equal(isValidRecoveryEmail('bad-email'), false);
  assert.equal(isValidRecoveryEmail('user@localhost'), false);

  assert.deepEqual(normalizeRecoveryIdentifier('  Minh_Travel '), {
    value: 'minh_travel',
    kind: 'username',
  });
  assert.deepEqual(normalizeRecoveryIdentifier('  User@Example.COM '), {
    value: 'user@example.com',
    kind: 'email',
  });
  assert.equal(normalizeRecoveryIdentifier('ab').kind, 'invalid');
  assert.equal(normalizeRecoveryIdentifier('bad@email').kind, 'invalid');
});

test('OTP and Backup Recovery Key normalization & validation enforce exact formats', () => {
  assert.equal(normalizeOtpDigits('12a-34 5678'), '123456');
  assert.equal(isValidOtpCode('123456'), true);
  assert.equal(isValidOtpCode('12345'), false);
  assert.equal(isValidOtpCode('12345a'), false);

  assert.equal(normalizeRecoveryKey('soloab12cd34ef56'), 'SOLO-AB12-CD34-EF56');
  assert.equal(normalizeRecoveryKey('ab12-cd34-ef56'), 'SOLO-AB12-CD34-EF56');
  assert.equal(isPlausibleRecoveryKey('SOLO-AB12-CD34-EF56'), true);
  assert.equal(isPlausibleRecoveryKey('ab12cd34ef56'), true);
  assert.equal(isPlausibleRecoveryKey('SHORT-KEY'), false);
});

test('evaluatePasswordRules and formatCountdown report accurate reset readiness', () => {
  const shortPw = evaluatePasswordRules('12345', '12345');
  assert.equal(shortPw.lengthOk, false);
  assert.equal(shortPw.ready, false);

  const mismatch = evaluatePasswordRules('Secret123', 'Secret124');
  assert.equal(mismatch.lengthOk, true);
  assert.equal(mismatch.matchesConfirm, false);
  assert.equal(mismatch.ready, false);

  const ok = evaluatePasswordRules('Secret123', 'Secret123');
  assert.equal(ok.lengthOk, true);
  assert.equal(ok.matchesConfirm, true);
  assert.equal(ok.hasLetterAndNumber, true);
  assert.equal(ok.ready, true);

  assert.equal(formatCountdown(600), '10:00');
  assert.equal(formatCountdown(65), '01:05');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(-5), '00:00');
});

test('SessionGuard allows unauthenticated access to /forgot-password and login links to it', () => {
  const layoutContent = fs.readFileSync(path.join(SRC_ROOT, 'app/_layout.tsx'), 'utf8');
  assert.match(layoutContent, /page === 'forgot-password'/);
  assert.match(layoutContent, /Stack\.Screen name="forgot-password"/);

  const loginContent = fs.readFileSync(path.join(SRC_ROOT, 'app/login.tsx'), 'utf8');
  assert.match(loginContent, /\/forgot-password/);
});
