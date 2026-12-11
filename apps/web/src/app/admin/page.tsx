import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from './AdminShell';
import { AdminDashboardClient } from './AdminDashboardClient';

export default async function AdminPage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="dashboard"
      title="Admin Dashboard"
      subtitle="Manage users and monitor platform-wide usage and spend."
    >
      <AdminDashboardClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}

