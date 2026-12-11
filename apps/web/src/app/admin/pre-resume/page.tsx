import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from '../AdminShell';
import { AdminPreResumeClient } from '../AdminPreResumeClient';

export default async function AdminPreResumePage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="pre-resume"
      title="Pre-resume"
      subtitle="Paste a candidate brief and optional links. We research publicly available sources, then open an editable resume in your account."
    >
      <AdminPreResumeClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}
