'use client';

import { useEffect, useMemo, useState } from 'react';
import { StatCard } from '@/components/ui/StatCard';
import { SectionCard } from '@/components/ui/SectionCard';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { inputBase, btnSecondary, btnDanger, selectBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';
import { ArrowDown, ArrowUp, Download, Trash2 } from 'lucide-react';

type AdminDashboard = {
  totals: {
    users: number;
    resumes: number;
    parsedJds: number;
    generatedResumes: number;
    spentCostUsd: number;
    totalIncome: number;
    totalOutcome: number;
    profit: number;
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
  importantClient: boolean;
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

type Props = {
  apiUrl: string;
  accessToken: string;
};

type BillingConfig = {
  chainId: number;
  usdcTokenAddress: string;
  paymentContractAddress: string;
  aiProvider: 'OPENAI' | 'DEEPSEEK';
  hasOpenaiApiKey: boolean;
  hasDeepseekApiKey: boolean;
  pricingMode: 'FIXED' | 'RATE';
  fixedJdParseUsd: number;
  fixedResumeTailorUsd: number;
  rateMultiplier: number;
  deepseekRateMultiplier: number;
  active: boolean;
};

function usd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

function toDateInputValue(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function AdminDashboardClient({ apiUrl, accessToken }: Props) {
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [billingConfig, setBillingConfig] = useState<BillingConfig | null>(null);
  const [savingBillingConfig, setSavingBillingConfig] = useState(false);
  const [usersPage, setUsersPage] = useState(1);
  const [usersPageSize, setUsersPageSize] = useState(25);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersSearch, setUsersSearch] = useState('');
  const [usersJumpInput, setUsersJumpInput] = useState('');
  const [userSortKey, setUserSortKey] = useState<
    | 'user'
    | 'status'
    | 'plan'
    | 'topup'
    | 'balance'
    | 'spentPlan'
    | 'parsedJds'
    | 'generated'
    | 'resumes'
    | 'spentApi'
  >('user');
  const [userSortDir, setUserSortDir] = useState<'asc' | 'desc'>('asc');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingUserId, setSavingUserId] = useState('');
  const [settingPasswordUserId, setSettingPasswordUserId] = useState('');
  const [settingBalanceUserId, setSettingBalanceUserId] = useState('');
  const [balanceInputByUserId, setBalanceInputByUserId] = useState<Record<string, string>>({});
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [preset, setPreset] = useState<'today' | '7d' | '30d' | 'custom' | 'all'>('all');
  const [deleteHistoryFrom, setDeleteHistoryFrom] = useState('');
  const [deleteHistoryTo, setDeleteHistoryTo] = useState('');
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [openaiApiKeyInput, setOpenaiApiKeyInput] = useState('');
  const [deepseekApiKeyInput, setDeepseekApiKeyInput] = useState('');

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
        const usersQs = new URLSearchParams();
        usersQs.set('page', String(usersPage));
        usersQs.set('pageSize', String(usersPageSize));
        usersQs.set('sortKey', userSortKey);
        usersQs.set('sortDir', userSortDir);
        if (usersSearch.trim()) usersQs.set('q', usersSearch.trim());
        if (dateQuery) {
          const p = new URLSearchParams(dateQuery);
          p.forEach((v, k) => usersQs.set(k, v));
        }
        const [dashboardRes, usersRes, billingRes] = await Promise.all([
          fetch(`${apiUrl}/api/admin/dashboard${dateQuery ? `?${dateQuery}` : ''}`, {
            headers,
            cache: 'no-store',
          }),
          fetch(`${apiUrl}/api/admin/users?${usersQs.toString()}`, { headers, cache: 'no-store' }),
          fetch(`${apiUrl}/api/admin/billing/config`, { headers, cache: 'no-store' }),
        ]);
        if (!dashboardRes.ok) {
          const errBody = await dashboardRes.json().catch(() => ({})) as { details?: string };
          throw new Error(errBody.details || `Failed to load admin dashboard (${dashboardRes.status})`);
        }
        if (!usersRes.ok) throw new Error('Failed to load users');
        if (!billingRes.ok) throw new Error('Failed to load billing config');
        const dashboardData = (await dashboardRes.json()) as AdminDashboard;
        const usersData = (await usersRes.json()) as {
          users: AdminUser[];
          page?: number;
          pageSize?: number;
          total?: number;
          totalPages?: number;
        };
        const billingData = (await billingRes.json()) as { config?: BillingConfig };
        setDashboard(dashboardData);
        setUsers(usersData.users ?? []);
        setUsersTotalPages(Math.max(1, Number(usersData.totalPages ?? 1) || 1));
        setUsersTotal(Math.max(0, Number(usersData.total ?? 0) || 0));
        setBillingConfig(billingData.config ?? null);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Failed to load admin dashboard');
      } finally {
        setLoading(false);
      }
    }
    void run();
  }, [accessToken, apiUrl, dateQuery, userSortDir, userSortKey, usersPage, usersPageSize, usersSearch]);

  async function saveApiKey(provider: 'OPENAI' | 'DEEPSEEK') {
    if (!billingConfig) return;
    const input = provider === 'OPENAI' ? openaiApiKeyInput : deepseekApiKeyInput;
    setSavingBillingConfig(true);
    setError('');
    setSuccessMessage('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/billing/config`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(
          provider === 'OPENAI' ? { openaiApiKey: input } : { deepseekApiKey: input },
        ),
      });
      const data = (await res.json().catch(() => ({}))) as { config?: BillingConfig; error?: string };
      if (!res.ok) {
        throw new Error(
          data.error || `Failed to save ${provider === 'OPENAI' ? 'OpenAI' : 'DeepSeek'} API key`,
        );
      }
      if (data.config) setBillingConfig(data.config);
      if (provider === 'OPENAI') setOpenaiApiKeyInput('');
      else setDeepseekApiKeyInput('');
      const label = provider === 'OPENAI' ? 'OpenAI' : 'DeepSeek';
      setSuccessMessage(input.trim() ? `${label} API key updated.` : `${label} API key cleared.`);
    } catch (e: unknown) {
      setError(
        e instanceof Error
          ? e.message
          : `Failed to save ${provider === 'OPENAI' ? 'OpenAI' : 'DeepSeek'} API key`,
      );
    } finally {
      setSavingBillingConfig(false);
    }
  }

  async function downloadCsv(url: string, filename: string) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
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
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, subscriptionPlan } : u)));
    } catch (e: any) {
      setError(e?.message || 'Failed to update user');
    } finally {
      setSavingUserId('');
    }
  }

  async function setBanned(userId: string, banned: boolean) {
    try {
      setSavingUserId(userId);
      setError('');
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

  async function setImportantClient(userId: string, importantClient: boolean) {
    try {
      setSavingUserId(userId);
      setError('');
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ importantClient }),
      });
      if (!res.ok) throw new Error('Failed to update important client flag');
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, importantClient } : u)),
      );
      setSuccessMessage(
        importantClient
          ? 'User marked as important client (DeepSeek + experience options enabled).'
          : 'Important client flag removed.',
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to update important client flag');
    } finally {
      setSavingUserId('');
    }
  }

  async function deleteHistoryByDate() {
    if (!deleteHistoryFrom && !deleteHistoryTo) return;
    setDeletingHistory(true);
    setError('');
    setSuccessMessage('');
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
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        deleted?: { tailorHistory: number; parsedJobCache: number };
      };
      if (!res.ok) {
        setError(data?.error || 'Failed to delete history');
        return;
      }
      setDeleteHistoryFrom('');
      setDeleteHistoryTo('');
      if (data.deleted) {
        setSuccessMessage(
          `Deleted: ${data.deleted.tailorHistory} Generation History records, ${data.deleted.parsedJobCache} Parsed JD History records.`,
        );
        setTimeout(() => setSuccessMessage(''), 6000);
      }
    } catch (e: any) {
      setError(e?.message || 'Delete history failed');
    } finally {
      setDeletingHistory(false);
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
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to set password');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to set default password');
    } finally {
      setSettingPasswordUserId('');
    }
  }

  async function setBalance(userId: string, value: string) {
    const num = Number.parseFloat(value);
    if (Number.isNaN(num) || num < 0) {
      setError('Enter a valid non-negative amount');
      return;
    }
    try {
      setSettingBalanceUserId(userId);
      setError('');
      const res = await fetch(`${apiUrl}/api/admin/users/${userId}/set-balance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ balanceUsd: num }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; balanceUsd?: number };
      if (!res.ok) throw new Error(data.error || 'Failed to set balance');
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? { ...u, stats: { ...u.stats, currentBalanceUsd: data.balanceUsd ?? num } }
            : u,
        ),
      );
      setBalanceInputByUserId((prev) => ({ ...prev, [userId]: '' }));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to set balance');
    } finally {
      setSettingBalanceUserId('');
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
    if (next === '7d') startDate.setUTCDate(startDate.getUTCDate() - 6);
    if (next === '30d') startDate.setUTCDate(startDate.getUTCDate() - 29);
    setFromDate(toDateInputValue(startDate));
    setToDate(end);
    setPreset(next);
  }

  const segmentOptions = [
    { value: 'today' as const, label: 'Today' },
    { value: '7d' as const, label: '7 days' },
    { value: '30d' as const, label: '30 days' },
    { value: 'all' as const, label: 'All time' },
  ];

  function toggleUserSort(nextKey: typeof userSortKey) {
    if (userSortKey !== nextKey) {
      setUserSortKey(nextKey);
      setUserSortDir('asc');
      setUsersPage(1);
      return;
    }
    setUserSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    setUsersPage(1);
  }

  function SortHeader({ k, label }: { k: typeof userSortKey; label: string }) {
    const active = userSortKey === k;
    return (
      <button
        type="button"
        onClick={() => toggleUserSort(k)}
        className={cn(
          'inline-flex items-center gap-1 text-left font-semibold',
          active ? 'text-slate-900' : 'text-slate-700',
        )}
        title="Sort"
      >
        {label}
        {active ? (
          userSortDir === 'asc' ? (
            <ArrowUp className="h-3.5 w-3.5 opacity-70" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5 opacity-70" />
          )
        ) : null}
      </button>
    );
  }

  return (
    <div className="space-y-6">
      <SectionCard
        title="Filters & export"
        description="Scope dashboard metrics and user list. Custom date range overrides presets."
        action={
          <button
            type="button"
            className={cn(btnSecondary, 'text-xs')}
            onClick={() =>
              void downloadCsv(
                `${apiUrl}/api/admin/export/users.csv${dateQuery ? `?${dateQuery}` : ''}`,
                'admin-users.csv',
              ).catch((e: any) => setError(e?.message || 'CSV export failed'))
            }
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        }
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-end">
          <div className="space-y-2">
            <span className="text-2xs font-semibold uppercase tracking-wider text-slate-500">Quick range</span>
            <SegmentedControl
              value={preset === 'custom' ? null : preset}
              onChange={(p) => applyPreset(p)}
              options={segmentOptions}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-slate-500">
                From
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPreset('custom');
                }}
                className={inputBase}
              />
            </div>
            <div>
              <label className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-slate-500">
                To
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPreset('custom');
                }}
                className={inputBase}
              />
            </div>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-red-200/80 bg-gradient-to-br from-red-50/90 to-orange-50/40 p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-red-900">Danger zone</p>
              <p className="text-xs text-red-800/80">
                Permanently deletes generation &amp; parsed JD history in the selected date range. This cannot be undone.
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-red-900/70">
                From
              </label>
              <input
                type="date"
                value={deleteHistoryFrom}
                onChange={(e) => setDeleteHistoryFrom(e.target.value)}
                className={cn(inputBase, 'border-red-200/80')}
              />
            </div>
            <div>
              <label className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-red-900/70">To</label>
              <input
                type="date"
                value={deleteHistoryTo}
                onChange={(e) => setDeleteHistoryTo(e.target.value)}
                className={cn(inputBase, 'border-red-200/80')}
              />
            </div>
            <button
              type="button"
              disabled={(!deleteHistoryFrom && !deleteHistoryTo) || deletingHistory}
              className={cn(btnDanger, 'mt-5 sm:mt-0')}
              onClick={() => void deleteHistoryByDate()}
            >
              <Trash2 className="h-4 w-4" />
              {deletingHistory ? 'Deleting…' : 'Delete history in range'}
            </button>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="AI API keys"
        description="Store OpenAI and DeepSeek keys for users. Each user picks a provider when generating tailored resumes."
      >
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">OpenAI API key</div>
              <input
                type="password"
                value={openaiApiKeyInput}
                onChange={(e) => setOpenaiApiKeyInput(e.target.value)}
                disabled={!billingConfig || savingBillingConfig}
                placeholder={billingConfig?.hasOpenaiApiKey ? 'Stored admin key is set' : 'sk-...'}
                className={inputBase}
                autoComplete="off"
              />
              <div className="text-2xs text-slate-500">
                Overrides `OPENAI_API_KEY` on the server. Submit an empty value to clear the stored key.
              </div>
            </div>
            <button
              type="button"
              className={cn(btnSecondary, 'w-full sm:mt-6 sm:w-auto')}
              disabled={!billingConfig || savingBillingConfig}
              onClick={() => void saveApiKey('OPENAI')}
            >
              {billingConfig?.hasOpenaiApiKey ? 'Update key' : 'Save key'}
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">DeepSeek API key</div>
              <input
                type="password"
                value={deepseekApiKeyInput}
                onChange={(e) => setDeepseekApiKeyInput(e.target.value)}
                disabled={!billingConfig || savingBillingConfig}
                placeholder={billingConfig?.hasDeepseekApiKey ? 'Stored admin key is set' : 'sk-...'}
                className={inputBase}
                autoComplete="off"
              />
              <div className="text-2xs text-slate-500">
                Overrides `DEEPSEEK_API_KEY` on the server. Submit an empty value to clear the stored key.
              </div>
            </div>
            <button
              type="button"
              className={cn(btnSecondary, 'w-full sm:mt-6 sm:w-auto')}
              disabled={!billingConfig || savingBillingConfig}
              onClick={() => void saveApiKey('DEEPSEEK')}
            >
              {billingConfig?.hasDeepseekApiKey ? 'Update key' : 'Save key'}
            </button>
          </div>
          {savingBillingConfig && (
            <div className="text-xs font-semibold text-slate-500">Saving…</div>
          )}
        </div>
      </SectionCard>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      ) : null}
      {successMessage ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {successMessage}
        </div>
      ) : null}
      {loading ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white px-6 py-10 text-center text-sm font-medium text-slate-500 shadow-sm">
          Loading admin data…
        </div>
      ) : null}

      {dashboard ? (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
            <StatCard label="Users" value={dashboard.totals.users} />
            <StatCard label="Resumes" value={dashboard.totals.resumes} />
            <StatCard label="Parsed JDs" value={dashboard.totals.parsedJds} />
            <StatCard label="Generated" value={dashboard.totals.generatedResumes} />
            <StatCard
              label="Spend today (API)"
              value={usd(Number(dashboard.today?.spentCostUsd ?? 0))}
              tone="warning"
              valueClassName="text-lg sm:text-xl"
            />
            <StatCard
              label="Spend total (API)"
              value={usd(Number(dashboard.totals.spentCostUsd ?? 0))}
              valueClassName="text-lg sm:text-xl"
            />
          </section>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total income (top-ups)"
              value={usd(Number(dashboard.totals.totalIncome ?? 0))}
              tone="success"
              valueClassName="text-lg sm:text-xl"
            />
            <StatCard
              label="Total outcome (API cost)"
              value={usd(Number(dashboard.totals.spentCostUsd ?? 0))}
              tone="warning"
              valueClassName="text-lg sm:text-xl"
            />
            <StatCard
              label="Spent (plan) total"
              value={usd(Number(dashboard.totals.totalOutcome ?? 0))}
              tone="neutral"
              valueClassName="text-lg sm:text-xl"
            />
            <StatCard
              label="Profit"
              value={usd(Number(dashboard.totals.profit ?? 0))}
              tone={Number(dashboard.totals.profit ?? 0) >= 0 ? 'default' : 'danger'}
              valueClassName="text-lg sm:text-xl"
            />
          </section>
          {dashboard.jdsByStatus != null && (
            <SectionCard title="JDs by status" description="Aggregate parse outcomes in the selected range.">
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-100">
                  Parsed: {dashboard.jdsByStatus.parsed}
                </span>
                <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-100">
                  Closed: {dashboard.jdsByStatus.closed}
                </span>
                <span className="inline-flex items-center rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-800 ring-1 ring-red-100">
                  Error: {dashboard.jdsByStatus.error}
                </span>
              </div>
            </SectionCard>
          )}
        </>
      ) : null}

      <SectionCard title="Users" description="Plans, balances, usage, and moderation." dense>
        <div className="saas-table-wrap border-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="text-xs text-slate-600">
              {usersTotal} users • Page {usersPage} / {usersTotalPages}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                className={cn(inputBase, 'h-9 w-full text-xs sm:w-[220px]')}
                value={usersSearch}
                placeholder="Search email or name…"
                onChange={(e) => {
                  setUsersSearch(e.target.value);
                  setUsersPage(1);
                }}
              />
              <button
                type="button"
                className={cn(btnSecondary, 'px-3 py-1 text-xs')}
                disabled={usersPage <= 1}
                onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <button
                type="button"
                className={cn(btnSecondary, 'px-3 py-1 text-xs')}
                disabled={usersPage >= usersTotalPages}
                onClick={() => setUsersPage((p) => Math.min(usersTotalPages, p + 1))}
              >
                Next
              </button>
              <div className="flex items-center gap-1">
                <input
                  className={cn(inputBase, 'h-8 w-[4.5rem] text-xs')}
                  inputMode="numeric"
                  value={usersJumpInput}
                  placeholder="Page"
                  onChange={(e) => setUsersJumpInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    const next = Math.max(1, Math.min(usersTotalPages, Number(usersJumpInput) || 1));
                    setUsersPage(next);
                  }}
                />
                <button
                  type="button"
                  className={cn(btnSecondary, 'px-3 py-1 text-xs')}
                  onClick={() => {
                    const next = Math.max(1, Math.min(usersTotalPages, Number(usersJumpInput) || 1));
                    setUsersPage(next);
                  }}
                >
                  Go
                </button>
              </div>
              <select
                className={cn(selectBase, 'py-1 text-xs')}
                value={String(usersPageSize)}
                onChange={(e) => {
                  setUsersPageSize(Math.max(1, Math.min(100, Number(e.target.value) || 25)));
                  setUsersPage(1);
                }}
              >
                <option value="10">10 / page</option>
                <option value="25">25 / page</option>
                <option value="50">50 / page</option>
                <option value="100">100 / page</option>
              </select>
            </div>
          </div>
          <table className="saas-table min-w-[1050px]">
            <thead>
              <tr>
                <th><SortHeader k="user" label="User" /></th>
                <th><SortHeader k="status" label="Status" /></th>
                <th><SortHeader k="plan" label="Plan" /></th>
                <th>Important</th>
                <th className="hidden xl:table-cell"><SortHeader k="topup" label="Top-up" /></th>
                <th><SortHeader k="balance" label="Balance" /></th>
                <th><SortHeader k="spentPlan" label="Spent (plan)" /></th>
                <th className="hidden 2xl:table-cell"><SortHeader k="parsedJds" label="Parsed JDs" /></th>
                <th><SortHeader k="generated" label="Generated" /></th>
                <th className="hidden 2xl:table-cell"><SortHeader k="resumes" label="Resumes" /></th>
                <th><SortHeader k="spentApi" label="Spent (API)" /></th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td className="sticky left-0 z-10 max-w-[220px] truncate bg-white font-medium text-slate-900" title={user.email}>
                    {user.name ? `${user.name} (${user.email})` : user.email}
                  </td>
                  <td>
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                      {user.bannedAt ? (
                        <span className="inline-flex w-fit rounded-full bg-red-100 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-red-800">
                          Banned
                        </span>
                      ) : (
                        <span className="inline-flex w-fit rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-emerald-800">
                          Active
                        </span>
                      )}
                      {user.bannedAt ? (
                        <button
                          type="button"
                          className="w-fit rounded-lg border border-emerald-200 bg-white px-2 py-1 text-2xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                          disabled={savingUserId === user.id}
                          onClick={() => setBanned(user.id, false)}
                        >
                          Unban
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="w-fit rounded-lg border border-amber-200 bg-white px-2 py-1 text-2xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
                          disabled={savingUserId === user.id}
                          onClick={() => setBanned(user.id, true)}
                        >
                          Ban
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    <select
                      value={user.subscriptionPlan}
                      disabled={savingUserId === user.id}
                      className={cn(selectBase, 'min-w-[7rem] py-1.5 text-xs')}
                      onChange={(e) => updatePlan(user.id, e.target.value as AdminUser['subscriptionPlan'])}
                      title="Edit user plan"
                    >
                      <option value="FREE">Free</option>
                      <option value="BASIC">Basic</option>
                      <option value="PRO">Pro</option>
                      <option value="ENTERPRISE">Enterprise (legacy)</option>
                    </select>
                  </td>
                  <td>
                    <div className="flex flex-col gap-1">
                      {user.importantClient ? (
                        <span className="inline-flex w-fit rounded-full bg-indigo-100 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-indigo-800">
                          Important
                        </span>
                      ) : (
                        <span className="inline-flex w-fit rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-slate-600">
                          Standard
                        </span>
                      )}
                      <button
                        type="button"
                        className={cn(
                          'w-fit rounded-lg border bg-white px-2 py-1 text-2xs font-semibold disabled:opacity-50',
                          user.importantClient
                            ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            : 'border-indigo-200 text-indigo-800 hover:bg-indigo-50',
                        )}
                        disabled={savingUserId === user.id}
                        onClick={() => void setImportantClient(user.id, !user.importantClient)}
                        title="Important clients can use DeepSeek and multi-experience tailor options"
                      >
                        {user.importantClient ? 'Remove' : 'Mark important'}
                      </button>
                    </div>
                  </td>
                  <td className="hidden tabular-nums text-slate-600 xl:table-cell">{usd(Number(user.stats.totalTopupUsd ?? 0))}</td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="tabular-nums font-medium text-slate-900">
                        {usd(Number(user.stats.currentBalanceUsd ?? 0))}
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Set"
                        className="w-[4.5rem] rounded-lg border border-slate-200 px-1.5 py-1 text-xs shadow-sm"
                        value={balanceInputByUserId[user.id] ?? ''}
                        onChange={(e) =>
                          setBalanceInputByUserId((prev) => ({ ...prev, [user.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-2xs font-semibold hover:bg-slate-50 disabled:opacity-50"
                        disabled={settingBalanceUserId === user.id}
                        onClick={() => setBalance(user.id, balanceInputByUserId[user.id] ?? '')}
                      >
                        {settingBalanceUserId === user.id ? '…' : 'Set'}
                      </button>
                    </div>
                  </td>
                  <td className="tabular-nums">{usd(Number(user.stats.spentByPlanUsd ?? 0))}</td>
                  <td className="hidden tabular-nums 2xl:table-cell">{user.stats.parsedJds}</td>
                  <td className="tabular-nums">{user.stats.generatedResumes}</td>
                  <td className="hidden tabular-nums 2xl:table-cell">{user.stats.resumes}</td>
                  <td className="tabular-nums">{usd(Number(user.stats.spentCostUsd ?? 0))}</td>
                  <td>
                    <button
                      type="button"
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-2xs font-semibold text-slate-700 hover:bg-slate-50"
                      disabled={savingUserId === user.id || settingPasswordUserId === user.id}
                      onClick={() => setDefaultPassword(user.id)}
                      title="Set password to default (12345678)"
                    >
                      {settingPasswordUserId === user.id ? 'Setting…' : 'Default password'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

