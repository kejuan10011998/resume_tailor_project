'use client';

import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { API_URL } from '@/lib/api';
import {
  BRAND_COMPANY,
  BRAND_TAGLINE,
  REFERRAL_FIRST_TOPUP_BONUS_PERCENT,
  SIGNUP_BONUS_ENABLED,
  formatSignupBonusUsd,
} from '@/lib/branding';

export default function RegisterClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [referrerCode, setReferrerCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [devVerifyLink, setDevVerifyLink] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMsg, setResendMsg] = useState('');

  useEffect(() => {
    const r = searchParams.get('ref');
    if (r?.trim()) {
      setReferrerCode(r.trim().toUpperCase().replace(/\s+/g, ''));
    }
  }, [searchParams]);

  async function handleResend() {
    setResendMsg('');
    setResendBusy(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        devVerifyLink?: string;
      };
      setResendMsg(data.message || (res.ok ? 'If your account needs verification, we sent a new link.' : 'Could not resend.'));
      if (data.devVerifyLink) {
        setDevVerifyLink(data.devVerifyLink);
      }
    } catch {
      setResendMsg('Could not reach the server.');
    } finally {
      setResendBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const trimmedRef = referrerCode.trim().toUpperCase().replace(/\s+/g, '');
      const res = await fetch(`${API_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          name: name || undefined,
          password,
          ...(trimmedRef ? { referrerCode: trimmedRef } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        needsEmailVerification?: boolean;
        devVerifyLink?: string;
        message?: string;
        token?: string;
        user?: { id: string; email: string; name?: string | null; subscriptionPlan?: string };
      };
      if (!res.ok) {
        setError(data.error || 'Registration failed');
        return;
      }
      if (data.needsEmailVerification) {
        setNeedsVerification(true);
        setDevVerifyLink(data.devVerifyLink ?? null);
        return;
      }
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });
      if (result?.error) {
        setError(result.error === 'CredentialsSignin' ? 'Sign-in failed. Try logging in.' : result.error);
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      const isNetwork =
        err instanceof TypeError &&
        (err.message === 'Failed to fetch' || (err as { cause?: unknown }).cause != null);
      setError(
        isNetwork
          ? 'Cannot reach the server. If you opened this from another device, on the host PC set in apps/web/.env.local: NEXT_PUBLIC_API_URL=http://<host-IP>:4000 and NEXTAUTH_URL=http://<host-IP>:3000, then restart the dev server.'
          : 'Something went wrong. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }

  if (needsVerification) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-6">
          <div>
            <h1 className="text-2xl font-bold">{BRAND_COMPANY}</h1>
            <p className="mt-1 text-neutral-600">Check your email · {BRAND_TAGLINE}</p>
          </div>
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="font-medium">Almost there</p>
            <p>
              We sent a verification link to <span className="font-semibold">{email}</span>. Open it to activate your
              account, then sign in.
            </p>
            {SIGNUP_BONUS_ENABLED ? (
              <p className="rounded-md bg-white/70 px-2 py-1.5 text-xs text-emerald-950">
                <strong>{formatSignupBonusUsd()} welcome credit</strong> is already on your account — use it for parsing
                and tailoring after you verify and sign in.
              </p>
            ) : null}
            <p className="text-xs text-emerald-800/90">The link expires in 48 hours.</p>
          </div>
          {devVerifyLink && (
            <p className="break-all rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950">
              <span className="font-semibold">Dev only:</span>{' '}
              <a href={devVerifyLink} className="underline">
                {devVerifyLink}
              </a>
            </p>
          )}
          <div className="space-y-2">
            <button
              type="button"
              disabled={resendBusy}
              onClick={() => void handleResend()}
              className="w-full rounded-xl border border-neutral-300 bg-white py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:hover:bg-neutral-800"
            >
              {resendBusy ? 'Sending…' : 'Resend verification email'}
            </button>
            {resendMsg ? <p className="text-center text-xs text-neutral-600">{resendMsg}</p> : null}
          </div>
          <p className="text-center text-sm text-neutral-600">
            <Link href={`/login?email=${encodeURIComponent(email)}`} className="font-medium underline">
              Go to sign in
            </Link>
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{BRAND_COMPANY}</h1>
          <p className="text-neutral-600 mt-1">Create your account · {BRAND_TAGLINE}</p>
          {SIGNUP_BONUS_ENABLED ? (
            <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-950">
              You&apos;ll get <strong>{formatSignupBonusUsd()} free credit</strong> to try job parsing and resume
              tailoring — enough for several resumes at pay-as-you-go rates.
            </p>
          ) : null}
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <p className="text-sm text-red-600 bg-red-50 dark:bg-red-950 dark:text-red-400 p-2 rounded">
              {error}
            </p>
          )}
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-1">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full border border-neutral-300 dark:border-neutral-600 rounded px-3 py-2 bg-white dark:bg-neutral-900"
              autoComplete="email"
            />
          </div>
          <div>
            <label htmlFor="name" className="block text-sm font-medium mb-1">
              Name (optional)
            </label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-neutral-300 dark:border-neutral-600 rounded px-3 py-2 bg-white dark:bg-neutral-900"
              autoComplete="name"
            />
          </div>
          <div>
            <label htmlFor="referrer" className="block text-sm font-medium mb-1">
              Referral code (optional)
            </label>
            <input
              id="referrer"
              type="text"
              value={referrerCode}
              onChange={(e) => setReferrerCode(e.target.value.toUpperCase())}
              placeholder="Friend's code"
              autoComplete="off"
              spellCheck={false}
              className="w-full border border-neutral-300 dark:border-neutral-600 rounded px-3 py-2 bg-white dark:bg-neutral-900 font-mono text-sm uppercase"
            />
            <p className="mt-1 text-xs text-neutral-500">
              If a friend invited you, ask them for their <strong className="font-medium text-neutral-700">referral code</strong> or invite link — it&apos;s a short code, <strong className="font-medium text-neutral-700">not</strong> their name or email. They earn a one-time bonus of{' '}
              {REFERRAL_FIRST_TOPUP_BONUS_PERCENT}% of your first wallet top-up (once).
            </p>
          </div>
          <div>
            <label htmlFor="password" className="block text-sm font-medium mb-1">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              className="w-full border border-neutral-300 dark:border-neutral-600 rounded px-3 py-2 bg-white dark:bg-neutral-900"
              autoComplete="new-password"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-medium py-2 rounded hover:opacity-90 disabled:opacity-50"
          >
            {loading ? 'Creating account…' : 'Sign up'}
          </button>
        </form>
        <p className="text-center text-sm text-neutral-600">
          Already have an account?{' '}
          <Link href="/login" className="underline font-medium">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
