'use client';

import { useEffect, useState } from 'react';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import Link from 'next/link';
import {
  percentSavedVsMonthlyList,
  PLAN_BASIC_MONTHLY_USD,
  PLAN_BASIC_YEARLY_MONTHLY_EQ_USD,
  PLAN_PRO_MONTHLY_USD,
  PLAN_PRO_YEARLY_MONTHLY_EQ_USD,
  YEARLY_SAVE_UP_TO_PERCENT,
} from '@/lib/planPricingStrategy';
import { cn } from '@/lib/cn';

type UsageSummary = {
  billing: {
    balanceUsd: number;
  };
  subscription: {
    plan: 'FREE' | 'BASIC' | 'PRO';
    resumeLimit: number | null;
    resumesUsed: number;
    resumesRemaining: number | null;
    billingCycle?: 'MONTHLY' | 'YEARLY' | null;
    periodEndAt?: string | null;
  };
};

type Plan = {
  code: 'FREE' | 'BASIC' | 'PRO';
  title: string;
  priceUsdMonthly: number;
  priceUsdYearlyMonthlyEquivalent?: number;
  savePercent?: number;
  resumesLimit: number | null;
  downloads: string;
  pdfDownloads: string;
};

type BillingConfigResponse = {
  plans?: Plan[];
  pricingToggle?: {
    defaultCycle?: 'MONTHLY' | 'YEARLY';
    maxSavePercent?: number;
  };
};

type Props = {
  apiUrl: string;
  accessToken: string | null;
  userName: string;
  isAdmin?: boolean;
};

const FALLBACK_PLANS: Plan[] = [
  {
    code: 'FREE',
    title: 'Free',
    priceUsdMonthly: 0,
    priceUsdYearlyMonthlyEquivalent: 0,
    savePercent: 0,
    resumesLimit: 1,
    downloads: 'unlimited',
    pdfDownloads: 'unlimited',
  },
  {
    code: 'BASIC',
    title: 'Basic',
    priceUsdMonthly: PLAN_BASIC_MONTHLY_USD,
    priceUsdYearlyMonthlyEquivalent: PLAN_BASIC_YEARLY_MONTHLY_EQ_USD,
    savePercent: percentSavedVsMonthlyList(PLAN_BASIC_MONTHLY_USD, PLAN_BASIC_YEARLY_MONTHLY_EQ_USD),
    resumesLimit: 3,
    downloads: 'unlimited',
    pdfDownloads: 'unlimited',
  },
  {
    code: 'PRO',
    title: 'Pro',
    priceUsdMonthly: PLAN_PRO_MONTHLY_USD,
    priceUsdYearlyMonthlyEquivalent: PLAN_PRO_YEARLY_MONTHLY_EQ_USD,
    savePercent: percentSavedVsMonthlyList(PLAN_PRO_MONTHLY_USD, PLAN_PRO_YEARLY_MONTHLY_EQ_USD),
    resumesLimit: null,
    downloads: 'unlimited',
    pdfDownloads: 'unlimited',
  },
];

