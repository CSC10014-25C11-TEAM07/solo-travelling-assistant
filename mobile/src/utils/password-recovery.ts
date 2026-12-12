/**
 * Pure validation, normalization, and formatting helpers for Password Recovery.
 */

const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
const EMAIL_RE = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,63}$/;
const OTP_RE = /^\d{6}$/;

export function isValidUsername(raw: string): boolean {
  return USERNAME_RE.test(raw.trim().toLowerCase());
}

export function isValidRecoveryEmail(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 120) return false;
  return EMAIL_RE.test(cleaned);
}

export function normalizeRecoveryIdentifier(raw: string): {
  value: string;
  kind: 'email' | 'username' | 'invalid';
} {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return { value: '', kind: 'invalid' };
  if (cleaned.includes('@')) {
    return isValidRecoveryEmail(cleaned)
      ? { value: cleaned, kind: 'email' }
      : { value: cleaned, kind: 'invalid' };
  }
  return isValidUsername(cleaned)
    ? { value: cleaned, kind: 'username' }
    : { value: cleaned, kind: 'invalid' };
}

export function normalizeOtpDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function isValidOtpCode(raw: string): boolean {
  return OTP_RE.test(raw.trim());
}

export function normalizeRecoveryKey(raw: string): string {
  const alnum = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (alnum.startsWith('SOLO') && alnum.length === 16) {
    const body = alnum.slice(4);
    return `SOLO-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  }
  if (alnum.length === 12) {
    return `SOLO-${alnum.slice(0, 4)}-${alnum.slice(4, 8)}-${alnum.slice(8, 12)}`;
  }
  return raw.trim().toUpperCase();
}

export function isPlausibleRecoveryKey(raw: string): boolean {
  const normalized = normalizeRecoveryKey(raw);
  return /^SOLO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized);
}

export type PasswordRuleReport = {
  lengthOk: boolean;
  matchesConfirm: boolean;
  hasLetterAndNumber: boolean;
  ready: boolean;
};

export function evaluatePasswordRules(password: string, confirm: string): PasswordRuleReport {
  const chars = Array.from(password);
  const lengthOk = chars.length >= 6 && chars.length <= 128;
  const matchesConfirm = confirm.length > 0 && password === confirm;
  const hasLetterAndNumber = /[A-Za-z]/.test(password) && /\d/.test(password);
  return {
    lengthOk,
    matchesConfirm,
    hasLetterAndNumber,
    ready: lengthOk && matchesConfirm,
  };
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
