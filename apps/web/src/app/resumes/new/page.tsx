import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { ResumeEditorView } from '../ResumeEditorView';

export default async function NewResumePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  return <ResumeEditorView resumeId={null} />;
}
