import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from '../AdminShell';
import { AdminNoticeClient } from '../AdminNoticeClient';

export default async function AdminNoticePage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="notice"
      title="Dashboard news"
      subtitle="Create announcements for signed-in users. They appear on the dashboard in the right column."
    >
      <AdminNoticeClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}
