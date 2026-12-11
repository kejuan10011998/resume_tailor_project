import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import BillingClient from './BillingClient';

export default async function BillingPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken ?? null;

  let referralCode: string | null = null;
  try {
    const meRes = await fetch(`${apiUrl}/api/me`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      cache: 'no-store',
    });
    if (meRes.ok) {
      const me = (await meRes.json()) as { referralCode?: string };
      referralCode = me.referralCode?.trim() || null;
    }
  } catch {
    referralCode = null;
  }

  return (
    <BillingClient
      apiUrl={apiUrl}
      accessToken={accessToken}
      userName={session.user.name ?? session.user.email ?? 'User'}
      isAdmin={isAdminEmail(session.user.email ?? '')}
      referralCode={referralCode}
    />
  );
}
