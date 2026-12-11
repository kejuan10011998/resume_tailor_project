'use client';

import { useEffect, useMemo, useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import { ResumePdfDocument } from '@/components/renderer/ResumePdfPreview';
import type { ResumeDocument, TemplateSchema } from '@/components/editor/types';

type AdminDashboard = {
  totals: {
    users: number;
    resumes: number;
    parsedJds: number;
    generatedResumes: number;
    spentCostUsd: number;
  };
  today: {
    parsedJds: number;
    generatedResumes: number;
    spentCostUsd: number;
  };
  jdsByStatus?: { parsed: number; closed: number; error: number };
};

type AdminUser = {
  id: string;
  email: string;
  name: string | null;
  subscriptionPlan: 'FREE' | 'BASIC' | 'PRO' | 'ENTERPRISE';
  bannedAt: string | null;
  stats: {
    resumes: number;
    parsedJds: number;
    generatedResumes: number;
    spentCostUsd: number;
    totalTopupUsd?: number;
    currentBalanceUsd?: number;
    spentByPlanUsd?: number;
  };
};

type AdminAction = {
  id: string;
  action: string;
  count: number;
  metadata?: unknown;
  createdAt: string;
};

type AdminResume = {
  id: string;
  name: string | null;
  templateName: string;
  createdAt: string;
  jobLink: string | null;
};

type Props = {
  apiUrl: string;
  accessToken: string;
};

function usd(value: number): string {
  return `$${value.toFixed(6)}`;
}

function toDateInputValue(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function AdminPanelClient({ apiUrl, accessToken }: Props) {
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [actions, setActions] = useState<AdminAction[]>([]);
  const [resumes, setResumes] = useState<AdminResume[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingUserId, setSavingUserId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [preset, setPreset] = useState<'today' | '7d' | '30d' | 'custom' | 'all'>('all');
  const [chargeAmount, setChargeAmount] = useState('');
  const [chargingUserId, setChargingUserId] = useState('');
  const [settingPasswordUserId, setSettingPasswordUserId] = useState('');
  const [setBalanceAmount, setSetBalanceAmount] = useState('');
  const [settingBalanceUserId, setSettingBalanceUserId] = useState('');
  const [deleteHistoryFrom, setDeleteHistoryFrom] = useState('');
  const [deleteHistoryTo, setDeleteHistoryTo] = useState('');
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId],
  );

  const dateQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', new Date(`${fromDate}T00:00:00.000Z`).toISOString());
    if (toDate) params.set('to', new Date(`${toDate}T23:59:59.999Z`).toISOString());
    return params.toString();
  }, [fromDate, toDate]);

  useEffect(() => {
    async function run() {
      setLoading(true);
      setError('');
      try {
        const headers = { Authorization: `Bearer ${accessToken}` };
        const [dashboardRes, usersRes] = await Promise.all([
          fetch(`${apiUrl}/api/admin/dashboard${dateQuery ? `?${dateQuery}` : ''}`, {
            headers,
            cache: 'no-store',
          }),
          fetch(
            `${apiUrl}/api/admin/users?page=1&pageSize=100${dateQuery ? `&${dateQuery}` : ''}`,
            { headers, cache: 'no-store' },
          ),
        ]);
        if (!dashboardRes.ok) {
          const errBody = (await dashboardRes.json().catch(() => ({}))) as { details?: string };
          throw new Error(errBody.details || `Failed to load admin dashboard (${dashboardRes.status})`);
        }
        if (!usersRes.ok) throw new Error('Failed to load users');
        const dashboardData = (await dashboardRes.json()) as AdminDashboard;
        const usersData = (await usersRes.json()) as { users: AdminUser[] };
        const loadedUsers = usersData.users ?? [];
        setDashboard(dashboardData);
        setUsers(loadedUsers);
        if (loadedUsers.length) {
          setSelectedUserId((prev) => prev || loadedUsers[0].id);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Failed to load admin panel');
      } finally {
        setLoading(false);
      }
    }
    void run();
  }, [accessToken, apiUrl, dateQuery]);

  useEffect(() => {
    if (!selectedUserId) return;
    async function run() {
      try {
        const headers = { Authorization: `Bearer ${accessToken}` };
        const [actionsRes, resumesRes] = await Promise.all([
          fetch(
            `${apiUrl}/api/admin/users/${selectedUserId}/actions?limit=100${dateQuery ? `&${dateQuery}` : ''}`,
            {
              headers,
              cache: 'no-store',
            },
          ),
          fetch(`${apiUrl}/api/admin/users/${selectedUserId}/resumes${dateQuery ? `?${dateQuery}` : ''}`, {
            headers,
            cache: 'no-store',
          }),
        ]);
        if (!actionsRes.ok) throw new Error('Failed to load action logs');
        if (!resumesRes.ok) throw new Error('Failed to load resumes');
        const actionsData = (await actionsRes.json()) as { actions: AdminAction[] };
        const resumesData = (await resumesRes.json()) as { resumes: AdminResume[] };
        setActions(actionsData.actions ?? []);
        setResumes(resumesData.resumes ?? []);
      } catch (e: any) {
        setError(e?.message || 'Failed to load user detail');
      }
    }
    void run();
  }, [accessToken, apiUrl, selectedUserId, dateQuery]);

  async function downloadCsv(url: string, filename: string) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch (e: any) {
      setError(e?.message || 'CSV export failed');
    }
  }

  async function downloadResumeFile(resumeId: string, format: 'pdf' | 'docx', name?: string | null) {
    try {
      const baseName = `resume-${(name || resumeId).replace(/[^\w.-]/g, '_')}`;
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
      if (!res.ok) throw new Error('Failed to download DOCX');
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `${baseName}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch (e: any) {
      setError(e?.message || `Download ${format.toUpperCase()} failed`);
    }
  }

  async function updatePlan(userId: string, subscriptionPlan: AdminUser['subscriptionPlan']) {
    try {
      setSavingUserId(userId);
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ subscriptionPlan }),
      });
      if (!res.ok) throw new Error('Failed to update plan');
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, subscriptionPlan } : u)),
      );
    } catch (e: any) {
      setError(e?.message || 'Failed to update user');
    } finally {
      setSavingUserId('');
    }
  }

  async function deleteUser(userId: string) {
    try {
      setSavingUserId(userId);
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error('Failed to delete user');
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (selectedUserId === userId) {
        setSelectedUserId('');
        setActions([]);
        setResumes([]);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to delete user');
    } finally {
      setSavingUserId('');
    }
  }

  async function setBanned(userId: string, banned: boolean) {
    try {
      setSavingUserId(userId);
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ banned }),
      });
      if (!res.ok) throw new Error(banned ? 'Failed to ban user' : 'Failed to unban user');
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId ? { ...u, bannedAt: banned ? new Date().toISOString() : null } : u,
        ),
      );
    } catch (e: any) {
      setError(e?.message || (banned ? 'Failed to ban user' : 'Failed to unban user'));
    } finally {
      setSavingUserId('');
    }
  }

  async function chargeUser(userId: string) {
    const amount = Number(chargeAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a positive amount (USD)');
      return;
    }
    try {
      setChargingUserId(userId);
      setError('');
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}/charge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ amountUsd: amount }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; balanceUsd?: number };
      if (!res.ok) throw new Error(data.error || 'Failed to charge user');
      setChargeAmount('');
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? { ...u, stats: { ...u.stats, currentBalanceUsd: data.balanceUsd ?? u.stats.currentBalanceUsd ?? 0 } }
            : u,
        ),
      );
    } catch (e: any) {
      setError(e?.message || 'Failed to charge user');
    } finally {
      setChargingUserId('');
    }
  }

  async function setBalance(userId: string, amount: number) {
    try {
      setSettingBalanceUserId(userId);
      setError('');
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}/set-balance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ balanceUsd: amount }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; balanceUsd?: number };
      if (!res.ok) throw new Error(data.error || 'Failed to set balance');
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? { ...u, stats: { ...u.stats, currentBalanceUsd: data.balanceUsd ?? amount } }
            : u,
        ),
      );
      setSetBalanceAmount('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to set balance');
    } finally {
      setSettingBalanceUserId('');
    }
  }

  async function setDefaultPassword(userId: string) {
    try {
      setSettingPasswordUserId(userId);
      setError('');
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}/set-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to set password');
      // optional: show success toast/message
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to set default password');
    } finally {
      setSettingPasswordUserId('');
    }
  }

  function applyPreset(next: 'today' | '7d' | '30d' | 'all') {
    const now = new Date();
    if (next === 'all') {
      setFromDate('');
      setToDate('');
      setPreset('all');
      return;
    }
    const end = toDateInputValue(now);
    const startDate = new Date(now);
    if (next === 'today') {
      // keep today
    } else if (next === '7d') {
      startDate.setUTCDate(startDate.getUTCDate() - 6);
    } else {
      startDate.setUTCDate(startDate.getUTCDate() - 29);
    }
    setFromDate(toDateInputValue(startDate));
    setToDate(end);
    setPreset(next);
  }

  return (
    <main className="min-h-screen bg-slate-50 px-6 py-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Admin Panel</h1>
          <p className="text-sm text-slate-600">
            Track daily and total usage, AI spend, users, resumes, and action logs.
          </p>
        </div>

        <section className="rounded-xl border bg-white p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={`rounded border px-3 py-2 text-sm ${preset === 'today' ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'}`}
                onClick={() => applyPreset('today')}
              >
                Today
              </button>
              <button
                className={`rounded border px-3 py-2 text-sm ${preset === '7d' ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'}`}
                onClick={() => applyPreset('7d')}
              >
                Last 7 days
              </button>
              <button
                className={`rounded border px-3 py-2 text-sm ${preset === '30d' ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'}`}
                onClick={() => applyPreset('30d')}
              >
                Last 30 days
              </button>
              <button
                className={`rounded border px-3 py-2 text-sm ${preset === 'all' ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'}`}
                onClick={() => applyPreset('all')}
              >
                All time
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">From</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPreset('custom');
                }}
                className="rounded border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">To</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPreset('custom');
                }}
                className="rounded border px-3 py-2 text-sm"
              />
            </div>
            <button
              className="rounded border px-3 py-2 text-sm hover:bg-slate-50"
              onClick={() => applyPreset('all')}
            >
              Clear range
            </button>
            <button
              className="rounded border px-3 py-2 text-sm hover:bg-slate-50"
              onClick={() =>
                downloadCsv(
                  `${apiUrl}/api/admin/export/users.csv${dateQuery ? `?${dateQuery}` : ''}`,
                  'admin-users.csv',
                )
              }
            >
              Export Users CSV
            </button>
            <button
              className="rounded border px-3 py-2 text-sm hover:bg-slate-50"
              onClick={() =>
                downloadCsv(
                  `${apiUrl}/api/admin/export/actions.csv${dateQuery ? `?${dateQuery}` : ''}`,
                  'admin-actions.csv',
                )
              }
            >
              Export Actions CSV
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-3 rounded border border-red-100 bg-red-50/50 p-3">
            <div>
              <label className="mb-1 block text-xs text-slate-600">Delete history from (date)</label>
              <input
                type="date"
                value={deleteHistoryFrom}
                onChange={(e) => setDeleteHistoryFrom(e.target.value)}
                className="rounded border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-600">To (date)</label>
              <input
                type="date"
                value={deleteHistoryTo}
                onChange={(e) => setDeleteHistoryTo(e.target.value)}
                className="rounded border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              disabled={(!deleteHistoryFrom && !deleteHistoryTo) || deletingHistory}
              className="rounded border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              onClick={async () => {
                if (!deleteHistoryFrom && !deleteHistoryTo) return;
                setDeletingHistory(true);
                setError('');
                try {
                  const res = await fetch(`${apiUrl}/api/admin/history/delete-by-date`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${accessToken}`,
                    },
                    body: JSON.stringify({
                      from_date: deleteHistoryFrom || undefined,
                      to_date: deleteHistoryTo || undefined,
                    }),
                  });
                  const data = (await res.json().catch(() => ({}))) as { error?: string; deleted?: { tailorHistory: number; parsedJobCache: number } };
                  if (!res.ok) {
                    setError(data?.error || 'Failed to delete history');
                    return;
                  }
                  setDeleteHistoryFrom('');
                  setDeleteHistoryTo('');
                  if (data.deleted) {
                    setSuccessMessage(`Deleted: ${data.deleted.tailorHistory} generation records, ${data.deleted.parsedJobCache} parsed JD cache records.`);
                    setTimeout(() => setSuccessMessage(''), 5000);
                  }
                } catch (e: any) {
                  setError(e?.message || 'Delete history failed');
                } finally {
                  setDeletingHistory(false);
                }
              }}
            >
              {deletingHistory ? 'Deleting…' : 'Delete Generation & Parsed JD history in range'}
            </button>
          </div>
        </section>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {successMessage ? <p className="text-sm text-emerald-600">{successMessage}</p> : null}
        {loading ? <p className="text-sm text-slate-500">Loading admin data...</p> : null}

        {dashboard ? (
          <>
            <section className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-7">
              <div className="rounded-xl border bg-white p-4">
                <div className="text-xs text-slate-500">Users</div>
                <div className="text-xl font-semibold">{dashboard.totals.users}</div>
              </div>
              <div className="rounded-xl border bg-white p-4">
                <div className="text-xs text-slate-500">Resumes</div>
                <div className="text-xl font-semibold">{dashboard.totals.resumes}</div>
              </div>
              <div className="rounded-xl border bg-white p-4">
                <div className="text-xs text-slate-500">Parsed JDs (Total)</div>
                <div className="text-xl font-semibold">{dashboard.totals.parsedJds}</div>
              </div>
              <div className="rounded-xl border bg-white p-4">
                <div className="text-xs text-slate-500">Generated Resumes (Total)</div>
                <div className="text-xl font-semibold">{dashboard.totals.generatedResumes}</div>
              </div>
              <div className="rounded-xl border bg-white p-4">
                <div className="text-xs text-slate-500">Spend (Today)</div>
                <div className="text-xl font-semibold">{usd(dashboard.today.spentCostUsd)}</div>
              </div>
              <div className="rounded-xl border bg-white p-4">
                <div className="text-xs text-slate-500">Spend (Total)</div>
                <div className="text-xl font-semibold">{usd(dashboard.totals.spentCostUsd)}</div>
              </div>
            </section>
            {dashboard.jdsByStatus != null && (
              <section className="rounded-xl border bg-white p-4">
                <div className="mb-2 text-xs font-medium text-slate-500">JDs by status</div>
                <div className="flex flex-wrap gap-4 text-sm">
                  <span className="rounded bg-emerald-50 px-2.5 py-1 text-emerald-800">Parsed: {dashboard.jdsByStatus.parsed}</span>
                  <span className="rounded bg-amber-50 px-2.5 py-1 text-amber-800">Closed: {dashboard.jdsByStatus.closed}</span>
                  <span className="rounded bg-red-50 px-2.5 py-1 text-red-800">Error: {dashboard.jdsByStatus.error}</span>
                </div>
              </section>
            )}
          </>
        ) : null}

        <section className="rounded-xl border bg-white p-4">
          <div className="mb-3 text-sm font-semibold">Users</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2">Email</th>
                  <th className="py-2">Status</th>
                  <th className="py-2">Plan (edit)</th>
                  <th className="py-2">Top-up</th>
                  <th className="py-2">Balance</th>
                  <th className="py-2">Spent (plan)</th>
                  <th className="py-2">Parsed JDs</th>
                  <th className="py-2">Generated</th>
                  <th className="py-2">Resumes</th>
                  <th className="py-2">Spent (API)</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className="border-t">
                    <td className="py-2">{user.name ? `${user.name} (${user.email})` : user.email}</td>
                    <td className="py-2">
                      {user.bannedAt ? (
                        <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">Banned</span>
                      ) : (
                        <span className="text-xs text-slate-500">Active</span>
                      )}
                    </td>
                    <td className="py-2">
                      <select
                        value={user.subscriptionPlan}
                        disabled={savingUserId === user.id}
                        className="rounded border border-slate-200 px-2 py-1 text-xs bg-white min-w-[7rem]"
                        onChange={(e) =>
                          updatePlan(
                            user.id,
                            e.target.value as AdminUser['subscriptionPlan'],
                          )
                        }
                        title="Edit user plan"
                      >
                        <option value="FREE">Free</option>
                        <option value="BASIC">Basic</option>
                        <option value="PRO">Pro</option>
                        <option value="ENTERPRISE">Enterprise (legacy)</option>
                      </select>
                    </td>
                    <td className="py-2">{usd(Number(user.stats.totalTopupUsd ?? 0))}</td>
                    <td className="py-2">{usd(Number(user.stats.currentBalanceUsd ?? 0))}</td>
                    <td className="py-2">{usd(Number(user.stats.spentByPlanUsd ?? 0))}</td>
                    <td className="py-2">{user.stats.parsedJds}</td>
                    <td className="py-2">{user.stats.generatedResumes}</td>
                    <td className="py-2">{user.stats.resumes}</td>
                    <td className="py-2">{usd(Number(user.stats.spentCostUsd ?? 0))}</td>
                    <td className="py-2 space-x-2">
                      <button
                        className="rounded border px-2 py-1 text-xs hover:bg-slate-50"
                        onClick={() => setSelectedUserId(user.id)}
                      >
                        View Detail
                      </button>
                      {user.bannedAt ? (
                        <button
                          className="rounded border border-emerald-200 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-50"
                          disabled={savingUserId === user.id}
                          onClick={() => setBanned(user.id, false)}
                        >
                          Unban
                        </button>
                      ) : (
                        <button
                          className="rounded border border-amber-200 px-2 py-1 text-xs text-amber-700 hover:bg-amber-50"
                          disabled={savingUserId === user.id}
                          onClick={() => setBanned(user.id, true)}
                        >
                          Ban
                        </button>
                      )}
                      <button
                        className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                        disabled={savingUserId === user.id || settingPasswordUserId === user.id}
                        onClick={() => setDefaultPassword(user.id)}
                        title="Set password to default (12345678)"
                      >
                        {settingPasswordUserId === user.id ? 'Setting…' : 'Set default password'}
                      </button>
                      <button
                        className="rounded border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                        disabled={savingUserId === user.id}
                        onClick={() => deleteUser(user.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {selectedUser ? (
          <section className="space-y-4">
            <div className="rounded-xl border bg-white p-4">
              <div className="mb-3 text-sm font-semibold">User actions: {selectedUser.email}</div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Charge user (USD)</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={chargeAmount}
                      onChange={(e) => setChargeAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-28 rounded border border-slate-200 px-2 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      disabled={chargingUserId === selectedUser.id || !chargeAmount.trim()}
                      onClick={() => chargeUser(selectedUser.id)}
                      className="rounded bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {chargingUserId === selectedUser.id ? 'Charging…' : 'Charge'}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Debit this amount from user balance. Current balance: {usd(selectedUser.stats.currentBalanceUsd ?? 0)}
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">Set balance to (USD)</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={setBalanceAmount}
                      onChange={(e) => setSetBalanceAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-28 rounded border border-slate-200 px-2 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      disabled={settingBalanceUserId === selectedUser.id || setBalanceAmount.trim() === ''}
                      onClick={() => setBalance(selectedUser.id, Number(setBalanceAmount))}
                      className="rounded bg-slate-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {settingBalanceUserId === selectedUser.id ? 'Setting…' : 'Set balance'}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Set user balance to this exact amount. Current: {usd(selectedUser.stats.currentBalanceUsd ?? 0)}
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-4">
              <div className="mb-3 text-sm font-semibold">Action Log: {selectedUser.email}</div>
              <div className="mb-3">
                <button
                  className="rounded border px-2 py-1 text-xs hover:bg-slate-50"
                  onClick={() =>
                    downloadCsv(
                      `${apiUrl}/api/admin/export/actions.csv?userId=${encodeURIComponent(selectedUser.id)}${dateQuery ? `&${dateQuery}` : ''}`,
                      `admin-actions-${selectedUser.id}.csv`,
                    )
                  }
                >
                  Export Selected User Actions CSV
                </button>
              </div>
              <div className="max-h-[360px] overflow-auto space-y-2">
                {actions.map((action) => (
                  <div key={action.id} className="rounded border bg-slate-50 p-2 text-xs">
                    <div className="font-medium">{action.action}</div>
                    <div>Count: {action.count}</div>
                    <div className="text-slate-500">{new Date(action.createdAt).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-4">
              <div className="mb-3 text-sm font-semibold">User Resumes</div>
              <div className="max-h-[360px] overflow-auto space-y-2">
                {resumes.map((resume) => (
                  <div key={resume.id} className="flex flex-wrap items-center justify-between gap-2 rounded border bg-slate-50 p-2 text-xs">
                    <div>
                      <div className="font-medium">{resume.name ?? 'Untitled resume'}</div>
                      <div>Template: {resume.templateName}</div>
                      <div className="text-slate-500">{new Date(resume.createdAt).toLocaleString()}</div>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                        onClick={() => downloadResumeFile(resume.id, 'pdf', resume.name)}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                        onClick={() => downloadResumeFile(resume.id, 'docx', resume.name)}
                      >
                        DOCX
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}

