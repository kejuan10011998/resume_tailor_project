import { Suspense } from 'react';
import RegisterClient from './RegisterClient';

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-neutral-50 dark:bg-neutral-950" />}>
      <RegisterClient />
    </Suspense>
  );
}
