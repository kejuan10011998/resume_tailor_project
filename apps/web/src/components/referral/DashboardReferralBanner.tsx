'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Gift, Copy, Check } from 'lucide-react';
import { REFERRAL_FIRST_TOPUP_BONUS_PERCENT } from '@/lib/branding';

type Props = {
  referralCode: string;
};

export function DashboardReferralBanner({ referralCode }: Props) {
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const pct = REFERRAL_FIRST_TOPUP_BONUS_PERCENT;

  function copyLink() {
    if (typeof window === 'undefined') return;
    const link = `${window.location.origin}/register?ref=${encodeURIComponent(referralCode)}`;
    void navigator.clipboard.writeText(link).then(() => {
      setCopied('link');
      setTimeout(() => setCopied(null), 2000);
    });
  }

  function copyCode() {
    void navigator.clipboard.writeText(referralCode).then(() => {
      setCopied('code');
      setTimeout(() => setCopied(null), 2000);
    });
  }

  return (
    <section
      className="rounded-2xl border border-indigo-200/90 bg-gradient-to-r from-indigo-50/95 via-white to-violet-50/80 p-5 shadow-sm"
      aria-labelledby="dashboard-referral-heading"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-indigo-800">
            <Gift className="h-5 w-5 shrink-0" aria-hidden />
            <h2 id="dashboard-referral-heading" className="text-base font-semibold text-slate-900">
              Invite friends & earn credit
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Your <strong className="font-medium text-slate-800">referral code</strong> is only for sharing — it is{' '}
            <strong className="font-medium text-slate-800">not</strong> your name or email. Send the invite link or code;
            when they sign up and complete their <strong className="font-medium text-slate-800">first wallet top-up</strong>
            , you get a <strong className="font-medium text-slate-800">one-time {pct}%</strong> bonus as account credit.
          </p>
          <ol className="mt-3 list-inside list-decimal space-y-1 text-sm text-slate-600">
            <li>Copy your invite link or code below.</li>
            <li>Share it (message, email, social — anywhere).</li>
            <li>They create an account using your link or by pasting the code at sign-up.</li>
          </ol>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 sm:max-w-sm lg:w-72">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-medium tracking-wide text-slate-900">
            {referralCode}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => copyLink()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 min-[380px]:flex-initial"
            >
              {copied === 'link' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied === 'link' ? 'Link copied' : 'Copy invite link'}
            </button>
            <button
              type="button"
              onClick={() => copyCode()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 min-[380px]:flex-initial"
            >
              {copied === 'code' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied === 'code' ? 'Code copied' : 'Copy code only'}
            </button>
          </div>
          <Link
            href="/settings#referrals"
            className="text-center text-sm font-medium text-indigo-700 hover:text-indigo-900 hover:underline"
          >
            Full details in Settings
          </Link>
        </div>
      </div>
    </section>
  );
}
