'use client';

type Props = {
  children: React.ReactNode;
  /** Max width of content. Default 1600px. Use max-w-6xl (1152px) or max-w-2xl (672px) for narrower pages. */
  maxWidth?: 'full' | '6xl' | '2xl';
};

const maxWidthClass = {
  full: 'max-w-[1600px]',
  '6xl': 'max-w-6xl',
  '2xl': 'max-w-2xl',
};

/**
 * Consistent wrapper for all subpages: same background, padding, and gap.
 * Use with NavPageHeader as first child for the same styled header across subpages.
 */
export function SubpageLayout({ children, maxWidth = 'full' }: Props) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100/70 via-slate-50 to-slate-50">
      <div
        className={`mx-auto flex w-full flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 ${maxWidthClass[maxWidth]}`}
      >
        {children}
      </div>
    </div>
  );
}
