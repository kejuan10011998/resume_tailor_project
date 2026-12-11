import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import SettingsClient from './SettingsClient';

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken ?? null;

  return (
    <SettingsClient
      apiUrl={apiUrl}
      accessToken={accessToken}
      initialName={session.user.name ?? ''}
      initialEmail={session.user.email ?? ''}
      isAdmin={isAdminEmail(session.user.email ?? '')}
    />
  );
}
