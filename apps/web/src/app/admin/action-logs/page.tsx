import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from '../AdminShell';
import { AdminActionLogsClient } from '../AdminActionLogsClient';

export default async function AdminActionLogsPage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="actions"
      title="Action Logs"
      subtitle="Full-page audit trail of user actions."
    >
      <AdminActionLogsClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}

