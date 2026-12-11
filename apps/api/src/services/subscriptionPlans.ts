import { SubscriptionPlan } from 'database';

export const BILLING_SUBSCRIPTION_PLANS = [
  {
    code: 'FREE',
    title: 'Free',
    priceUsdMonthly: 0,
    priceUsdYearlyMonthlyEquivalent: 0,
    resumesLimit: 1,
    downloads: 'unlimited',
    pdfDownloads: 'unlimited',
  },
  {
    code: 'BASIC',
    title: 'Basic',
    priceUsdMonthly: 5,
    priceUsdYearlyMonthlyEquivalent: 3,
    resumesLimit: 3,
    downloads: 'unlimited',
    pdfDownloads: 'unlimited',
  },
  {
    code: 'PRO',
    title: 'Pro',
    priceUsdMonthly: 10,
    priceUsdYearlyMonthlyEquivalent: 7,
    resumesLimit: null,
    downloads: 'unlimited',
    pdfDownloads: 'unlimited',
  },
] as const;

export type PublicPlanCode = (typeof BILLING_SUBSCRIPTION_PLANS)[number]['code'];
export type BillingCycle = 'MONTHLY' | 'YEARLY';

/** Next period end from a billing anchor (subscription start or previous period end). */
export function addSubscriptionPeriodEnd(from: Date, cycle: BillingCycle): Date {
  const d = new Date(from.getTime());
  if (cycle === 'YEARLY') {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
  } else {
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return d;
}

export function normalizePlan(plan: SubscriptionPlan | string | null | undefined): PublicPlanCode {
  if (plan === 'BASIC' || plan === 'PRO' || plan === 'FREE') return plan;
  if (plan === 'ENTERPRISE') return 'PRO';
  return 'FREE';
}

export function getResumeLimitForPlan(plan: SubscriptionPlan | string | null | undefined): number | null {
  const normalized = normalizePlan(plan);
  const row = BILLING_SUBSCRIPTION_PLANS.find((p) => p.code === normalized);
  if (!row) return 1;
  /** `null` means unlimited (Pro); do not use `??` here — `null ?? 1` would wrongly cap Pro at 1. */
  return row.resumesLimit;
}

export function getMonthlyPriceForPlan(plan: PublicPlanCode): number {
  const row = BILLING_SUBSCRIPTION_PLANS.find((p) => p.code === plan);
  return row?.priceUsdMonthly ?? 0;
}

export function getPriceForPlan(plan: PublicPlanCode, cycle: BillingCycle): number {
  const row = BILLING_SUBSCRIPTION_PLANS.find((p) => p.code === plan);
  if (!row) return 0;
  return cycle === 'YEARLY'
    ? row.priceUsdYearlyMonthlyEquivalent
    : row.priceUsdMonthly;
}

export function getPlanSavePercent(plan: PublicPlanCode): number {
  const row = BILLING_SUBSCRIPTION_PLANS.find((p) => p.code === plan);
  if (!row || row.priceUsdMonthly <= 0) return 0;
  const saved = row.priceUsdMonthly - row.priceUsdYearlyMonthlyEquivalent;
  return Math.max(0, Math.round((saved / row.priceUsdMonthly) * 100));
}

export function getMaxSavePercent(): number {
  const percents = BILLING_SUBSCRIPTION_PLANS.map((p) =>
    p.priceUsdMonthly > 0
      ? Math.round(
          ((p.priceUsdMonthly - p.priceUsdYearlyMonthlyEquivalent) / p.priceUsdMonthly) * 100,
        )
      : 0,
  );
  return Math.max(0, ...percents);
}
