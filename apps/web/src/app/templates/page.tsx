import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import { TemplatesClient } from './TemplatesClient';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export default async function TemplatesPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const accessToken = (session as { accessToken?: string }).accessToken;
  const res = await fetch(`${API_URL}/api/templates`, {
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    cache: 'no-store',
  });
  const data = res.ok ? await res.json() : { templates: [] };
  const templates = data.templates ?? [];
  const userName = session.user.name ?? session.user.email ?? null;
  const isAdmin = isAdminEmail(session.user.email ?? '');

  return (
    <TemplatesClient
      templates={templates}
      userName={userName}
      isAdmin={isAdmin}
    />
  );
}
