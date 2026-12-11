'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import { Loader2, User } from 'lucide-react';
import { REFERRAL_FIRST_TOPUP_BONUS_PERCENT } from '@/lib/branding';

type MeResponse = {
  id: string;
  email: string;
  name: string;
  referralCode: string;
};

type Props = {
  apiUrl: string;
  accessToken: string | null;
  initialName: string;
  initialEmail: string;
  isAdmin?: boolean;
};

export default function SettingsClient({
  apiUrl,
  accessToken,
  initialName,
  initialEmail,
  isAdmin = false,
}: Props) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [copyReferralMsg, setCopyReferralMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMe = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as MeResponse;
        setName(data.name ?? '');
        setEmail(data.email ?? '');
        setReferralCode(data.referralCode ?? '');
      }
    } catch {
      setError('Failed to load account info');
    } finally {
      setLoading(false);
    }
  }, [accessToken, apiUrl]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`${apiUrl}/api/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ name: name.trim() || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Failed to update profile');
        return;
      }
      setMessage('Profile updated.');
    } catch {
      setError('Failed to update profile');
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters');
      return;
    }
    setPasswordSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`${apiUrl}/api/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Failed to change password');
        return;
      }
      setMessage('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setError('Failed to change password');
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <SubpageLayout maxWidth="2xl">
      <NavPageHeader
        title="Settings"
        subtitle="Edit your account info"
        userName={name || email}
        isAdmin={isAdmin}
        backHref="/dashboard"
        backLabel="Dashboard"
      />

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          Loading…
        </div>
      ) : (
        <div className="space-y-6">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          ) : null}
          {message ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {message}
            </div>
          ) : null}

          <section
            id="referrals"
            className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-lg font-semibold text-slate-900">Referrals & invites</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              <strong className="text-slate-800">Referral code</strong> is a short code assigned to your account — it is{' '}
              <strong className="text-slate-800">not</strong> your display name or email. Share it (or your invite link)
              so friends can enter it when they <strong className="text-slate-800">sign up</strong>. When they complete
              their <strong className="text-slate-800">first wallet top-up</strong>, you receive a one-time bonus of{' '}
              <strong className="text-slate-800">{REFERRAL_FIRST_TOPUP_BONUS_PERCENT}%</strong> of that top-up as account
              credit (once per friend).
            </p>
            <p className="mt-3 text-sm font-medium text-slate-800">How to invite someone</p>
            <ol className="mt-2 list-inside list-decimal space-y-1.5 text-sm text-slate-600">
              <li>
                Use <strong className="text-slate-800">Copy invite link</strong> (best) or <strong className="text-slate-800">Copy code only</strong> below.
              </li>
              <li>Send the link or code by message, email, or social — anywhere you like.</li>
              <li>
                They open the link or go to Register and paste your code in <strong className="text-slate-800">Referral code (optional)</strong>.
              </li>
              <li>After they verify their account and add wallet funds the first time, your bonus credit is applied automatically.</li>
            </ol>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Your code</span>
              <code className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm tracking-wide text-slate-900">
                {referralCode || '—'}
              </code>
              <button
                type="button"
                disabled={!referralCode}
                onClick={() => {
                  if (!referralCode || typeof window === 'undefined') return;
                  const origin = window.location.origin;
                  const link = `${origin}/register?ref=${encodeURIComponent(referralCode)}`;
                  void navigator.clipboard.writeText(link).then(() => {
                    setCopyReferralMsg('Invite link copied.');
                    setTimeout(() => setCopyReferralMsg(null), 2500);
                  });
                }}
                className="inline-flex rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Copy invite link
              </button>
              <button
                type="button"
                disabled={!referralCode}
                onClick={() => {
                  if (!referralCode) return;
                  void navigator.clipboard.writeText(referralCode).then(() => {
                    setCopyReferralMsg('Referral code copied.');
                    setTimeout(() => setCopyReferralMsg(null), 2500);
                  });
                }}
                className="inline-flex rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Copy code only
              </button>
            </div>
            {copyReferralMsg ? <p className="mt-2 text-sm text-emerald-700">{copyReferralMsg}</p> : null}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <User className="h-5 w-5 text-slate-500" />
              Profile
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Update your display name. Email is used to sign in and cannot be changed here.
            </p>
            <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
              <div>
                <label htmlFor="settings-name" className="block text-sm font-medium text-slate-700">
                  Name
                </label>
                <input
                  id="settings-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="Your name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  value={email}
                  readOnly
                  className="mt-1 w-full max-w-md rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
                  aria-readonly
                />
                <p className="mt-1 text-xs text-slate-500">Sign-in email (read-only)</p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save profile
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Change password</h2>
            <p className="mt-1 text-sm text-slate-500">
              Enter your current password and a new password to update it.
            </p>
            <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
              <div>
                <label htmlFor="settings-current-password" className="block text-sm font-medium text-slate-700">
                  Current password
                </label>
                <input
                  id="settings-current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="••••••••"
                  autoComplete="current-password"
                />
              </div>
              <div>
                <label htmlFor="settings-new-password" className="block text-sm font-medium text-slate-700">
                  New password
                </label>
                <input
                  id="settings-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="••••••••"
                  autoComplete="new-password"
                  minLength={6}
                />
              </div>
              <div>
                <label htmlFor="settings-confirm-password" className="block text-sm font-medium text-slate-700">
                  Confirm new password
                </label>
                <input
                  id="settings-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="••••••••"
                  autoComplete="new-password"
                  minLength={6}
                />
              </div>
              <button
                type="submit"
                disabled={passwordSaving || !currentPassword || !newPassword || !confirmPassword}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {passwordSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Change password
              </button>
            </form>
          </section>
        </div>
      )}

      <p className="text-center text-sm text-slate-500">
        <Link href="/dashboard" className="text-indigo-600 hover:underline">
          Dashboard
        </Link>
        {' · '}
        <Link href="/billing" className="text-indigo-600 hover:underline">
          Billing
        </Link>
      </p>
    </SubpageLayout>
  );
}
