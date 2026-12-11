import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from '../AdminShell';
import { AdminChartsClient } from '../AdminChartsClient';

export default async function AdminChartsPage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="charts"
      title="Income & Cost Charts"
      subtitle="Total income (top-ups), outcome (API cost), spent (plan), and profit per day or month."
    >
      <AdminChartsClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}
