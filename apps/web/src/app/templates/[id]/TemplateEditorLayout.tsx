'use client';

import { NavPageHeader } from '@/components/nav/NavPageHeader';

type Props = {
  userName: string | null;
  isAdmin?: boolean;
  children: React.ReactNode;
};

export function TemplateEditorLayout({ userName, isAdmin = false, children }: Props) {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-[1600px] px-6 py-6">
        <NavPageHeader
          title="Template editor"
          userName={userName}
          isAdmin={isAdmin}
          backHref="/templates"
          backLabel="Templates"
        />
      </div>
      {children}
    </div>
  );
}
