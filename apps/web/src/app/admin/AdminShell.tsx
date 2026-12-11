import Link from 'next/link';
import {
  ArrowLeft,
  CreditCard,
  LayoutDashboard,
  LineChart,
  FileText,
  ScrollText,
  Megaphone,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/cn';

type Props = {
  active: 'dashboard' | 'resumes' | 'actions' | 'billing' | 'charts' | 'notice' | 'pre-resume';
  title: string;
  subtitle?: string;
  children: React.ReactNode;
};

const navItems = [
  { id: 'dashboard' as const, label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
  { id: 'charts' as const, label: 'Charts', href: '/admin/charts', icon: LineChart },
  { id: 'billing' as const, label: 'Billing', href: '/admin/billing', icon: CreditCard },
  { id: 'resumes' as const, label: 'User Resumes', href: '/admin/resumes', icon: FileText },
  { id: 'pre-resume' as const, label: 'Pre-resume', href: '/admin/pre-resume', icon: Sparkles },
  { id: 'actions' as const, label: 'Action Logs', href: '/admin/action-logs', icon: ScrollText },
  { id: 'notice' as const, label: 'Dashboard news', href: '/admin/notice', icon: Megaphone },
];

export function AdminShell({ active, title, subtitle, children }: Props) {
  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto flex w-full max-w-[1800px] flex-col gap-5 px-3 py-3 sm:px-5 sm:py-5 lg:flex-row lg:items-start lg:gap-6 lg:px-6">
        <aside className="w-full shrink-0 lg:sticky lg:top-5 lg:w-60">
          <div className="relative overflow-hidden rounded-2xl border border-slate-800/80 bg-zinc-950 text-zinc-100 shadow-saas-lg">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-20%,rgba(99,102,241,0.22),transparent)]" />
            <div className="relative p-3 lg:p-4">
              <Link
                href="/dashboard"
                className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-white/15 hover:bg-white/10 lg:mb-4 lg:py-2.5 lg:text-sm"
              >
                <ArrowLeft className="h-4 w-4 shrink-0 opacity-70" />
                Back to app
              </Link>
              <div className="hidden px-1 pb-2 lg:block">
                <p className="text-2xs font-semibold uppercase tracking-widest text-zinc-500">Operations</p>
                <p className="mt-0.5 text-lg font-semibold tracking-tight text-white">Admin</p>
              </div>
              <nav
                className="mt-3 flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] lg:mt-2 lg:block lg:space-y-1 lg:overflow-visible lg:pb-0"
                aria-label="Admin navigation"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = active === item.id;
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      className={cn(
                        'flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition lg:w-full lg:gap-3 lg:py-2.5 lg:text-sm',
                        isActive
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-400 hover:bg-white/5 hover:text-white',
                      )}
                    >
                      <Icon
                        className={cn('h-4 w-4 shrink-0', isActive ? 'text-indigo-600' : 'opacity-70')}
                      />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="mb-5 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm shadow-slate-900/[0.03] sm:px-6 sm:py-5">
            <p className="mb-1 text-2xs font-semibold uppercase tracking-[0.18em] text-indigo-600">Admin console</p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">{title}</h1>
            {subtitle ? (
              <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-600">{subtitle}</p>
            ) : null}
          </header>
          <div className="space-y-5">{children}</div>
        </section>
      </div>
    </main>
  );
}
