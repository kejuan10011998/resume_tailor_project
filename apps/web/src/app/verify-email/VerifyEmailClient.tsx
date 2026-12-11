'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { API_URL } from '@/lib/api';
import { BRAND_COMPANY, BRAND_TAGLINE } from '@/lib/branding';

export function VerifyEmailClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';

  const [status, setStatus] = useState<'idle' | 'loading' | 'ok' | 'err'>('idle');
  const [message, setMessage] = useState('');

  const verify = useCallback(async () => {
    if (!token) {
      setStatus('err');
      setMessage('Missing verification token. Open the link from your email or request a new one from the login page.');
      return;
    }
    setStatus('loading');
    setMessage('');
    try {
      const res = await fetch(`${API_URL}/api/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        setStatus('err');
        setMessage(data.error || 'Verification failed.');
        return;
      }
      setStatus('ok');
      setMessage(data.message || 'Your email is verified.');
    } catch {
      setStatus('err');
      setMessage('Cannot reach the server. Check your connection and try again.');
    }
  }, [token]);

  useEffect(() => {
    void verify();
  }, [verify]);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6 text-center">
        <div>
          <h1 className="text-2xl font-bold">{BRAND_COMPANY}</h1>
          <p className="mt-1 text-slate-600">Email verification · {BRAND_TAGLINE}</p>
        </div>

        {status === 'loading' && (
          <p className="text-sm text-slate-600">Verifying your email…</p>
        )}

        {status === 'ok' && (
          <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
            <p className="text-sm font-medium">{message}</p>
            <Link
              href="/login"
              className="inline-flex w-full justify-center rounded-xl bg-slate-900 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Sign in
            </Link>
          </div>
        )}

        {status === 'err' && (
          <div className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-4 text-left">
            <p className="text-sm text-red-800">{message}</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => void verify()}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                Try again
              </button>
              <Link
                href="/login"
                className="inline-flex justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Back to login
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
