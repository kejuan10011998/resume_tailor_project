'use client';

import Link from 'next/link';
import {
  BarChart3,
  BookOpen,
  CreditCard,
  FileText,
  LayoutDashboard,
  Settings,
  Wand2,
  ChevronRight,
  Upload,
  Link2,
  Play,
  Trash2,
  Filter,
  MoreHorizontal,
} from 'lucide-react';
import { useState } from 'react';
import { BRAND_COMPANY, BRAND_TAGLINE } from '@/lib/branding';

type Props = {
  userName: string;
  userEmail: string;
};

type TabId = 'links' | 'history';

export function GenerateClient({ userName, userEmail }: Props) {
  const [activeTab, setActiveTab] = useState<TabId>('links');

  const nav = [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'My Resumes', href: '/resumes', icon: FileText },
    { label: 'Generate', href: '/generate', icon: Wand2 },
    { label: 'Guide', href: '/guide', icon: BookOpen },
    { label: 'Analytics', href: '/analytics', icon: BarChart3 },
    { label: 'Billing', href: '/billing', icon: CreditCard },
    { label: 'Settings', href: '/settings', icon: Settings },
  ] as const;

  const hasRows = false;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto flex max-w-6xl gap-6 px-4 py-6 lg:px-6">
        {/* Sidebar */}
        <aside className="hidden w-60 lg:block">
          <div className="sticky top-6 overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 p-4 text-white shadow-sm">
            <div className="pointer-events-none absolute inset-0 opacity-50 [background:radial-gradient(circle_at_20%_20%,rgba(59,130,246,0.35),transparent_55%),radial-gradient(circle_at_70%_60%,rgba(168,85,247,0.25),transparent_55%)]" />
            <div className="flex items-center gap-3 px-2 py-2">
              <div className="relative grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-500 shadow-[0_0_0_1px_rgba(255,255,255,0.15)]">
                <Wand2 className="h-5 w-5 text-white/90" />
              </div>
              <div className="leading-tight">
                <div className="font-semibold">{BRAND_COMPANY}</div>
                <div className="text-xs text-white/70">{BRAND_TAGLINE}</div>
              </div>
            </div>

            <nav className="mt-4 space-y-1">
              {nav.map((item) => {
                const Icon = item.icon;
                const active = item.label === 'Generate';
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className={[
                      'relative flex items-center justify-between rounded-xl px-3 py-2 text-sm transition-colors',
                      active
                        ? 'bg-white/10 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.10)]'
                        : 'text-white/80 hover:bg-white/5 hover:text-white',
                    ].join(' ')}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={active ? 'h-4 w-4 text-white' : 'h-4 w-4 text-white/70'} />
                      {item.label}
                    </span>
                    <ChevronRight className="h-4 w-4 text-white/35" />
                  </Link>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Main workspace */}
        <main className="flex-1 space-y-4">
          {/* Header */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                Generate AI-Tailored Resumes
              </h1>
              <p className="text-sm text-slate-500">
                Upload or paste job links and manage batch AI tailoring in one workspace.
              </p>
            </div>
            <div className="flex items-center gap-3 text-sm text-slate-500">
              <span className="hidden sm:inline">{userName || userEmail}</span>
              <div className="h-8 w-8 rounded-full bg-gradient-to-br from-slate-200 to-slate-300" />
            </div>
          </div>

          {/* Tabs */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2">
              <div className="inline-flex rounded-xl bg-slate-50 p-1 text-sm">
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  className={[
                    'rounded-lg px-3 py-1.5',
                    activeTab === 'links'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900',
                  ].join(' ')}
                >
                  Job Links
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={[
                    'rounded-lg px-3 py-1.5',
                    activeTab === 'history'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900',
                  ].join(' ')}
                >
                  History
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  <Filter className="h-3.5 w-3.5" />
                  Recent (24h)
                </button>
              </div>
            </div>

            {/* Action bar */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700 hover:bg-slate-100">
                  <Upload className="h-3.5 w-3.5" />
                  Upload .txt
                </button>
                <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50">
                  <Link2 className="h-3.5 w-3.5" />
                  Paste links
                </button>
                <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-white shadow-sm hover:bg-indigo-700">
                  <Play className="h-3.5 w-3.5" />
                  Generate selected
                </button>
                <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50">
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear links
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-500">
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" className="h-3.5 w-3.5 rounded border-slate-300" />
                  <span>Select visible rows</span>
                </label>
              </div>
            </div>

            {/* Table / content */}
            <div className="mt-4">
              {activeTab === 'links' ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center text-sm text-slate-500">
                  {!hasRows ? (
                    <div className="mx-auto max-w-md space-y-4">
                      <div className="text-base font-medium text-slate-900">
                        No job links yet
                      </div>
                      <p>
                        Paste job posting URLs or upload a .txt file with one link per line to start
                        generating AI‑tailored resumes in batch.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2">
                        <button className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
                          <Link2 className="h-3.5 w-3.5" />
                          Paste links
                        </button>
                        <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                          <Upload className="h-3.5 w-3.5" />
                          Upload .txt
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      {/* Placeholder for when real rows exist */}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6 text-sm text-slate-500">
                  <div className="text-base font-medium text-slate-900">
                    No history yet
                  </div>
                  <p className="mt-1">
                    Once you start generating tailored resumes, recent batches will appear here with
                    quick access to exports and previews.
                  </p>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

