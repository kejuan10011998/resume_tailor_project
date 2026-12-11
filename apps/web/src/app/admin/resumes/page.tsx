import { getAdminPageContext } from '@/lib/adminPageContext';
import { AdminShell } from '../AdminShell';
import { AdminResumesClient } from '../AdminResumesClient';

export default async function AdminResumesPage() {
  const { accessToken, apiUrl } = await getAdminPageContext();
  return (
    <AdminShell
      active="resumes"
      title="User Resumes"
      subtitle="Full-page view of all resumes across users."
    >
      <AdminResumesClient apiUrl={apiUrl} accessToken={accessToken} />
    </AdminShell>
  );
}

