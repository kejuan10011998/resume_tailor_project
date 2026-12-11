'use client';

import { useEffect, useMemo, useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import { ResumePdfDocument } from '@/components/renderer/ResumePdfPreview';
import type { ResumeDocument, TemplateSchema } from '@/components/editor/types';
import { SectionCard } from '@/components/ui/SectionCard';
import { btnSecondary, inputBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';

type ResumeRow = {
  id: string;
  name: string | null;
  createdAt: string;
  jobLink: string | null;
  user: { id: string; email: string; name: string | null };
  template: { id: string; name: string };
};

type Props = {
  apiUrl: string;
  accessToken: string;
};

export function AdminResumesClient({ apiUrl, accessToken }: Props) {
  const [rows, setRows] = useState<ResumeRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [q, setQ] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const query = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (q.trim()) p.set('q', q.trim());
    if (fromDate) p.set('from', new Date(`${fromDate}T00:00:00.000Z`).toISOString());
    if (toDate) p.set('to', new Date(`${toDate}T23:59:59.999Z`).toISOString());
    return p.toString();
  }, [page, q, fromDate, toDate]);

  async function downloadResume(resumeId: string, format: 'pdf' | 'docx') {
    try {
      setError('');
      const name = (rows.find((r) => r.id === resumeId)?.name ?? resumeId).replace(/[^\w.-]/g, '_');
      const baseName = `resume-${name}`;
      if (format === 'pdf') {
        const res = await fetch(`${apiUrl}/api/admin/resumes/${resumeId}/pdf-source`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) throw new Error('Failed to load resume for PDF');
        const data = (await res.json()) as { schema: TemplateSchema; document: ResumeDocument | null };
        const doc: ResumeDocument =
          data.document ??
          ({
            header: { fullName: '', headline: '', email: '' },
            experience: [],
            education: [],
          } as ResumeDocument);
        const blob = await pdf(
          <ResumePdfDocument schema={data.schema} document={doc} />,
        ).toBlob();
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = href;
        a.download = `${baseName}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(href);
        return;
      }
      const res = await fetch(`${apiUrl}/api/admin/resumes/${resumeId}/docx`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error('Download DOCX failed');
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `${baseName}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : `Download ${format.toUpperCase()} failed`);
    }
  }

  useEffect(() => {
    async function run() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${apiUrl}/api/admin/resumes?${query}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('Failed to load resumes');
        const data = (await res.json()) as { resumes: ResumeRow[]; totalPages: number };
        setRows(data.resumes ?? []);
        setTotalPages(data.totalPages ?? 1);
      } catch (e: any) {
        setError(e?.message || 'Failed to load resumes');
      } finally {
        setLoading(false);
      }
    }
    void run();
  }, [apiUrl, accessToken, query]);

  return (
    <div className="space-y-5">
      <SectionCard
        title="Find resumes"
        description="Search by user, resume, template, or job link and narrow results by creation date."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(280px,1fr)_auto_auto]">
          <input
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search by user email/name, resume name, template, job link"
            className={cn(inputBase, 'w-full sm:col-span-2 lg:col-span-1')}
          />
          <label className="text-xs font-semibold text-slate-600">
            <span className="mb-1 block">From</span>
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={cn(inputBase, 'w-full')} />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            <span className="mb-1 block">To</span>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={cn(inputBase, 'w-full')} />
          </label>
        </div>
      </SectionCard>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {loading ? <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">Loading resumes…</div> : null}

      <SectionCard title="Resume library" description="Download any user resume as PDF or DOCX." dense>
        <div className="saas-table-wrap border-0">
          <table className="saas-table min-w-[900px]">
            <thead>
              <tr>
                <th className="py-2">Resume</th>
                <th className="py-2">User</th>
                <th className="py-2">Template</th>
                <th className="py-2">Job Link</th>
                <th className="py-2">Created</th>
                <th className="py-2">Download</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium text-slate-900">{r.name ?? 'Untitled resume'}</td>
                  <td className="max-w-[260px] truncate" title={r.user.email}>{r.user.name ? `${r.user.name} (${r.user.email})` : r.user.email}</td>
                  <td>{r.template.name}</td>
                  <td className="max-w-[280px] truncate" title={r.jobLink ?? undefined}>{r.jobLink ?? '—'}</td>
                  <td className="whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td>
                  <td>
                    <span className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        className={cn(btnSecondary, 'px-2.5 py-1.5 text-xs')}
                        onClick={() => void downloadResume(r.id, 'pdf')}
                        title="Download as PDF"
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        className={cn(btnSecondary, 'px-2.5 py-1.5 text-xs')}
                        onClick={() => void downloadResume(r.id, 'docx')}
                        title="Download as DOCX"
                      >
                        DOCX
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs sm:justify-end sm:px-5">
          <button
            className={cn(btnSecondary, 'px-3 py-1.5 text-xs')}
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span>
            Page {page} / {Math.max(1, totalPages)}
          </span>
          <button
            className={cn(btnSecondary, 'px-3 py-1.5 text-xs')}
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      </SectionCard>
    </div>
  );
}

