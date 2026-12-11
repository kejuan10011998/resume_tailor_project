import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import Link from 'next/link';
import Image from 'next/image';
import {
  BarChart3,
  FileText,
  Search,
  Plus,
  ListChecks,
  Sparkles,
  Layers,
  ArrowRight,
  Wand2,
} from 'lucide-react';
import { BRAND_COMPANY } from '@/lib/branding';
import { DashboardSidebar } from '@/components/nav/DashboardSidebar';
import { DashboardReferralBanner } from '@/components/referral/DashboardReferralBanner';
import { DashboardNewsBell } from '@/components/dashboard/DashboardNewsBell';

function formatResumeListDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken;

  let resumes: Array<{
    id: string;
    name: string | null;
    createdAt: string;
    templateName?: string | null;
  }> = [];
  let usageSummary: {
    totals: {
      parsedJds: number;
      generatedResumes: number;
      jdParseUsed: number;
      tailorUsed: number;
      spentCostUsd: number;
    };
    today: {
      parsedJds: number;
      generatedResumes: number;
      jdParseUsed: number;
      tailorUsed: number;
      spentCostUsd: number;
    };
    limits: { isAdmin: boolean };
    remaining: { jdParse: number | null; tailor: number | null };
    billing: {
      active: boolean;
      pricingMode: 'FIXED' | 'RATE';
      jdParseCostUsd: number;
      tailorCostUsd: number;
      balanceUsd: number;
      affordableJdParseCount: number | null;
      affordableTailorCount: number | null;
    };
    subscription: {
      plan: 'FREE' | 'BASIC' | 'PRO' | 'ENTERPRISE';
      resumeLimit: number | null;
      resumesUsed: number;
      resumesRemaining: number | null;
      billingCycle?: 'MONTHLY' | 'YEARLY' | null;
      periodEndAt?: string | null;
    };
  } = {
    totals: { parsedJds: 0, generatedResumes: 0, jdParseUsed: 0, tailorUsed: 0, spentCostUsd: 0 },
    today: { parsedJds: 0, generatedResumes: 0, jdParseUsed: 0, tailorUsed: 0, spentCostUsd: 0 },
    limits: { isAdmin: false },
    remaining: { jdParse: null, tailor: null },
    billing: {
      active: false,
      pricingMode: 'FIXED',
      jdParseCostUsd: 0,
      tailorCostUsd: 0,
      balanceUsd: 0,
      affordableJdParseCount: 0,
      affordableTailorCount: 0,
    },
    subscription: {
      plan: 'FREE',
      resumeLimit: 1,
      resumesUsed: 0,
      resumesRemaining: 1,
    },
  };

  try {
    const resumesRes = await fetch(`${API_URL}/api/resumes`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      cache: 'no-store',
    });
    if (resumesRes.ok) {
      const resumesData = await resumesRes.json();
      resumes = (resumesData.resumes ?? []) as typeof resumes;
    }
  } catch {
    resumes = [];
  }

  try {
    const usageRes = await fetch(`${API_URL}/api/usage/summary`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      cache: 'no-store',
    });
    if (usageRes.ok) {
      usageSummary = (await usageRes.json()) as typeof usageSummary;
    }
  } catch {
    usageSummary = {
      totals: { parsedJds: 0, generatedResumes: 0, jdParseUsed: 0, tailorUsed: 0, spentCostUsd: 0 },
      today: { parsedJds: 0, generatedResumes: 0, jdParseUsed: 0, tailorUsed: 0, spentCostUsd: 0 },
      limits: { isAdmin: false },
      remaining: { jdParse: null, tailor: null },
      billing: {
        active: false,
        pricingMode: 'FIXED',
        jdParseCostUsd: 0,
        tailorCostUsd: 0,
        balanceUsd: 0,
        affordableJdParseCount: 0,
        affordableTailorCount: 0,
      },
      subscription: {
        plan: 'FREE',
        resumeLimit: 1,
        resumesUsed: 0,
        resumesRemaining: 1,
      },
    };
  }

  let referralCode: string | null = null;
  try {
    const meRes = await fetch(`${API_URL}/api/me`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      cache: 'no-store',
    });
    if (meRes.ok) {
      const me = (await meRes.json()) as { referralCode?: string };
      referralCode = me.referralCode?.trim() || null;
    }
  } catch {
    referralCode = null;
  }

  const creditsUsed = usageSummary.subscription.resumesUsed;
  const creditsTotal =
    usageSummary.subscription.resumeLimit == null
      ? Math.max(usageSummary.subscription.resumesUsed, 1)
      : Math.max(usageSummary.subscription.resumeLimit, 1);
  const atsScore = 96;
  const resumesGenerated = usageSummary.today.generatedResumes;
  const isAdmin = isAdminEmail(session.user.email ?? null);
  const showUpgradeToPro =
    usageSummary.subscription.plan !== 'PRO' && usageSummary.subscription.plan !== 'ENTERPRISE';

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100/70 via-slate-50 to-slate-50">
      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-12 gap-6 lg:justify-between">
          <DashboardSidebar
            currentPath="/dashboard"
            showUpgradeToPro={showUpgradeToPro}
            isAdmin={isAdmin}
          />

          {/* Main */}
          <main className="col-span-12 lg:col-span-9 space-y-6">
            {/* Top bar */}
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-saas sm:flex-row sm:items-center sm:justify-between">
              <div className="flex-1">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    placeholder="Search resumes…"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-12 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                    ⌘K
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {accessToken ? (
                  <DashboardNewsBell apiUrl={API_URL} accessToken={accessToken} autoOpenWhenUnread />
                ) : null}
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
                  <span className="font-medium text-emerald-800">Balance</span>
                  <span className="font-semibold text-emerald-900">
                    ${usageSummary.billing.balanceUsd.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-gradient-to-r from-sky-500 to-indigo-600" />
                  <span className="font-medium">Resumes</span>
                  <span className="text-slate-500">
                    {creditsUsed}/{creditsTotal}
                  </span>
                </div>
                <div className="h-10 w-10 rounded-full bg-gradient-to-br from-slate-200 to-slate-300" />
                <Link
                  href="/signout"
                  className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Sign out
                </Link>
              </div>
            </div>
            <div className="-mt-1 text-xs text-slate-500">
              Updated admin access? Sign out and sign in again to refresh your session.
            </div>

            {/* Hero */}
            <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-gradient-to-br from-white via-indigo-50/80 to-violet-50/60 p-6 shadow-saas sm:p-8">
              <div className="pointer-events-none absolute inset-0 opacity-60 [background:radial-gradient(circle_at_20%_20%,rgba(99,102,241,0.2),transparent_55%),radial-gradient(circle_at_80%_80%,rgba(14,165,233,0.12),transparent_50%)]" />
              <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="max-w-xl">
                  <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600/90">Workspace</p>
                  <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                    Welcome back,{' '}
                    <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">
                      {session.user.name ?? 'there'}
                    </span>
                  </h1>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    Create ATS-optimized resumes tailored for each role — parse job links, generate in batch, export in one flow.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link
                      href="/resumes/new"
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-500"
                    >
                      <Plus className="h-4 w-4" />
                      New resume
                    </Link>
                    <Link
                      href="/generate"
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50"
                    >
                      <Wand2 className="h-4 w-4 text-indigo-600" />
                      Batch tailor for jobs
                    </Link>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="hidden md:block">
                    <div className="relative h-[128px] w-[260px]">
                      <Image
                        src="/mock/hero-docs.svg"
                        alt="Resume samples"
                        fill
                        className="object-contain drop-shadow-[0_24px_30px_rgba(0,0,0,0.25)]"
                        priority
                        unoptimized
                      />
                    </div>
                  </div>
                  <div className="relative overflow-hidden rounded-2xl bg-slate-900 p-4 text-white shadow-lg">
                    <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-emerald-400/25 blur-2xl" />
                    <div className="pointer-events-none absolute -left-10 -bottom-10 h-40 w-40 rounded-full bg-sky-400/20 blur-2xl" />
                    <div className="text-xs text-white/70">ATS Score</div>
                    <div className="mt-1 text-3xl font-semibold">{atsScore}</div>
                    <div className="text-xs text-white/70">/ 100</div>
                  </div>
                </div>
              </div>
            </section>

            {referralCode ? <DashboardReferralBanner referralCode={referralCode} /> : null}

            {/* Middle + Right rail */}
            <section className="grid grid-cols-12 gap-6 items-start">
              {/* Center column (between sidebar and right rail) */}
              <div className="col-span-12 xl:col-span-8 space-y-6">
                {/* User resumes */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-saas sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h2 className="text-lg font-bold tracking-tight text-slate-900">Your resumes</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        Open a resume to edit content, style, and export PDF or DOCX.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/resumes/new"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
                      >
                        <Plus className="h-4 w-4" />
                        New resume
                      </Link>
                      <Link
                        href="/resumes"
                        className="inline-flex items-center text-sm font-semibold text-indigo-600 hover:text-indigo-700"
                      >
                        View all →
                      </Link>
                    </div>
                  </div>

                  {resumes.length === 0 ? (
                    <div className="mt-6 rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 px-6 py-12 text-center">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                        <FileText className="h-6 w-6" />
                      </div>
                      <p className="mt-4 text-sm font-semibold text-slate-900">No resumes yet</p>
                      <p className="mt-1 text-sm text-slate-600">
                        Create your first resume, then tailor it for multiple jobs from Generate.
                      </p>
                      <Link
                        href="/resumes/new"
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                      >
                        <Plus className="h-4 w-4" />
                        Create resume
                      </Link>
                    </div>
                  ) : (
                    <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {resumes.slice(0, 8).map((r) => (
                        <li key={r.id}>
                          <Link
                            href={`/resumes/${r.id}`}
                            className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-indigo-200 hover:bg-indigo-50/40 hover:shadow-sm"
                          >
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                              <FileText className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-slate-900">
                                {r.name?.trim() || 'Untitled resume'}
                              </div>
                              {r.templateName ? (
                                <div className="mt-0.5 truncate text-xs text-slate-500">
                                  Template: {r.templateName}
                                </div>
                              ) : null}
                              <div className="mt-1 text-xs text-slate-400">
                                Created {formatResumeListDate(r.createdAt)}
                              </div>
                            </div>
                            <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Product capabilities */}
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-saas sm:p-6">
                  <h2 className="text-lg font-bold tracking-tight text-slate-900">What you can do here</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {BRAND_COMPANY} helps you go from one base resume to many role-specific versions—fast.
                  </p>
                  <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Link
                      href="/resumes"
                      className="group rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition hover:border-indigo-200 hover:bg-indigo-50/50"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-slate-100">
                        <FileText className="h-5 w-5" />
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-slate-900">Build &amp; edit resumes</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        Create structured resumes with templates, rich editing, and export to PDF or Word.
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 group-hover:gap-2">
                        Open My Resumes <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                    <Link
                      href="/generate"
                      className="group rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition hover:border-indigo-200 hover:bg-indigo-50/50"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-slate-100">
                        <ListChecks className="h-5 w-5" />
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-slate-900">Parse jobs &amp; tailor in batch</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        Paste or upload job links, parse JDs, and generate tailored resumes and cover letters per role.
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 group-hover:gap-2">
                        Go to Generate <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                    <Link
                      href="/analytics"
                      className="group rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition hover:border-indigo-200 hover:bg-indigo-50/50"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-slate-100">
                        <BarChart3 className="h-5 w-5" />
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-slate-900">Track usage</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        See how many job descriptions you&apos;ve parsed and resumes tailored over time.
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 group-hover:gap-2">
                        View analytics <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                    <Link
                      href="/templates"
                      className="group rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition hover:border-indigo-200 hover:bg-indigo-50/50"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-sm ring-1 ring-slate-100">
                        <Layers className="h-5 w-5" />
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-slate-900">Templates &amp; style</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        Design and reuse templates so every tailored resume stays on-brand.
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 group-hover:gap-2">
                        Browse templates <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                  </div>
                  <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-950">
                    <span className="font-semibold text-indigo-900">Tip:</span>{' '}
                    <Sparkles className="inline-block h-3.5 w-3.5 align-text-bottom text-indigo-600" />{' '}
                    Stronger ATS alignment usually comes from tailoring the same base resume to each job&apos;s keywords—use{' '}
                    <Link href="/generate" className="font-semibold underline decoration-indigo-300 underline-offset-2 hover:text-indigo-800">
                      Generate
                    </Link>{' '}
                    after your base resume is ready.
                  </div>
                </section>
              </div>

              {/* Right rail — news panel matches dashboard “square” area above usage */}
              <div className="col-span-12 xl:col-span-4 space-y-6">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-saas sm:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold tracking-tight text-slate-900">Usage overview</h2>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-emerald-800 ring-1 ring-emerald-100">
                      Live
                    </span>
                  </div>
                  <div className="mt-4 grid gap-4">
                    <div className="rounded-2xl bg-slate-50 p-4">
                      <div className="text-xs text-slate-500">
                        Resumes Generated
                      </div>
                      <div className="mt-1 flex items-end justify-between">
                        <div className="text-3xl font-semibold">
                          {resumesGenerated}
                        </div>
                        <div className="text-xs text-emerald-600 font-medium">
                          +32%
                        </div>
                      </div>
                      <div className="mt-3 h-16 rounded-xl bg-gradient-to-r from-indigo-200 via-sky-200 to-emerald-200" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-xs text-slate-500">Parsed JDs (Today)</div>
                        <div className="mt-1 text-2xl font-semibold">
                          {usageSummary.today.parsedJds}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-xs text-slate-500">Parsed JDs (Total)</div>
                        <div className="mt-1 text-2xl font-semibold">
                          {usageSummary.totals.parsedJds}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-xs text-slate-500">JD Parse Used (Today)</div>
                        <div className="mt-1 text-2xl font-semibold">
                          {usageSummary.today.jdParseUsed}
                        </div>
                        <div className="text-xs text-slate-500">
                          Total: {usageSummary.totals.jdParseUsed}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-xs text-slate-500">Tailor Used (Today)</div>
                        <div className="mt-1 text-2xl font-semibold">
                          {usageSummary.today.tailorUsed}
                        </div>
                        <div className="text-xs text-slate-500">
                          Total: {usageSummary.totals.tailorUsed}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-xs text-slate-500">Balance (USD)</div>
                        <div className="mt-1 text-2xl font-semibold">
                          ${usageSummary.billing.balanceUsd.toFixed(2)}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-xs text-slate-500">Tailored Resumes (Total)</div>
                        <div className="mt-1 text-2xl font-semibold">
                          {usageSummary.totals.generatedResumes}
                        </div>
                      </div>
                    </div>
                    <Link
                      href="/analytics"
                      className="inline-block rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                    >
                      View Analytics →
                    </Link>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-saas sm:p-6">
                  <h2 className="text-lg font-bold tracking-tight text-slate-900">Plan &amp; wallet</h2>
                  <p className="mt-2 text-sm text-slate-600">
                    Active plan:{' '}
                    <span className="font-semibold text-slate-900">{usageSummary.subscription.plan}</span>
                  </p>
                  <p className="text-sm text-slate-500">
                    Resumes: {usageSummary.subscription.resumesUsed}
                    {usageSummary.subscription.resumeLimit == null
                      ? ' / Unlimited'
                      : ` / ${usageSummary.subscription.resumeLimit}`}
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-800">
                    Balance: ${usageSummary.billing.balanceUsd.toFixed(2)}
                  </p>
                  <div className="mt-4 flex gap-2">
                    <Link
                      href="/plans"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Manage Plan
                    </Link>
                    <Link
                      href="/topup"
                      className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Top up wallet
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
