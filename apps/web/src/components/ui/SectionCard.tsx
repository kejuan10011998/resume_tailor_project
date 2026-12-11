import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Props = {
  title?: ReactNode;
  description?: string;
  /** Right side of header row */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Less padding for dense tables */
  dense?: boolean;
};

export function SectionCard({ title, description, action, children, className, dense }: Props) {
  return (
    <section
      className={cn(
        'rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.04]',
        dense ? 'p-0 overflow-hidden' : 'p-5 sm:p-6',
        className,
      )}
    >
      {title || description || action ? (
        <div
          className={cn(
            'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
            dense ? 'border-b border-slate-100 px-5 py-4' : 'mb-5',
          )}
        >
          <div>
            {title ? (
              <h2 className="text-base font-semibold tracking-tight text-slate-900">{title}</h2>
            ) : null}
            {description ? (
              <p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p>
            ) : null}
          </div>
          {action ? <div className="w-full shrink-0 sm:w-auto">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}
