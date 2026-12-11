'use client';

import Link from 'next/link';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import { CreateTemplateDialog } from '@/components/templates/CreateTemplateDialog';

type Props = {
  templates: Array<{ id: string; name: string }>;
  userName: string | null;
  isAdmin?: boolean;
};

export function TemplatesClient({ templates, userName, isAdmin = false }: Props) {
  return (
    <SubpageLayout maxWidth="6xl">
      <NavPageHeader
        title="Templates"
        subtitle="Create and manage your resume templates."
        userName={userName}
        isAdmin={isAdmin}
        rightAction={
          <div className="flex items-center gap-2">
            <CreateTemplateDialog variant="primary" />
          </div>
        }
      />
      {templates.length === 0 ? (
        <p className="text-slate-600">
          No templates yet. Create one to start generating ATS-optimized resumes.
        </p>
      ) : (
        <ul className="space-y-2">
          {templates.map((t) => (
            <li key={t.id}>
              <Link
                href={`/templates/${t.id}`}
                className="text-indigo-600 hover:underline"
              >
                {t.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SubpageLayout>
  );
}
