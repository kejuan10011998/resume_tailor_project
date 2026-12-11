'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import { Copy, Loader2, Wallet, CheckCircle2 } from 'lucide-react';

type Props = {
  apiUrl: string;
  accessToken: string | null;
  userName: string;
  isAdmin?: boolean;
};

type DepositConfig = {
  wallet: string;
  network: string;
  token: string;
};

type CreateResult = {
  deposit_id: string;
  wallet: string;
  amount: number;
};

type DepositRow = {
  id: string;
  amount_usd: number;
  tx_hash: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

export default function TopupClient({ apiUrl, accessToken }: Props) {
  const [config, setConfig] = useState<DepositConfig | null | 'loading'>('loading');
  const [balance, setBalance] = useState<number | null>(null);
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [amount, setAmount] = useState('');
  const [deposit, setDeposit] = useState<CreateResult | null>(null);
  const [txHash, setTxHash] = useState('');
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fetchConfig = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetch(`${apiUrl}/api/deposit/config`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as DepositConfig;
        setConfig(data);
      } else {
        setConfig(null);
      }
    } catch {
      setConfig(null);
    }
  }, [apiUrl, accessToken]);

  const fetchBalance = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetch(`${apiUrl}/api/billing/balance`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { balanceUsd: number };
        setBalance(data.balanceUsd);
      }
    } catch {
      // ignore
    }
  }, [apiUrl, accessToken]);

  const fetchDeposits = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetch(`${apiUrl}/api/deposit/list`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { deposits: DepositRow[] };
        setDeposits(data.deposits ?? []);
      }
    } catch {
      // ignore
    }
  }, [apiUrl, accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      await Promise.all([fetchConfig(), fetchBalance(), fetchDeposits()]);
    })();
  }, [accessToken, fetchConfig, fetchBalance, fetchDeposits]);

  const handleCreate = async () => {
    const num = parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount (e.g. 5)');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setCreating(true);
    try {
      const res = await fetch(`${apiUrl}/api/deposit/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ amount: num }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to create deposit');
        return;
      }
      setDeposit(data as CreateResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setCreating(false);
    }
  };

  const handleVerify = async () => {
    const hash = txHash.trim();
    if (!hash || !hash.startsWith('0x')) {
      setError('Paste a valid transaction hash (0x...)');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setVerifying(true);
    try {
      const res = await fetch(`${apiUrl}/api/deposit/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ tx_hash: hash }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Verification failed');
        return;
      }
      setSuccessMsg(`Added $${(data as { amount_usd: number }).amount_usd.toFixed(2)} to your balance. New balance: $${(data as { balance_usd: number }).balance_usd.toFixed(2)}`);
      setTxHash('');
      setDeposit(null);
      setAmount('');
      await Promise.all([fetchBalance(), fetchDeposits()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setVerifying(false);
    }
  };

  const copyWallet = async () => {
    const w = deposit?.wallet || (config && config !== 'loading' ? config.wallet : '');
    if (!w) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(w);
      } else {
        const ta = document.createElement('textarea');
        ta.value = w;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers or when clipboard is denied
      const ta = document.createElement('textarea');
      ta.value = w;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  if (config === 'loading') {
    return (
      <SubpageLayout>
        <NavPageHeader title="Top up wallet" />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
        </div>
      </SubpageLayout>
    );
  }

  if (!config) {
    return (
      <SubpageLayout>
        <NavPageHeader title="Top up wallet" />
        <div className="mx-auto max-w-lg rounded-lg border border-amber-200 bg-amber-50 p-6 dark:border-amber-800 dark:bg-amber-900/20">
          <p className="text-sm text-amber-800 dark:text-amber-200">
            Deposit is not configured yet. Please try again later or contact support.
          </p>
          <Link href="/billing" className="mt-4 inline-block text-sm text-indigo-600 hover:underline">
            Back to Billing
          </Link>
        </div>
      </SubpageLayout>
    );
  }

  return (
    <SubpageLayout>
      <NavPageHeader title="Top up wallet" />
      <div className="mx-auto max-w-xl space-y-6">
        {/* Balance */}
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/50">
          <p className="text-sm text-slate-500 dark:text-slate-400">Current balance</p>
          <p className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            ${balance != null ? balance.toFixed(2) : '—'}
          </p>
          <Link href="/billing" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">
            View billing & history
          </Link>
        </div>

        {/* Create deposit */}
        <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800/50">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-medium text-slate-900 dark:text-slate-100">
            <Wallet className="h-5 w-5" />
            Deposit USDT (BEP-20)
          </h2>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
            Network: <strong>{config.network}</strong>. Send <strong>{config.token}</strong> to the address below.
          </p>

          {!deposit ? (
            <>
              <label className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Amount (USDT)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="e.g. 5"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  onClick={handleCreate}
                  disabled={creating}
                  className="rounded-md bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {creating ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Create deposit'}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-md bg-slate-50 p-4 dark:bg-slate-800/80">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Send exactly <strong>${deposit.amount.toFixed(2)}</strong> USDT to:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded bg-slate-200 px-2 py-1 text-sm dark:bg-slate-700">
                  {deposit.wallet}
                </code>
                <button
                  type="button"
                  onClick={copyWallet}
                  className="rounded p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-600 dark:hover:text-slate-300"
                  title="Copy"
                >
                  {copied ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Copy className="h-5 w-5" />}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                After sending, paste the transaction hash below to add to your balance.
              </p>
            </div>
          )}

          {/* Verify with tx hash */}
          <div className="mt-6 border-t border-slate-200 pt-6 dark:border-slate-600">
            <label className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-300">
              I&apos;ve sent the payment — paste transaction hash
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="0x..."
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                onClick={handleVerify}
                disabled={verifying}
                className="rounded-md bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {verifying ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Verify'}
              </button>
            </div>
          </div>

          {error && (
            <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>
          )}
          {successMsg && (
            <p className="mt-4 flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              {successMsg}
            </p>
          )}
        </div>

        {/* Recent deposits */}
        {deposits.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800/50">
            <h3 className="mb-3 text-sm font-medium text-slate-700 dark:text-slate-300">Recent deposits</h3>
            <ul className="space-y-2">
              {deposits.slice(0, 10).map((d) => (
                <li
                  key={d.id}
                  className="flex items-center justify-between rounded border border-slate-100 py-2 px-3 dark:border-slate-700"
                >
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    ${d.amount_usd.toFixed(2)}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-xs ${
                      d.status === 'CONFIRMED'
                        ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
                        : d.status === 'PENDING'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-400'
                    }`}
                  >
                    {d.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SubpageLayout>
  );
}
