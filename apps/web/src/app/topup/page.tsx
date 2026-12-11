import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import TopupClient from './TopupClient';

export default async function TopupPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken ?? null;
  const isAdmin = isAdminEmail(session.user.email ?? '');

  return (
    <TopupClient
      apiUrl={apiUrl}
      accessToken={accessToken}
      userName={session.user.name ?? session.user.email ?? 'User'}
      isAdmin={isAdmin}
    />
  );
}
