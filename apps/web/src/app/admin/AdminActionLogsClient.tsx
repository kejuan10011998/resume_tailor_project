'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { SectionCard } from '@/components/ui/SectionCard';
import { btnSecondary, inputBase, selectBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';

type ActionRow = {
  id: string;
  action: string;
  count: number;
  metadata?: unknown;
  createdAt: string;
  user: { id: string; email: string; name: string | null };
};

type Props = {
  apiUrl: string;
  accessToken: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

const ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All actions' },
  { value: 'JD_PARSED', label: 'Parsed JD links' },
  { value: 'RESUME_GENERATED', label: 'Generated resume' },
  { value: 'TAILOR_BATCH_RUN', label: 'Ran batch tailoring' },
  { value: 'TAILOR_SINGLE_RUN', label: 'Ran single tailoring' },
  { value: 'RESUME_CREATED', label: 'Created resume' },
  { value: 'RESUME_DUPLICATED', label: 'Duplicated resume' },
  { value: 'RESUME_UPDATED', label: 'Updated resume' },
  { value: 'RESUME_DELETED', label: 'Deleted resume' },
  { value: 'SUBSCRIPTION_RENEWED', label: 'Subscription renewed' },
  { value: 'SUBSCRIPTION_RENEWAL_FAILED', label: 'Subscription renewal failed' },
];

function actionLabel(action: string): string {
  const opt = ACTION_OPTIONS.find((o) => o.value === action);
  return opt?.label ?? action;
}

function howSummary(metadata: unknown): string {
  const m = asRecord(metadata);
  if (!m) return '—';
  const chunks: string[] = [];
  if (typeof m.amountUsd === 'number') chunks.push(`Amount: $${m.amountUsd}`);
  if (typeof m.paymentMethod === 'string') chunks.push(`Payment: ${m.paymentMethod}`);
  if (typeof m.planName === 'string') chunks.push(`Plan: ${m.planName}`);
  if (typeof m.planId === 'string') chunks.push(`Plan ID: ${m.planId}`);
  if (typeof m.resumeId === 'string') chunks.push(`Resume: ${m.resumeId}`);
  if (typeof m.jobId === 'string') chunks.push(`Job: ${m.jobId}`);
  if (typeof m.url === 'string') chunks.push(`URL: ${m.url}`);
  if (typeof m.atsScore === 'number') chunks.push(`ATS: ${m.atsScore}`);
  if (typeof m.source === 'string') chunks.push(`Source: ${m.source}`);
  if (!chunks.length) return JSON.stringify(m);
  return chunks.join(' | ');
}

export function AdminActionLogsClient({ apiUrl, accessToken }: Props) {
  const [rows, setRows] = useState<ActionRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [action, setAction] = useState('');
  const [userId, setUserId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const query = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: '50' });
    if (action.trim()) p.set('action', action.trim());
    if (userId.trim()) p.set('userId', userId.trim());
    if (fromDate) p.set('from', new Date(`${fromDate}T00:00:00.000Z`).toISOString());
    if (toDate) p.set('to', new Date(`${toDate}T23:59:59.999Z`).toISOString());
    return p.toString();
  }, [page, action, userId, fromDate, toDate]);

  useEffect(() => {
    async function run() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${apiUrl}/api/admin/action-logs?${query}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('Failed to load action logs');
        const data = (await res.json()) as { actions: ActionRow[]; totalPages: number };
        setRows(data.actions ?? []);
        setTotalPages(data.totalPages ?? 1);
      } catch (e: any) {
        setError(e?.message || 'Failed to load action logs');
      } finally {
        setLoading(false);
      }
    }
    void run();
  }, [apiUrl, accessToken, query]);

  async function exportCsv() {
    const res = await fetch(`${apiUrl}/api/admin/export/actions.csv?${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw new Error('CSV export failed');
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = 'admin-actions.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(href);
  }

  return (
    <div className="space-y-5">
      <SectionCard title="Filter activity" description="Inspect user actions by type, account, or date range.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_auto_auto_auto] xl:items-end">
          <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} className={cn(selectBase, 'w-full')}>
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value || '_all'} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <input value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }} placeholder="User ID (optional)" className={cn(inputBase, 'w-full')} />
          <label className="text-xs font-semibold text-slate-600">
            <span className="mb-1 block">From</span>
            <input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className={cn(inputBase, 'w-full')} />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            <span className="mb-1 block">To</span>
            <input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className={cn(inputBase, 'w-full')} />
          </label>
          <button
            className={cn(btnSecondary, 'w-full xl:w-auto')}
            onClick={() => void exportCsv().catch((e: any) => setError(e?.message || 'CSV export failed'))}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </SectionCard>

      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {loading ? <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">Loading action logs…</div> : null}

      <SectionCard title="Activity log" description="Who did what, when, and with which resource." dense>
        <div className="saas-table-wrap border-0">
          <table className="saas-table min-w-[900px]">
            <thead>
              <tr>
                <th className="py-2">Who</th>
                <th className="py-2">What</th>
                <th className="py-2">When</th>
                <th className="py-2">How</th>
                <th className="py-2">Count</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="max-w-[260px] truncate font-medium text-slate-900" title={r.user.email}>{r.user.name ? `${r.user.name} (${r.user.email})` : r.user.email}</td>
                  <td>{actionLabel(r.action)}</td>
                  <td className="whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td>
                  <td className="max-w-[420px] truncate" title={howSummary(r.metadata)}>
                    {howSummary(r.metadata)}
                  </td>
                  <td className="tabular-nums">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs sm:justify-end sm:px-5">
          <button className={cn(btnSecondary, 'px-3 py-1.5 text-xs')} disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
          <span>Page {page} / {Math.max(1, totalPages)}</span>
          <button className={cn(btnSecondary, 'px-3 py-1.5 text-xs')} disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</button>
        </div>
      </SectionCard>
    </div>
  );
}

