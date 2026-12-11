import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { GenerateJobLinksWorkspace } from './workspace';

export default async function GeneratePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken ?? null;
  const isAdmin = Boolean((session as { isAdmin?: boolean }).isAdmin);

  let importantClient = false;
  try {
    const meRes = await fetch(`${API_URL}/api/me`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      cache: 'no-store',
    });
    if (meRes.ok) {
      const me = (await meRes.json()) as { importantClient?: boolean };
      importantClient = Boolean(me.importantClient);
    }
  } catch {
    importantClient = false;
  }

  return (
    <GenerateJobLinksWorkspace
      apiUrl={API_URL}
      accessToken={accessToken}
      userName={session.user.name ?? session.user.email ?? 'Guest'}
      isAdmin={isAdmin}
      importantClient={importantClient}
    />
  );
}

