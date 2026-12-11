import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Props = {
  label: string;
  value: ReactNode;
  hint?: string;
  /** Visual emphasis */
  tone?: 'default' | 'success' | 'warning' | 'neutral' | 'danger';
  className?: string;
  valueClassName?: string;
  children?: ReactNode;
};

const toneValue: Record<NonNullable<Props['tone']>, string> = {
  default: 'text-slate-900',
  success: 'text-emerald-700',
  warning: 'text-amber-700',
  neutral: 'text-slate-800',
  danger: 'text-red-600',
};

export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
  className,
  valueClassName,
  children,
}: Props) {
  return (
    <div
      className={cn(
        'group relative min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-900/[0.03] transition hover:border-slate-300/90 hover:shadow-md hover:shadow-slate-900/[0.06]',
        className,
      )}
    >
      <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br from-indigo-500/[0.06] to-violet-500/[0.04] blur-2xl" />
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div
        className={cn(
          'mt-1.5 min-w-0 break-words text-xl font-bold leading-tight tabular-nums tracking-tight sm:text-2xl',
          toneValue[tone],
          valueClassName,
        )}
      >
        {value}
      </div>
      {hint ? <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
      {children}
    </div>
  );
}
