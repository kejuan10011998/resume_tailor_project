'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import { CreditCard, ArrowDownCircle, ArrowUpCircle, FileText, Gift, Sparkles } from 'lucide-react';
import { REFERRAL_FIRST_TOPUP_BONUS_PERCENT } from '@/lib/branding';

type LedgerEntry = {
  id: string;
  entryType: string;
  actionType: string | null;
  amountUsd: number;
  balanceAfterUsd: number | null;
  reference: string | null;
  metadata?: unknown;
  createdAt: string;
};

type BalanceResponse = {
  balanceUsd: number;
  ledger: LedgerEntry[];
};

type Props = {
  apiUrl: string;
  accessToken: string | null;
  userName: string;
  isAdmin?: boolean;
  /** Shown in invite hint; omit to hide */
  referralCode?: string | null;
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function actionLabel(actionType: string | null, entryType: string): string {
  if (actionType === 'TOPUP') return 'Top-up';
  if (actionType === 'JD_PARSE') return 'JD parse';
  if (actionType === 'RESUME_TAILOR') return 'Tailor';
  if (actionType === 'SUBSCRIPTION_RENEWAL') return 'Plan renewal (auto)';
  if (actionType === 'ADJUSTMENT') return entryType === 'DEBIT' ? 'Subscription / adjustment' : 'Adjustment';
  return entryType === 'CREDIT' ? 'Deposit' : 'Charge';
}

export default function BillingClient({
  apiUrl,
  accessToken,
  userName,
  isAdmin = false,
  referralCode = null,
}: Props) {
  const [data, setData] = useState<BalanceResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/api/billing/balance`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (res.ok) {
          const json = (await res.json()) as BalanceResponse;
          setData(json);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [accessToken, apiUrl]);

  const ledger = data?.ledger ?? [];
  const topupHistory = ledger.filter((e) => e.actionType === 'TOPUP');
  const spendHistory = ledger.filter((e) => e.entryType === 'DEBIT' && e.amountUsd > 0);

  return (
    <SubpageLayout maxWidth="full">
      <NavPageHeader
        title="Billing"
        subtitle="Balance, top-up history, and spend history"
        userName={userName}
        isAdmin={isAdmin}
        backHref="/dashboard"
        backLabel="Dashboard"
        rightAction={
          <Link
            href="/topup"
            className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Top up wallet
          </Link>
        }
      />

      {referralCode ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-sm text-indigo-950 shadow-sm">
          <div className="flex flex-wrap items-start gap-2">
            <Gift className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" aria-hidden />
            <p className="min-w-0 flex-1 leading-relaxed">
              <span className="font-semibold text-indigo-950">Invite friends.</span> Share your referral link or code from{' '}
              <Link href="/settings#referrals" className="font-medium text-indigo-800 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-950">
                Settings → Referrals
              </Link>
              . When someone signs up with it and completes their <strong>first wallet top-up</strong>, you earn a{' '}
              one-time <strong>{REFERRAL_FIRST_TOPUP_BONUS_PERCENT}%</strong> bonus as credit. Your code is not your email
              — it&apos;s the short code shown there.
            </p>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          Loading…
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-slate-700">
              <CreditCard className="h-5 w-5 text-indigo-500" />
              <span className="font-semibold">Current balance</span>
            </div>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {data != null ? `$${data.balanceUsd.toFixed(2)}` : '—'}
            </p>
            <Link
              href="/topup"
              className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-indigo-600 hover:text-indigo-700"
            >
              Top up wallet
            </Link>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <ArrowDownCircle className="h-5 w-5 text-emerald-500" />
              Top-up history
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              When you added funds to your prepaid balance
            </p>
            {topupHistory.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">No top-ups yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[400px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500">
                      <th className="py-2 pr-4 font-medium">Date</th>
                      <th className="py-2 pr-4 font-medium">Amount</th>
                      <th className="py-2 pr-4 font-medium">Balance after</th>
                      <th className="py-2 font-medium">Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topupHistory.map((e) => (
                      <tr key={e.id} className="border-b border-slate-100">
                        <td className="py-2 pr-4 text-slate-700">{formatDate(e.createdAt)}</td>
                        <td className="py-2 pr-4 font-medium text-emerald-700">
                          +${e.amountUsd.toFixed(2)}
                        </td>
                        <td className="py-2 pr-4 text-slate-700">
                          {e.balanceAfterUsd != null ? `$${e.balanceAfterUsd.toFixed(2)}` : '—'}
                        </td>
                        <td className="py-2 text-slate-500 truncate max-w-[180px]" title={e.reference ?? undefined}>
                          {e.reference ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <ArrowUpCircle className="h-5 w-5 text-amber-500" />
              Spend history
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              When you used your balance for JD parsing, tailoring, or subscriptions
            </p>
            {spendHistory.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">No spend yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[400px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500">
                      <th className="py-2 pr-4 font-medium">Date</th>
                      <th className="py-2 pr-4 font-medium">Type</th>
                      <th className="py-2 pr-4 font-medium">Amount</th>
                      <th className="py-2 pr-4 font-medium">Balance after</th>
                      <th className="py-2 font-medium">Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spendHistory.map((e) => (
                      <tr key={e.id} className="border-b border-slate-100">
                        <td className="py-2 pr-4 text-slate-700">{formatDate(e.createdAt)}</td>
                        <td className="py-2 pr-4">
                          {e.actionType === 'JD_PARSE' ? (
                            <span className="inline-flex items-center gap-1 text-slate-700">
                              <FileText className="h-3.5 w-3.5" />
                              {actionLabel(e.actionType, e.entryType)}
                            </span>
                          ) : e.actionType === 'RESUME_TAILOR' ? (
                            <span className="inline-flex items-center gap-1 text-slate-700">
                              <Sparkles className="h-3.5 w-3.5" />
                              {actionLabel(e.actionType, e.entryType)}
                            </span>
                          ) : (
                            actionLabel(e.actionType, e.entryType)
                          )}
                        </td>
                        <td className="py-2 pr-4 font-medium text-amber-700">
                          −${e.amountUsd.toFixed(4)}
                        </td>
                        <td className="py-2 pr-4 text-slate-700">
                          {e.balanceAfterUsd != null ? `$${e.balanceAfterUsd.toFixed(4)}` : '—'}
                        </td>
                        <td className="py-2 text-slate-500 truncate max-w-[180px]" title={e.reference ?? undefined}>
                          {e.reference ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      <p className="text-center text-sm text-slate-500">
        <Link href="/dashboard" className="text-indigo-600 hover:underline">
          Dashboard
        </Link>
        {' · '}
        <Link href="/plans" className="text-indigo-600 hover:underline">
          Plans
        </Link>
        {' · '}
        <Link href="/topup" className="text-indigo-600 hover:underline">
          Top up
        </Link>
      </p>
    </SubpageLayout>
  );
}
