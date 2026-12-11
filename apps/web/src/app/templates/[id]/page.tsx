import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import { TemplateEditorLayout } from './TemplateEditorLayout';
import FlowcvEditor from './flowcv-editor';

export default async function TemplatePage({
  params,
}: {
  params: { id: string };
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const userName = session.user.name ?? session.user.email ?? null;
  const isAdmin = isAdminEmail(session.user.email ?? '');

  return (
    <TemplateEditorLayout userName={userName} isAdmin={isAdmin}>
      <FlowcvEditor templateId={params.id} />
    </TemplateEditorLayout>
  );
}

