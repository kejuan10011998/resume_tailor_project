'use client';

import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { BRAND_COMPANY, BRAND_CONTACT_EMAIL, BRAND_TAGLINE } from '@/lib/branding';
import { API_URL } from '@/lib/api';

export default function LoginClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('callbackUrl') || '/dashboard';
  const emailParam = searchParams.get('email')?.trim() ?? '';
  const [email, setEmail] = useState(emailParam);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNote, setResendNote] = useState('');
  const [verificationBlocked, setVerificationBlocked] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setResendNote('');
    setVerificationBlocked(false);
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (res.status === 403) {
        const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
        if (data.code === 'ACCOUNT_BANNED') {
          setError(data.error || `Account is banned. Contact ${BRAND_CONTACT_EMAIL}.`);
          setLoading(false);
          return;
        }
        if (data.code === 'EMAIL_NOT_VERIFIED') {
          setResendNote('');
          setVerificationBlocked(true);
          setError(
            data.error ||
              'Please verify your email before signing in. Check your inbox or resend the verification link below.'
          );
          setLoading(false);
          return;
        }
      }
      if (!res.ok) {
        setError('Invalid email or password');
        setLoading(false);
        return;
      }
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });
      if (result?.error) {
        setError('Invalid email or password');
        return;
      }
      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError('Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{BRAND_COMPANY}</h1>
          <p className="text-slate-600 mt-1">Sign in · {BRAND_TAGLINE}</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="space-y-2 rounded bg-red-50 p-2 text-sm text-red-600">
              <p>{error}</p>
              {verificationBlocked ? (
                <div className="flex flex-col gap-2 border-t border-red-100 pt-2">
                  <button
                    type="button"
                    disabled={resendBusy || !email.trim()}
                    onClick={async () => {
                      setResendNote('');
                      setResendBusy(true);
                      try {
                        const r = await fetch(`${API_URL}/api/auth/resend-verification`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ email: email.trim() }),
                        });
                        const d = (await r.json().catch(() => ({}))) as { message?: string; devVerifyLink?: string };
                        setResendNote(
                          d.message ||
                            (r.ok ? 'If your account needs verification, check your email.' : 'Could not send.')
                        );
                        if (d.devVerifyLink) {
                          setResendNote((prev) => `${prev} Dev link: ${d.devVerifyLink}`);
                        }
                      } catch {
                        setResendNote('Could not reach the server.');
                      } finally {
                        setResendBusy(false);
                      }
                    }}
                    className="text-left text-xs font-semibold text-indigo-700 underline disabled:opacity-50"
                  >
                    {resendBusy ? 'Sending…' : 'Resend verification email'}
                  </button>
                  {resendNote ? <p className="text-xs text-slate-600">{resendNote}</p> : null}
                </div>
              ) : null}
            </div>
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
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
              autoComplete="email"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="password" className="block text-sm font-medium">
                Password
              </label>
              <Link href="/forgot-password" className="text-xs text-slate-500 hover:text-slate-700 underline">
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
              autoComplete="current-password"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-slate-900 text-white font-medium py-2 hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="text-center text-sm text-slate-600">
          No account?{' '}
          <Link href="/register" className="underline font-medium">
            Sign up
          </Link>
        </p>
      </div>
    </main>
  );
}

