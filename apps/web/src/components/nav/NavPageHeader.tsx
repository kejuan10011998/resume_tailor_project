'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { BrandAppIcon } from '@/components/brand/BrandAppIcon';

type Props = {
  title: string;
  subtitle?: string;
  userName?: string | null;
  isAdmin?: boolean;
  /** Optional action on the right (e.g. "New Resume" button). Shown before "Signed in as". */
  rightAction?: React.ReactNode;
  /** Override breadcrumb back link. Default: /dashboard, "Dashboard". */
  backHref?: string;
  backLabel?: string;
  /** When set, back is rendered as a button calling this (e.g. for unsaved-changes modal). */
  onBackClick?: () => void;
  /**
   * When active, header navigation links prompt before leaving (e.g. JD parse in progress).
   * Does not apply when `onBackClick` is used for the back control.
   */
  navigationGuard?: { active: boolean; message: string };
};

/**
 * Shared header for all subpages: breadcrumb, logo, title, optional action and "Signed in as".
 * Use SubpageLayout + NavPageHeader for consistent layout across subpages.
 */
export function NavPageHeader({
  title,
  subtitle,
  userName,
  isAdmin = false,
  rightAction,
  backHref = '/dashboard',
  backLabel = 'Dashboard',
  onBackClick,
  navigationGuard,
}: Props) {
  const router = useRouter();
  const guard = navigationGuard?.active && navigationGuard.message.trim().length > 0;

  function guardedNavClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (!guard) return;
    e.preventDefault();
    if (typeof window !== 'undefined' && window.confirm(navigationGuard!.message)) {
      router.push(href);
    }
  }

  const backContent = (
    <>
      <ArrowLeft className="h-3.5 w-3.5" />
      {backLabel}
    </>
  );
  return (
    <div className="flex flex-col gap-4 border-b border-slate-200/80 pb-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        {onBackClick ? (
          <button
            type="button"
            onClick={onBackClick}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            {backContent}
          </button>
        ) : (
          <Link
            href={backHref}
            onClick={(e) => guardedNavClick(e, backHref)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            {backContent}
          </Link>
        )}
        <div className="h-4 w-px bg-slate-200" />
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-slate-900/90 shadow-sm">
            <BrandAppIcon className="h-full w-full object-contain" width={36} height={36} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
            {subtitle ? (
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{subtitle}</p>
            ) : null}
          </div>
        </div>
      </div>
      <div className="hidden items-center gap-2 text-xs text-slate-500 sm:flex">
        {rightAction}
        {isAdmin ? (
          <Link
            href="/admin"
            onClick={(e) => guardedNavClick(e, '/admin')}
            className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
          >
            Admin
          </Link>
        ) : null}
        <Link
          href="/signout"
          onClick={(e) => guardedNavClick(e, '/signout')}
          className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
        >
          Sign out
        </Link>
        {userName != null && userName !== '' ? (
          <span className="truncate max-w-[200px] text-right">
            Signed in as {userName}
          </span>
        ) : null}
      </div>
    </div>
  );
}
