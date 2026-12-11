import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import PlansClient from './PlansClient';

export default async function PlansPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken ?? null;
  const isAdmin = Boolean((session as { isAdmin?: boolean }).isAdmin);

  return (
    <PlansClient
      apiUrl={apiUrl}
      accessToken={accessToken}
      userName={session.user.name ?? session.user.email ?? 'User'}
      isAdmin={isAdmin}
    />
  );
}
