import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Props = {
  icon?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
  className?: string;
  minHeightClass?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  children,
  className,
  minHeightClass = 'min-h-[240px]',
}: Props) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200/90 bg-gradient-to-b from-slate-50/90 to-white px-6 py-12 text-center',
        minHeightClass,
        className,
      )}
    >
      {icon ? (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white shadow-lg shadow-slate-900/20">
          {icon}
        </div>
      ) : null}
      <h3 className="text-base font-semibold tracking-tight text-slate-900">{title}</h3>
      {description ? (
        <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500">{description}</p>
      ) : null}
      {children ? <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{children}</div> : null}
    </div>
  );
}
