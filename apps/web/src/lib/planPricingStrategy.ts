/**
 * Public marketing + fallback billing amounts. Keep in sync with `app/plans/PlansClient.tsx`
 * FALLBACK_PLANS and `/api/billing/config`.
 *
 * Strategy: yearly bill = 12 × (yearly monthly equivalent). Savings % = (monthly − yearlyEquiv) / monthly
 * vs list monthly price (same as per-card `savePercent` on the plans page).
 */

export const PLAN_BASIC_MONTHLY_USD = 5;
export const PLAN_BASIC_YEARLY_MONTHLY_EQ_USD = 3;
export const PLAN_PRO_MONTHLY_USD = 10;
export const PLAN_PRO_YEARLY_MONTHLY_EQ_USD = 7;

/** (monthly − yearlyEquiv) / monthly, as integer percent */
export function percentSavedVsMonthlyList(monthly: number, yearlyMonthlyEquivalent: number): number {
  if (monthly <= 0) return 0;
  return Math.round((100 * (monthly - yearlyMonthlyEquivalent)) / monthly);
}

export const YEARLY_SAVE_PERCENT_BASIC = percentSavedVsMonthlyList(
  PLAN_BASIC_MONTHLY_USD,
  PLAN_BASIC_YEARLY_MONTHLY_EQ_USD,
);
export const YEARLY_SAVE_PERCENT_PRO = percentSavedVsMonthlyList(
  PLAN_PRO_MONTHLY_USD,
  PLAN_PRO_YEARLY_MONTHLY_EQ_USD,
);

/** Highest savings among paid tiers — shown on “Yearly” toggle */
export const YEARLY_SAVE_UP_TO_PERCENT = Math.max(YEARLY_SAVE_PERCENT_BASIC, YEARLY_SAVE_PERCENT_PRO);

export const BASIC_YEARLY_TOTAL_USD = PLAN_BASIC_YEARLY_MONTHLY_EQ_USD * 12;
export const PRO_YEARLY_TOTAL_USD = PLAN_PRO_YEARLY_MONTHLY_EQ_USD * 12;
