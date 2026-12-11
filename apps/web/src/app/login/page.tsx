import { Suspense } from 'react';
import LoginClient from './LoginClient';

export default function LoginPage() {
  // useSearchParams() requires a suspense boundary in Next.js build.
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <LoginClient />
    </Suspense>
  );
}
