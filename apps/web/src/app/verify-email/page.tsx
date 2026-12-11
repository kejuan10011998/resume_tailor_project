import { Suspense } from 'react';
import { VerifyEmailClient } from './VerifyEmailClient';

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center p-4">
          <p className="text-sm text-slate-600">Loading…</p>
        </main>
      }
    >
      <VerifyEmailClient />
    </Suspense>
  );
}
