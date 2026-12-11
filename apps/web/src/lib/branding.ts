/**
 * AICraftRP production branding.
 * Company site: https://www.aicraftrp.com/
 * Contact: contact@aicraftrp.com
 *
 * If this app is on a subdomain (e.g. resume.aicraftrp.com), set NEXT_PUBLIC_APP_URL and API FRONTEND_URL to that URL.
 */
export const BRAND_COMPANY = 'AICraftRP';
/** Product line hosted at this app (resume tailoring) */
export const BRAND_PRODUCT = 'Resume';
/** Browser tab title */
export const BRAND_SITE_TITLE = `${BRAND_COMPANY} · ${BRAND_PRODUCT}`;
export const BRAND_TAGLINE = 'AI-tailored resumes and cover letters';
export const BRAND_DESCRIPTION = `${BRAND_TAGLINE} — an ${BRAND_COMPANY} product.`;
export const BRAND_COMPANY_SITE_URL = 'https://www.aicraftrp.com/';
export const BRAND_CONTACT_EMAIL = 'contact@aicraftrp.com';
export const BRAND_CONTACT_MAILTO = `mailto:${BRAND_CONTACT_EMAIL}`;
/** Alt text for logo / marks */
export const BRAND_LOGO_ALT = BRAND_COMPANY;

/** Public asset paths (see `public/`) */
export const BRAND_APP_ICON = '/icon.svg';
/** Wordmark / marketing (SVG) */
export const BRAND_LOGO_FULL_SVG = '/logo-full-dark.svg';
/** Compact mark (SVG) */
export const BRAND_LOGO_MARK_SVG = '/logo-mark.svg';

/**
 * Welcome credit shown on marketing (keep in sync with API `SIGNUP_BONUS_USD`).
 * Set `NEXT_PUBLIC_SIGNUP_BONUS_USD=0` to hide bonus messaging.
 */
function readPublicSignupBonusUsd(): number {
  const raw = process.env.NEXT_PUBLIC_SIGNUP_BONUS_USD?.trim();
  if (raw === '0' || raw === 'false') return 0;
  if (raw === undefined || raw === '') return 0.2;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0.2;
  return Math.round(n * 1e6) / 1e6;
}

export const SIGNUP_BONUS_USD = readPublicSignupBonusUsd();
export const SIGNUP_BONUS_ENABLED = SIGNUP_BONUS_USD > 0;

export function formatSignupBonusUsd(): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(SIGNUP_BONUS_USD);
}

/**
 * Referral bonus: referrer earns this percent of the referred user’s first wallet top-up (once per referred user).
 * Keep in sync with API (`applyReferrerFirstTopupBonusInTx` in billing service).
 */
export const REFERRAL_FIRST_TOPUP_BONUS_PERCENT = 10;
