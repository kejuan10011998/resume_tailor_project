'use client';

import { useEffect, useMemo, useState } from 'react';
import { SectionCard } from '@/components/ui/SectionCard';
import { btnDanger, btnPrimary, btnSecondary, inputBase, selectBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';

type BillingConfig = {
  chainId: number;
  usdcTokenAddress: string;
  paymentContractAddress: string;
  pricingMode: 'FIXED' | 'RATE';
  fixedJdParseUsd: number;
  fixedResumeTailorUsd: number;
  rateMultiplier: number;
  deepseekRateMultiplier: number;
  active: boolean;
};

type PaymentTxItem = {
  id: string;
  txHash: string;
  chainId: number;
  fromAddress: string;
  toAddress: string;
  tokenAddress: string;
  amountToken: number;
  amountUsd: number;
  status: string;
  confirmations: number;
  createdAt: string;
  user?: { id: string; email: string; name: string | null };
};

type PendingOrderItem = {
  id: string;
  orderId: number;
  userId: string;
  amountUsd: number;
  feeUsd: number;
  encodedAmountUsdc: number;
  status: string;
  expiryAt: string;
  createdAt: string;
  user?: { id: string; email: string; name: string | null };
};

type UserOption = { id: string; email: string; name: string | null };

type Props = {
  apiUrl: string;
  accessToken: string;
};

export function AdminBillingClient({ apiUrl, accessToken }: Props) {
  const [config, setConfig] = useState<BillingConfig | null>(null);
  const [txs, setTxs] = useState<PaymentTxItem[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrderItem[]>([]);
  const [usersList, setUsersList] = useState<UserOption[]>([]);
  const [txStatus, setTxStatus] = useState<string>('all');
  const [selectedTxUserId, setSelectedTxUserId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmTxHash, setConfirmTxHash] = useState('');
  const [error, setError] = useState('');
  const [confirmSuccess, setConfirmSuccess] = useState<string | null>(null);
  const [showClearDbConfirm, setShowClearDbConfirm] = useState(false);
  const [clearingDb, setClearingDb] = useState(false);
  const [clearDbResult, setClearDbResult] = useState<string | null>(null);

  const txUrl = useMemo(() => {
    const qs = new URLSearchParams({
      page: '1',
      pageSize: '100',
    });
    if (txStatus !== 'all') qs.set('status', txStatus);
    if (selectedTxUserId) qs.set('userId', selectedTxUserId);
    return `${apiUrl}/api/admin/billing/transactions?${qs.toString()}`;
  }, [apiUrl, txStatus, selectedTxUserId]);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const [cfgRes, txRes, ordersRes, usersRes] = await Promise.all([
        fetch(`${apiUrl}/api/admin/billing/config`, { headers, cache: 'no-store' }),
        fetch(txUrl, { headers, cache: 'no-store' }),
        fetch(`${apiUrl}/api/admin/billing/pending-orders?status=PENDING`, { headers, cache: 'no-store' }),
        fetch(`${apiUrl}/api/admin/users?page=1&pageSize=200`, { headers, cache: 'no-store' }),
      ]);
      if (!cfgRes.ok) throw new Error('Failed to load billing config');
      if (!txRes.ok) throw new Error('Failed to load billing transactions');
      const cfgData = (await cfgRes.json()) as { config: BillingConfig };
      const txData = (await txRes.json()) as { items: PaymentTxItem[] };
      const ordersData = (await ordersRes.json()) as { items: PendingOrderItem[] };
      setConfig(cfgData.config);
      setTxs(txData.items ?? []);
      setPendingOrders(ordersData.items ?? []);
      if (usersRes.ok) {
        const usersData = (await usersRes.json()) as { users: Array<{ id: string; email: string; name: string | null }> };
        setUsersList(usersData.users ?? []);
      } else {
        setUsersList([]);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to load billing data');
    } finally {
      setLoading(false);
    }
  }

  async function confirmPayment() {
    const hash = confirmTxHash.trim();
    if (!hash) {
      setError('Enter a transaction hash');
      return;
    }
    setConfirming(true);
    setError('');
    setConfirmSuccess(null);
    try {
      const res = await fetch(`${apiUrl}/api/admin/billing/confirm-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ txHash: hash }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        userEmail?: string;
        amountUsd?: number;
        balanceUsd?: number;
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Failed to confirm payment');
        return;
      }
      setConfirmTxHash('');
      setConfirmSuccess(
        `Payment confirmed. ${data.userEmail ?? 'User'}'s balance increased by $${(data.amountUsd ?? 0).toFixed(2)}. New balance: $${(data.balanceUsd ?? 0).toFixed(2)}.`,
      );
      void load();
    } catch (e: any) {
      setError(e?.message || 'Failed to confirm payment');
    } finally {
      setConfirming(false);
    }
  }

  useEffect(() => {
    void load();
  }, [txUrl]);

  async function clearDbExceptUsersResumes() {
    setClearingDb(true);
    setError('');
    setClearDbResult(null);
    try {
      const res = await fetch(`${apiUrl}/api/admin/db/clear`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        deleted?: Record<string, { count?: number; skipped?: string }>;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Failed to clear database');
        return;
      }
      setShowClearDbConfirm(false);
      const deleted = data.deleted ?? {};
      const lines = Object.entries(deleted).map(([k, v]) => {
        if (v && 'count' in v && typeof v.count === 'number') return `${k}: ${v.count} deleted`;
        if (v && 'skipped' in v) return `${k}: skipped (table missing)`;
        return k;
      });
      setClearDbResult('Done. ' + lines.join('; '));
      void load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to clear database');
    } finally {
      setClearingDb(false);
    }
  }

  async function saveConfig() {
    if (!config) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/billing/config`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(config),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Failed to save billing config');
      }
      const data = (await res.json()) as { config: BillingConfig };
      setConfig(data.config);
    } catch (e: any) {
      setError(e?.message || 'Failed to save billing config');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
      {loading ? <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">Loading billing data…</div> : null}

      <SectionCard title="Billing settings" description="Configure pricing, network addresses, and provider markups.">
        {config ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">Billing active</span>
              <select
                value={config.active ? 'true' : 'false'}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, active: e.target.value === 'true' } : prev,
                  )
                }
                className={cn(selectBase, 'w-full')}
              >
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">Pricing mode</span>
              <select
                value={config.pricingMode}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev
                      ? { ...prev, pricingMode: e.target.value as BillingConfig['pricingMode'] }
                      : prev,
                  )
                }
                className={cn(selectBase, 'w-full')}
              >
                <option value="FIXED">FIXED</option>
                <option value="RATE">RATE</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">Chain ID</span>
              <input
                type="number"
                value={config.chainId}
                onChange={(e) =>
                  setConfig((prev) => (prev ? { ...prev, chainId: Number(e.target.value) } : prev))
                }
                className={cn(inputBase, 'w-full')}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">USDT (BEP-20) token address</span>
              <input
                type="text"
                value={config.usdcTokenAddress}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, usdcTokenAddress: e.target.value } : prev,
                  )
                }
                className={cn(inputBase, 'w-full font-mono')}
              />
            </label>
            <label className="text-sm md:col-span-2">
              <span className="mb-1 block text-xs text-slate-500">Payment contract address</span>
              <input
                type="text"
                value={config.paymentContractAddress}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, paymentContractAddress: e.target.value } : prev,
                  )
                }
                className={cn(inputBase, 'w-full font-mono')}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">Fixed JD parse USD</span>
              <input
                type="number"
                step="0.0001"
                value={config.fixedJdParseUsd}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, fixedJdParseUsd: Number(e.target.value) } : prev,
                  )
                }
                className={cn(inputBase, 'w-full')}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">Fixed resume tailor USD</span>
              <input
                type="number"
                step="0.0001"
                value={config.fixedResumeTailorUsd}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, fixedResumeTailorUsd: Number(e.target.value) } : prev,
                  )
                }
                className={cn(inputBase, 'w-full')}
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">OpenAI rate multiplier</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={config.rateMultiplier}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, rateMultiplier: Number(e.target.value) } : prev,
                  )
                }
                className={cn(inputBase, 'w-full')}
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                RATE mode: charge = OpenAI AI cost × this value (currently {config.rateMultiplier}).
              </span>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs text-slate-500">DeepSeek rate multiplier</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={config.deepseekRateMultiplier ?? 2}
                onChange={(e) =>
                  setConfig((prev) =>
                    prev ? { ...prev, deepseekRateMultiplier: Number(e.target.value) } : prev,
                  )
                }
                className={cn(inputBase, 'w-full')}
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                RATE mode: charge = DeepSeek AI cost × this value (currently{' '}
                {config.deepseekRateMultiplier ?? 2}).
              </span>
            </label>
          </div>
        ) : null}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => void saveConfig()}
            disabled={!config || saving}
            className={btnPrimary}
          >
            {saving ? 'Saving...' : 'Save billing settings'}
          </button>
        </div>
      </SectionCard>

      <SectionCard
        title="Confirm an unverified payment"
        description="Verify a transaction hash on-chain and credit the matching user balance."
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-xs text-slate-500">Transaction hash</span>
            <input
              type="text"
              value={confirmTxHash}
              onChange={(e) => setConfirmTxHash(e.target.value)}
              placeholder="0x..."
              className={cn(inputBase, 'w-full font-mono')}
            />
          </label>
          <button
            type="button"
            onClick={() => void confirmPayment()}
            disabled={confirming || !confirmTxHash.trim()}
            className={cn(btnPrimary, 'w-full sm:w-auto')}
          >
            {confirming ? 'Verifying…' : 'Verify and credit user'}
          </button>
        </div>
        {confirmSuccess ? (
          <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{confirmSuccess}</p>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Pending top-up orders"
        description="Orders that may have been paid but are not yet verified."
        dense
      >
        <div className="saas-table-wrap border-0">
          <table className="saas-table min-w-[700px]">
            <thead>
              <tr>
                <th className="py-2">Created</th>
                <th className="py-2">User</th>
                <th className="py-2">Order ID</th>
                <th className="py-2">Amount (USD)</th>
                <th className="py-2">Encoded amount</th>
                <th className="py-2">Expiry</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {pendingOrders.map((o) => (
                <tr key={o.id}>
                  <td className="whitespace-nowrap">{new Date(o.createdAt).toLocaleString()}</td>
                  <td>{o.user?.email ?? o.userId}</td>
                  <td className="font-mono text-xs">{o.orderId}</td>
                  <td className="tabular-nums">${o.amountUsd.toFixed(2)}</td>
                  <td className="font-mono text-xs">{o.encodedAmountUsdc.toFixed(6)}</td>
                  <td className="whitespace-nowrap">{new Date(o.expiryAt).toLocaleString()}</td>
                  <td>{o.status}</td>
                </tr>
              ))}
              {pendingOrders.length === 0 ? (
                <tr>
                  <td className="py-8 text-center text-sm text-slate-500" colSpan={7}>
                    No pending orders.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        title="Payment transactions"
        description="Review on-chain top-ups and confirmation status."
        action={
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <select
              value={selectedTxUserId}
              onChange={(e) => setSelectedTxUserId(e.target.value)}
              className={cn(selectBase, 'w-full min-w-[180px] py-2 text-xs sm:w-auto')}
              title="Filter by user"
            >
              <option value="">All users</option>
              {usersList.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name ? `${u.name} (${u.email})` : u.email}
                </option>
              ))}
            </select>
            <select
              value={txStatus}
              onChange={(e) => setTxStatus(e.target.value)}
              className={cn(selectBase, 'w-full py-2 text-xs sm:w-auto')}
            >
              <option value="all">All statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="CONFIRMED">CONFIRMED</option>
              <option value="FAILED">FAILED</option>
            </select>
          </div>
        }
        dense
      >
        <div className="saas-table-wrap border-0">
          <table className="saas-table min-w-[850px]">
            <thead>
              <tr>
                <th className="py-2">Created</th>
                <th className="py-2">User</th>
                <th className="py-2">Tx hash</th>
                <th className="py-2">USD</th>
                <th className="py-2">Confirmations</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {txs.map((tx) => (
                <tr key={tx.id}>
                  <td className="whitespace-nowrap">{new Date(tx.createdAt).toLocaleString()}</td>
                  <td>{tx.user?.email ?? '—'}</td>
                  <td className="font-mono text-xs">{tx.txHash.slice(0, 18)}...</td>
                  <td className="tabular-nums">${tx.amountUsd.toFixed(2)}</td>
                  <td className="tabular-nums">{tx.confirmations}</td>
                  <td>{tx.status}</td>
                </tr>
              ))}
              {txs.length === 0 ? (
                <tr>
                  <td className="py-8 text-center text-sm text-slate-500" colSpan={6}>
                    No transactions found.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        title="Database maintenance"
        description="Clear operational data while preserving users, resumes, templates, and billing configuration."
        className="border-amber-200 bg-amber-50/50"
      >
        <p className="text-xs leading-relaxed text-slate-600">
          Removes action logs, usage logs, parsed JD cache, credit ledger, payments, top-up orders, tailor history, and AI request logs.
        </p>
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowClearDbConfirm(true)}
            disabled={clearingDb}
            className={btnDanger}
          >
            Clear DB (keep users &amp; resumes)
          </button>
        </div>
        {clearDbResult ? (
          <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{clearDbResult}</p>
        ) : null}
      </SectionCard>

      {showClearDbConfirm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-900">Confirm clear database</h3>
            <p className="mt-2 text-sm text-slate-600">
              This will permanently delete all data except users, resumes, templates and billing config. Action logs, usage, parsed JDs, credits, payments and tailor history will be removed. This cannot be undone.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearDbConfirm(false)}
                disabled={clearingDb}
                className={btnSecondary}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void clearDbExceptUsersResumes()}
                disabled={clearingDb}
                className={btnDanger}
              >
                {clearingDb ? 'Clearing…' : 'Clear database'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
