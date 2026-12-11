import { isEmailConfigured } from '../services/email.js';

/**
 * When true, new sign-ups must verify email before login / API access.
 * Off when DISABLE_EMAIL_VERIFICATION is set, or when no email provider is configured (local dev).
 */
export function shouldVerifyEmail(): boolean {
  const v = process.env.DISABLE_EMAIL_VERIFICATION?.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes') return false;
  return isEmailConfigured();
}
