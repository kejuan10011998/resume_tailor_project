import Image from 'next/image';
import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import {
  BRAND_COMPANY,
  BRAND_COMPANY_SITE_URL,
  BRAND_CONTACT_EMAIL,
  BRAND_CONTACT_MAILTO,
  BRAND_LOGO_ALT,
  BRAND_LOGO_FULL_SVG,
  BRAND_PRODUCT,
  BRAND_TAGLINE,
  SIGNUP_BONUS_ENABLED,
  formatSignupBonusUsd,
} from '@/lib/branding';
import { LandingPricingSection } from '@/components/marketing/LandingPricingSection';
import { LandingReferralProgram } from '@/components/marketing/LandingReferralProgram';

export default async function Home() {
  const session = await getServerSession(authOptions);
  const ctaHref = session ? '/generate' : '/register';
  const secondaryHref = session ? '/dashboard' : '/login';

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#f3f5f8]">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[42rem] bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(99,102,241,0.18),transparent_55%),linear-gradient(180deg,#eef1f7_0%,#f3f5f8_55%,#f3f5f8_100%)]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -left-24 top-40 h-72 w-72 rounded-full bg-sky-200/30 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-16 top-24 h-80 w-80 rounded-full bg-indigo-200/25 blur-3xl"
        aria-hidden
      />

      <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-6 sm:px-6 sm:py-8">
        <header className="mb-10 flex items-center justify-between gap-4">
          <Link href="/" className="group flex items-center gap-3">
            <Image
              src={BRAND_LOGO_FULL_SVG}
              alt={BRAND_LOGO_ALT}
              width={148}
              height={36}
              priority
              className="h-8 w-auto transition group-hover:opacity-90 sm:h-9"
            />
            <span className="hidden h-6 w-px bg-slate-300/80 sm:block" aria-hidden />
            <span className="hidden text-sm font-medium tracking-tight text-slate-600 sm:inline">
              {BRAND_PRODUCT}
            </span>
          </Link>
          {session ? (
            <div className="flex items-center gap-2 sm:gap-3">
              <Link
                href="/dashboard"
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
              >
                Dashboard
              </Link>
              <Link
                href="/signout"
                className="rounded-xl border border-slate-300/90 bg-white/80 px-4 py-2 text-sm font-medium text-slate-700 backdrop-blur transition hover:bg-white"
              >
                Sign out
              </Link>
            </div>
          ) : (
            <div className="flex gap-2 sm:gap-3">
              <Link
                href="/login"
                className="rounded-xl border border-slate-300/90 bg-white/80 px-4 py-2 text-sm font-medium text-slate-700 backdrop-blur transition hover:bg-white"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
              >
                Sign up
              </Link>
            </div>
          )}
        </header>

        <section className="relative mb-10 grid items-center gap-10 lg:mb-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-600">
              {BRAND_COMPANY} · {BRAND_PRODUCT}
            </p>
            <h1 className="mt-3 text-balance text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl">
              {BRAND_COMPANY}
            </h1>
            <p className="mt-3 text-lg font-medium text-slate-700 sm:text-xl">{BRAND_TAGLINE}</p>
            <p className="mt-4 max-w-md text-pretty text-base leading-relaxed text-slate-600">
              Parse job links, tailor your resume for each role, and export polished applications in minutes.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href={ctaHref}
                className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition hover:bg-indigo-500"
              >
                {session ? 'Go to Generate' : 'Start free'}
              </Link>
              <Link
                href={secondaryHref}
                className="inline-flex items-center justify-center rounded-xl border border-slate-300/90 bg-white/90 px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-white"
              >
                {session ? 'Open dashboard' : 'I already have an account'}
              </Link>
            </div>
            {SIGNUP_BONUS_ENABLED ? (
              <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1.5 text-xs font-medium text-emerald-900">
                <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                  New
                </span>
                {formatSignupBonusUsd()} free credit on signup
              </p>
            ) : null}
          </div>

          <div className="relative mx-auto w-full max-w-lg lg:max-w-none">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-indigo-200/40 via-white/20 to-sky-200/30 blur-2xl" aria-hidden />
            <div className="relative overflow-hidden rounded-[1.75rem] border border-white/70 bg-white/70 p-3 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.45)] backdrop-blur-sm sm:p-4">
              <Image
                src="/mock/hero-docs.svg"
                alt="Resume and cover letter preview"
                width={720}
                height={520}
                className="h-auto w-full rounded-2xl"
                priority
              />
            </div>
          </div>
        </section>

        <LandingReferralProgram loggedIn={Boolean(session)} />

        <LandingPricingSection ctaHref={ctaHref} loggedIn={Boolean(session)} />

        <footer className="mt-12 border-t border-slate-200/80 pt-8 text-center text-sm text-slate-500">
          <p>
            <a
              href={BRAND_COMPANY_SITE_URL}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-slate-700 hover:text-slate-900"
            >
              {BRAND_COMPANY}
            </a>
            {' · '}
            <a href={BRAND_CONTACT_MAILTO} className="text-indigo-600 hover:text-indigo-800">
              {BRAND_CONTACT_EMAIL}
            </a>
          </p>
          <p className="mt-2 text-xs text-slate-400">
            AI software products for real business impact — visit our company site for more.
          </p>
        </footer>
      </div>
    </main>
  );
}
