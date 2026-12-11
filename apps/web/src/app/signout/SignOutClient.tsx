'use client';

import { signOut } from 'next-auth/react';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertModal } from '@/components/ui/AlertModal';
import { BRAND_COMPANY } from '@/lib/branding';

export default function SignOutClient() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();

  async function handleSignOut() {
    try {
      setLoading(true);
      setError('');
      await signOut({ callbackUrl: '/' });
    } catch {
      setError('Failed to sign out. Please try again.');
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      {error ? (
        <p className="absolute top-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <AlertModal
        open
        title="Sign out"
        message={`Are you sure you want to sign out of ${BRAND_COMPANY}?`}
        confirmLabel={loading ? 'Signing out…' : 'Yes, sign out'}
        cancelLabel="Cancel"
        loading={loading}
        danger
        onConfirm={() => void handleSignOut()}
        onCancel={() => router.push('/dashboard')}
      />
    </main>
  );
}
