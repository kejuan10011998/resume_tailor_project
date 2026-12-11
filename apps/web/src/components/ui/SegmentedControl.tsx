import { cn } from '@/lib/cn';

type Option<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  /** Pass `null` when no segment matches (e.g. custom date range). */
  value: T | null;
  onChange: (next: T) => void;
  options: Option<T>[];
  size?: 'sm' | 'md';
  className?: string;
};

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
}: Props<T>) {
  const pad = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm';
  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/90 bg-slate-50/90 p-1 shadow-inner',
        className,
      )}
      role="tablist"
    >
      {options.map((opt) => {
        const active = value !== null && value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'rounded-lg font-semibold transition-all',
              pad,
              active
                ? 'bg-white text-slate-900 shadow-sm shadow-slate-900/10 ring-1 ring-slate-200/80'
                : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
