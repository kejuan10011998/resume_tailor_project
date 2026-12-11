import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';

export async function getAdminPageContext() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');
  const email = (session.user as { email?: string | null }).email ?? null;
  if (!isAdminEmail(email)) redirect('/dashboard');
  const accessToken = (session as { accessToken?: string }).accessToken;
  if (!accessToken) redirect('/login');
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  return { accessToken, apiUrl, email };
}

