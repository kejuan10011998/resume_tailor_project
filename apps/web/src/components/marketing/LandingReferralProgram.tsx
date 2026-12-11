import Link from 'next/link';
import { Gift, Share2, Wallet } from 'lucide-react';
import { BRAND_COMPANY, REFERRAL_FIRST_TOPUP_BONUS_PERCENT } from '@/lib/branding';

type Props = {
  loggedIn: boolean;
};

export function LandingReferralProgram({ loggedIn }: Props) {
  const pct = REFERRAL_FIRST_TOPUP_BONUS_PERCENT;

  return (
    <section
      aria-labelledby="landing-referral-heading"
      className="relative mb-8 overflow-hidden rounded-3xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50 via-white to-violet-50/90 shadow-[0_1px_0_0_rgba(15,23,42,0.04)]"
    >
      <div
        className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-violet-200/40 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-20 -left-12 h-56 w-56 rounded-full bg-indigo-200/35 blur-3xl"
        aria-hidden
      />

      <div className="relative px-5 py-8 sm:px-10 sm:py-10">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
          <div className="flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-600">Referral rewards</p>
            <h2
              id="landing-referral-heading"
              className="mt-2 text-balance text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl"
            >
              Turn introductions into account credit
            </h2>
            <p className="mt-4 text-pretty text-base leading-relaxed text-slate-600 sm:text-lg">
              Know someone who is job hunting? Share your personal referral code. When they join {BRAND_COMPANY} and
              complete their <strong className="font-semibold text-slate-800">first wallet top-up</strong>, you earn{' '}
              <strong className="font-semibold text-indigo-800">{pct}% of that top-up</strong> added straight to your
              balance — <span className="whitespace-nowrap">a one-time thank-you per friend</span>, with no limit on how
              many people you can refer.
            </p>
            <p className="mt-3 text-sm text-slate-500">
              Your friends keep every dollar they add; the bonus is our way of saying thanks for spreading the word.
            </p>
          </div>

          <ol className="flex w-full flex-col gap-4 sm:max-w-md lg:max-w-sm lg:shrink-0">
            <li className="flex gap-4 rounded-2xl border border-white/80 bg-white/70 p-4 shadow-sm backdrop-blur-sm">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                <Share2 className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold text-slate-900">Share your code</p>
                <p className="mt-1 text-sm leading-snug text-slate-600">
                  After you sign up, copy your code or invite link from Settings — one tap to share with anyone you trust.
                </p>
              </div>
            </li>
            <li className="flex gap-4 rounded-2xl border border-white/80 bg-white/70 p-4 shadow-sm backdrop-blur-sm">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                <Wallet className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold text-slate-900">They top up when they are ready</p>
                <p className="mt-1 text-sm leading-snug text-slate-600">
                  There is no rush. The reward triggers on their first confirmed wallet deposit — the moment they invest
                  in their search.
                </p>
              </div>
            </li>
            <li className="flex gap-4 rounded-2xl border border-white/80 bg-white/70 p-4 shadow-sm backdrop-blur-sm">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <Gift className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold text-slate-900">You earn {pct}% — automatically</p>
                <p className="mt-1 text-sm leading-snug text-slate-600">
                  Bonus credit lands in your account as soon as their first top-up clears. Use it for parsing, tailoring,
                  and exports like any other balance.
                </p>
              </div>
            </li>
          </ol>
        </div>

        <div className="mt-8 flex flex-col items-stretch gap-3 border-t border-indigo-100/80 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-center text-sm text-slate-600 sm:text-left">
            {loggedIn ? (
              <>
                Your referral code is in{' '}
                <Link href="/settings" className="font-semibold text-indigo-700 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-900">
                  Settings
                </Link>
                .
              </>
            ) : (
              <>
                New here? Create an account — you will get your own code to share in seconds.
              </>
            )}
          </p>
          <div className="flex flex-wrap justify-center gap-3 sm:justify-end">
            {loggedIn ? (
              <Link
                href="/settings"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              >
                Open Settings
              </Link>
            ) : (
              <>
                <Link
                  href="/register"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                >
                  Sign up free
                </Link>
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
                >
                  Sign in
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
