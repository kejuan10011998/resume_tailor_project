'use client';

type Props = { children: React.ReactNode };

/** Wrapper to avoid SWC/parser issue with large workspace.tsx when root is a div. */
export function GenerateWorkspaceRoot({ children }: Props) {
  return (
    <div className="relative min-h-screen bg-slate-50">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-6 py-6">
        {children}
      </div>
    </div>
  );
}
