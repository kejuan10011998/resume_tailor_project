'use client';

import { useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import {
  BASIC_YEARLY_TOTAL_USD,
  PLAN_BASIC_MONTHLY_USD,
  PLAN_BASIC_YEARLY_MONTHLY_EQ_USD,
  PLAN_PRO_MONTHLY_USD,
  PLAN_PRO_YEARLY_MONTHLY_EQ_USD,
  PRO_YEARLY_TOTAL_USD,
  YEARLY_SAVE_UP_TO_PERCENT,
} from '@/lib/planPricingStrategy';

type Props = {
  ctaHref: string;
  loggedIn: boolean;
};

export function LandingPricingSection({ ctaHref, loggedIn }: Props) {
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const yearly = cycle === 'yearly';

  return (
    <section className="mt-8 rounded-3xl border border-slate-200/90 bg-white/90 p-6 shadow-sm shadow-slate-900/[0.03] backdrop-blur-sm sm:p-8">
      <div className="mx-auto mb-2 max-w-xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-600">Plans</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
          Pick the plan that fits your search
        </h2>
      </div>
      <div className="mx-auto mb-8 mt-6 flex justify-center">
        <div
          className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 text-xs shadow-sm"
          role="tablist"
          aria-label="Billing period"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!yearly}
            onClick={() => setCycle('monthly')}
            className={cn(
              'relative z-10 rounded-full px-4 py-2 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2',
              !yearly ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            Monthly
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={yearly}
            onClick={() => setCycle('yearly')}
            className={cn(
              'relative z-10 inline-flex items-center gap-2 rounded-full px-3 py-2 pl-4 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 sm:gap-2.5 sm:pr-4',
              yearly ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            <span>Yearly</span>
            <span
              className={cn(
                'whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                yearly
                  ? 'bg-emerald-400/25 text-emerald-100 ring-1 ring-emerald-400/40'
                  : 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200/80',
              )}
            >
              Save up to {YEARLY_SAVE_UP_TO_PERCENT}%
            </span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 p-5">
          <h3 className="text-2xl font-semibold text-slate-900">Free</h3>
          <p className="mt-1 text-sm text-slate-500">truly free forever</p>
          <p className="mt-4 text-4xl font-semibold text-slate-900">$0</p>
          <p className="text-sm text-slate-500">{yearly ? '/year' : '/month'}</p>
          <p className="mt-4 text-sm text-slate-600">Resumes: 1</p>
          <p className="text-sm text-slate-600">Downloads: unlimited</p>
          <Link
            href={ctaHref}
            className="mt-6 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {loggedIn ? 'Current option' : 'Start free'}
          </Link>
        </article>

        <article className="rounded-2xl border border-slate-200 p-5">
          <h3 className="text-2xl font-semibold text-slate-900">Basic</h3>
          <p className="mt-1 text-sm text-slate-500">for active job hunting</p>
          {yearly ? (
            <>
              <p className="mt-4 text-4xl font-semibold text-slate-900">${BASIC_YEARLY_TOTAL_USD}</p>
              <p className="text-sm text-slate-500">/year</p>
              <p className="mt-1 text-xs text-slate-500">
                ${PLAN_BASIC_YEARLY_MONTHLY_EQ_USD}/mo billed annually
              </p>
            </>
          ) : (
            <>
              <p className="mt-4 text-4xl font-semibold text-slate-900">${PLAN_BASIC_MONTHLY_USD}</p>
              <p className="text-sm text-slate-500">/month</p>
            </>
          )}
          <p className="mt-4 text-sm text-slate-600">Resumes: 3</p>
          <p className="text-sm text-slate-600">Downloads: unlimited</p>
          <Link
            href={ctaHref}
            className="mt-6 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Choose Basic
          </Link>
        </article>

        <article className="relative rounded-2xl border-2 border-indigo-300 p-5">
          <span className="absolute right-4 top-4 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
            POPULAR
          </span>
          <h3 className="text-2xl font-semibold text-slate-900">Pro</h3>
          <p className="mt-1 text-sm text-slate-500">for serious job hunting</p>
          {yearly ? (
            <>
              <p className="mt-4 text-4xl font-semibold text-slate-900">${PRO_YEARLY_TOTAL_USD}</p>
              <p className="text-sm text-slate-500">/year</p>
              <p className="mt-1 text-xs text-slate-500">
                ${PLAN_PRO_YEARLY_MONTHLY_EQ_USD}/mo billed annually
              </p>
            </>
          ) : (
            <>
              <p className="mt-4 text-4xl font-semibold text-slate-900">${PLAN_PRO_MONTHLY_USD}</p>
              <p className="text-sm text-slate-500">/month</p>
            </>
          )}
          <p className="mt-4 text-sm text-slate-600">Resumes: unlimited</p>
          <p className="text-sm text-slate-600">PDF downloads: unlimited</p>
          <Link
            href={ctaHref}
            className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Choose Pro
          </Link>
        </article>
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
            <tr className="border-b border-slate-100">
              <td className="py-3">Job Link Parsing</td>
              <td className="py-3">Included</td>
              <td className="py-3">Included</td>
              <td className="py-3">Included</td>
            </tr>
            <tr>
              <td className="py-3 font-medium text-slate-900">
                {yearly ? 'Price (billed annually)' : 'Monthly price'}
              </td>
              <td className="py-3">$0</td>
              <td className="py-3">
                {yearly ? `$${BASIC_YEARLY_TOTAL_USD}/yr` : `$${PLAN_BASIC_MONTHLY_USD}/mo`}
              </td>
              <td className="py-3">
                {yearly ? `$${PRO_YEARLY_TOTAL_USD}/yr` : `$${PLAN_PRO_MONTHLY_USD}/mo`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
