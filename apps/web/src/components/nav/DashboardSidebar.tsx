import Link from 'next/link';
import {
  BarChart3,
  BookOpen,
  CreditCard,
  FileText,
  Gift,
  LayoutDashboard,
  Mail,
  Settings,
  Wand2,
  ChevronRight,
} from 'lucide-react';
import { BrandAppIcon } from '@/components/brand/BrandAppIcon';
import { BRAND_COMPANY, BRAND_CONTACT_EMAIL, BRAND_TAGLINE } from '@/lib/branding';

export type DashboardSidebarProps = {
  /** e.g. `/dashboard`, `/guide` — used to highlight the active nav item */
  currentPath: string;
  showUpgradeToPro: boolean;
  isAdmin: boolean;
};

function navItemActive(href: string, pathname: string): boolean {
  if (pathname === href) return true;
  if (href === '/dashboard') return false;
  return pathname.startsWith(`${href}/`);
}

export function DashboardSidebar({ currentPath, showUpgradeToPro, isAdmin }: DashboardSidebarProps) {
  const nav = [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'My Resumes', href: '/resumes', icon: FileText },
    { label: 'Generate', href: '/generate', icon: Wand2 },
    { label: 'Guide', href: '/guide', icon: BookOpen },
    { label: 'Analytics', href: '/analytics', icon: BarChart3 },
    { label: 'Billing', href: '/billing', icon: CreditCard },
    { label: 'Invite friends', href: '/settings#referrals', icon: Gift },
    { label: 'Settings', href: '/settings', icon: Settings },
    ...(isAdmin ? ([{ label: 'Admin Panel', href: '/admin', icon: Settings }] as const) : []),
  ];

  return (
    <aside className="col-span-12 lg:col-span-3">
      <div className="sticky top-6 overflow-hidden rounded-2xl border border-slate-800/80 bg-zinc-950 p-4 text-white shadow-saas-lg">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-20%,rgba(99,102,241,0.25),transparent)] opacity-90" />
        <div className="flex items-center gap-3 px-2 py-2">
          <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-slate-900/40 shadow-[0_0_0_1px_rgba(255,255,255,0.15)]">
            <BrandAppIcon className="h-full w-full object-contain" width={40} height={40} />
          </div>
          <div className="leading-tight">
            <div className="font-semibold">{BRAND_COMPANY}</div>
            <div className="text-xs text-white/70">{BRAND_TAGLINE}</div>
          </div>
        </div>

        <nav className="mt-4 space-y-1" aria-label="Main">
          {nav.map((item) => {
            const Icon = item.icon;
            const active = navItemActive(item.href, currentPath);
            return (
              <Link
                key={item.label}
                href={item.href}
                className={[
                  'relative flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                  active
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-400 hover:bg-white/5 hover:text-white',
                ].join(' ')}
              >
                <span className="flex items-center gap-3">
                  <Icon className={active ? 'h-4 w-4 text-indigo-600' : 'h-4 w-4 opacity-70'} />
                  {item.label}
                </span>
                <ChevronRight className={active ? 'h-4 w-4 text-zinc-400' : 'h-4 w-4 text-white/35'} />
              </Link>
            );
          })}
        </nav>

        {showUpgradeToPro ? (
          <div className="relative mt-6 rounded-2xl bg-white/5 p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.10)]">
            <div className="text-sm font-semibold">Upgrade to Pro</div>
            <div className="mt-1 text-xs text-white/70">Unlock unlimited resumes + AI analytics</div>
            <Link
              href="/plans"
              className="mt-3 inline-flex w-full items-center justify-center rounded-xl bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/15"
            >
              Upgrade
            </Link>
          </div>
        ) : null}

        <div
          className={`relative rounded-2xl bg-white/5 p-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.10)] ${showUpgradeToPro ? 'mt-4' : 'mt-6'}`}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Mail className="h-4 w-4 text-white/80" />
            Contact
          </div>
          <p className="mt-1 text-xs text-white/70">Questions or support? Reach out anytime.</p>
          <a
            href={`mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? BRAND_CONTACT_EMAIL}`}
            className="mt-2 block truncate text-sm text-white/90 underline decoration-white/40 underline-offset-2 hover:text-white hover:decoration-white/70"
          >
            {process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? BRAND_CONTACT_EMAIL}
          </a>
        </div>
      </div>
    </aside>
  );
}
