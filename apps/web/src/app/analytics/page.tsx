import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import AnalyticsClient from './AnalyticsClient';

export default async function AnalyticsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken ?? null;

  return (
    <AnalyticsClient
      apiUrl={apiUrl}
      accessToken={accessToken}
      userName={session.user.name ?? session.user.email ?? 'User'}
    />
  );
}