export default function PlansClient({ apiUrl, accessToken, userName, isAdmin = false }: Props) {
  const [plans, setPlans] = useState<Plan[]>(FALLBACK_PLANS);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatingPlan, setUpdatingPlan] = useState('');
  const [error, setError] = useState('');
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [maxSavePercent, setMaxSavePercent] = useState(YEARLY_SAVE_UP_TO_PERCENT);

  async function loadData() {
    if (!accessToken) return;
    setLoading(true);
    setError('');
    try {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      };
      const [cfgRes, usageRes] = await Promise.all([
        fetch(`${apiUrl}/api/billing/config`, { headers, cache: 'no-store' }),
        fetch(`${apiUrl}/api/usage/summary`, { headers, cache: 'no-store' }),
      ]);
      if (cfgRes.ok) {
        const cfg = (await cfgRes.json()) as BillingConfigResponse;
        if (Array.isArray(cfg.plans) && cfg.plans.length > 0) setPlans(cfg.plans);
        if (cfg.pricingToggle?.defaultCycle) setCycle(cfg.pricingToggle.defaultCycle);
        if (typeof cfg.pricingToggle?.maxSavePercent === 'number') {
          setMaxSavePercent(cfg.pricingToggle.maxSavePercent);
        }
      }
      if (usageRes.ok) {
        const usageData = (await usageRes.json()) as UsageSummary;
        setUsage(usageData);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load plans.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, [accessToken, apiUrl]);

  async function choosePlan(planCode: 'FREE' | 'BASIC' | 'PRO') {
    if (!accessToken) return;
    try {
      setUpdatingPlan(planCode);
      setError('');
      const res = await fetch(`${apiUrl}/api/billing/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ plan: planCode, cycle }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to purchase subscription.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to purchase subscription.');
    } finally {
      setUpdatingPlan('');
    }
  }

  const basicPlan = plans.find((p) => p.code === 'BASIC');
  const proPlan = plans.find((p) => p.code === 'PRO');
  const saveUpToFromPlans = Math.max(
    0,
    ...plans
      .filter((p) => p.code !== 'FREE')
      .map((p) =>
        percentSavedVsMonthlyList(
          p.priceUsdMonthly,
          p.priceUsdYearlyMonthlyEquivalent ?? p.priceUsdMonthly,
        ),
      ),
  );

  return (
    <SubpageLayout maxWidth="6xl">
      <NavPageHeader
          title="Plans & Subscription"
          subtitle="Choose a plan and purchase subscription from your balance."
          userName={userName}
          isAdmin={isAdmin}
        />

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {loading ? <p className="text-sm text-slate-500">Loading plans...</p> : null}

        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm text-indigo-950 shadow-sm">
          <p className="font-semibold text-indigo-950">Automatic renewal</p>
          <p className="mt-1 leading-relaxed text-indigo-900/90">
            Basic and Pro renew automatically from your prepaid wallet balance at the start of each billing period
            (monthly or yearly, matching the toggle below). If your balance is too low, your plan moves to Free,
            and resumes beyond your Free limit are locked until you subscribe again or delete extras. Charges appear
            on your{' '}
            <Link href="/billing" className="font-medium text-indigo-800 underline decoration-indigo-300 underline-offset-2">
              Billing
            </Link>{' '}
            ledger; renewal success and failed attempts are listed on{' '}
            <Link href="/analytics" className="font-medium text-indigo-800 underline decoration-indigo-300 underline-offset-2">
              Analytics
            </Link>
            .
          </p>
          {usage?.subscription?.periodEndAt && usage.subscription.plan !== 'FREE' ? (
            <p className="mt-2 text-xs text-indigo-900/85">
              Current period ends (next renewal attempt):{' '}
              <span className="font-semibold">
                {new Date(usage.subscription.periodEndAt).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </span>
              {usage.subscription.billingCycle ? (
                <span className="text-indigo-800/80">
                  {' '}
                  · {usage.subscription.billingCycle === 'YEARLY' ? 'Yearly' : 'Monthly'} billing
                </span>
              ) : null}
            </p>
          ) : null}
        </div>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-center">
            <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 text-xs">
              <button
                type="button"
                onClick={() => setCycle('MONTHLY')}
                className={[
                  'rounded-full px-4 py-2 font-medium',
                  cycle === 'MONTHLY' ? 'bg-slate-900 text-white' : 'text-slate-600',
                ].join(' ')}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle('YEARLY')}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full px-3 py-2 pl-4 text-xs font-semibold sm:text-sm',
                  cycle === 'YEARLY' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <span>Yearly</span>
                <span
                  className={cn(
                    'whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                    cycle === 'YEARLY'
                      ? 'bg-emerald-400/25 text-emerald-100 ring-1 ring-emerald-400/40'
                      : 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200/80',
                  )}
                >
                  Save up to {Math.max(saveUpToFromPlans, maxSavePercent)}%
                </span>
              </button>
            </div>
          </div>
          <div className="mb-4 text-center text-xs text-slate-500">
            Current balance: ${usage?.billing.balanceUsd?.toFixed(2) ?? '0.00'} | Current plan:{' '}
            {usage?.subscription.plan ?? 'FREE'}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {plans.map((plan) => {
              const active = usage?.subscription.plan === plan.code;
              const displayedPrice =
                cycle === 'YEARLY'
                  ? plan.priceUsdYearlyMonthlyEquivalent ?? plan.priceUsdMonthly
                  : plan.priceUsdMonthly;
              const balance = usage?.billing.balanceUsd ?? 0;
              const canAfford = isAdmin || displayedPrice <= 0 || balance >= displayedPrice;
              return (
                <article
                  key={plan.code}
                  className={[
                    'rounded-2xl border p-5',
                    active ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200 bg-white',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-semibold text-slate-900">{plan.title}</h3>
                    {plan.code === 'PRO' ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        POPULAR
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-3 text-4xl font-semibold text-slate-900">${displayedPrice}</p>
                  <p className="text-sm text-slate-500">/month</p>
                  {cycle === 'YEARLY' && (plan.savePercent ?? 0) > 0 ? (
                    <p className="mt-1 text-xs text-emerald-700">Save {plan.savePercent}%</p>
                  ) : null}
                  <p className="mt-4 text-sm text-slate-700">
                    Resumes: {plan.resumesLimit == null ? 'Unlimited' : plan.resumesLimit}
                  </p>
                  <p className="text-sm text-slate-700">Downloads: Unlimited</p>
                  <button
                    type="button"
                    onClick={() => void choosePlan(plan.code)}
                    disabled={active || Boolean(updatingPlan) || !canAfford}
                    className={[
                      'mt-6 w-full rounded-lg px-4 py-2 text-sm font-medium',
                      active
                        ? 'border border-slate-300 bg-white text-slate-500'
                        : canAfford
                          ? 'bg-slate-900 text-white hover:bg-slate-800'
                          : 'border border-amber-300 bg-amber-50 text-amber-700',
                    ].join(' ')}
                  >
                    {active
                      ? 'Active Plan'
                      : updatingPlan === plan.code
                        ? 'Purchasing…'
                        : canAfford
                          ? 'Purchase Subscription'
                          : 'Insufficient balance'}
                  </button>
                  {!canAfford && !active ? (
                    <p className="mt-2 text-xs text-amber-700">
                      Need ${displayedPrice.toFixed(2)}. Top up wallet first.
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
          <div className="mt-4 flex justify-center">
            <Link
              href="/topup"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Top up with wallet
            </Link>
          </div>

          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="py-3 font-medium">Feature</th>
                  <th className="py-3 font-medium">Free</th>
                  <th className="py-3 font-medium">Basic</th>
                  <th className="py-3 font-medium">Pro</th>
                </tr>
              </thead>
              <tbody className="text-slate-700">
                <tr className="border-b border-slate-100">
                  <td className="py-3">Resumes</td>
                  <td className="py-3">1</td>
                  <td className="py-3">3</td>
                  <td className="py-3">Unlimited</td>
                </tr>
                <tr className="border-b border-slate-100">
                  <td className="py-3">PDF Downloads</td>
                  <td className="py-3">Unlimited</td>
                  <td className="py-3">Unlimited</td>
                  <td className="py-3">Unlimited</td>
                </tr>
                <tr>
                  <td className="py-3">
                    {cycle === 'YEARLY' ? 'Price (billed annually, /mo equiv.)' : 'Monthly price'}
                  </td>
                  <td className="py-3">$0</td>
                  <td className="py-3">
                    $
                    {cycle === 'YEARLY'
                      ? (basicPlan?.priceUsdYearlyMonthlyEquivalent ?? PLAN_BASIC_YEARLY_MONTHLY_EQ_USD)
                      : (basicPlan?.priceUsdMonthly ?? PLAN_BASIC_MONTHLY_USD)}
                  </td>
                  <td className="py-3">
                    $
                    {cycle === 'YEARLY'
                      ? (proPlan?.priceUsdYearlyMonthlyEquivalent ?? PLAN_PRO_YEARLY_MONTHLY_EQ_USD)
                      : (proPlan?.priceUsdMonthly ?? PLAN_PRO_MONTHLY_USD)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
    </SubpageLayout>
  );
}
