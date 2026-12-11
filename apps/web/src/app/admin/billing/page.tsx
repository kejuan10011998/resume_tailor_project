import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from '../AdminShell';
import { AdminBillingClient } from '../AdminBillingClient';

export default async function AdminBillingPage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="billing"
      title="Admin Billing"
      subtitle="Configure USDT (BEP-20) pricing and audit payment transactions."
    >
      <AdminBillingClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}
