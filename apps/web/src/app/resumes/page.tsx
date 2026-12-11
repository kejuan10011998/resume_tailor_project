'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { API_URL } from '@/lib/api';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { SubpageLayout } from '@/components/nav/SubpageLayout';
import { ResumeCard, type ResumeCardItem } from './ResumeCard';

type UsageSummary = {
  subscription: {
    plan: string;
    resumeLimit: number | null;
    resumesUsed: number;
    resumesRemaining: number | null;
  };
};

export default function ResumesPage() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;
  const isAdmin = Boolean((session as { isAdmin?: boolean } | null)?.isAdmin);

  const [resumes, setResumes] = useState<ResumeCardItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [showPlanAlert, setShowPlanAlert] = useState(false);
  const prevPathnameRef = useRef<string | null>(null);

  useEffect(() => {
    const prev = prevPathnameRef.current;
    prevPathnameRef.current = pathname;
    if (pathname === '/resumes' && prev != null && prev !== '/resumes') {
      setPreviewRefreshKey((k) => k + 1);
    }
  }, [pathname]);

  const loadResumes = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/resumes`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      const data = res.ok ? await res.json() : { resumes: [] };
      setResumes((data.resumes ?? []).map((r: any) => ({
        id: r.id,
        name: r.name,
        createdAt: r.createdAt,
        templateName: r.templateName,
        planLocked: Boolean(r.planLocked),
      })));
    } catch (e: any) {
      setError(e?.message || 'Failed to load resumes');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    loadResumes();
  }, [loadResumes]);

  useEffect(() => {
    if (!accessToken) return;
    fetch(`${API_URL}/api/usage/summary`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setUsage(data as UsageSummary))
      .catch(() => {});
  }, [accessToken]);

  const handleNewResume = useCallback(() => {
    const remaining = usage?.subscription?.resumesRemaining;
    const limit = usage?.subscription?.resumeLimit;
    const plan = usage?.subscription?.plan ?? 'FREE';
    if (!isAdmin && limit != null && remaining === 0) {
      setShowPlanAlert(true);
      return;
    }
    router.push('/resumes/new');
  }, [usage, isAdmin, router]);

  const userName =
    (session?.user as { name?: string | null })?.name ||
    (session?.user as { email?: string | null })?.email ||
    null;

  const handleRenamed = useCallback((id: string, name: string) => {
    setResumes((prev) =>
      prev.map((r) => (r.id === id ? { ...r, name: name || null } : r))
    );
  }, []);

  return (
    <SubpageLayout maxWidth="full">
      <NavPageHeader
          title="My Resumes"
          subtitle="Create and manage your resumes."
          userName={userName}
          isAdmin={isAdmin}
          rightAction={
            <button
              type="button"
              onClick={handleNewResume}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
            >
              New Resume
            </button>
          }
        />

        {error ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {/* New resume card */}
          <button
            type="button"
            onClick={handleNewResume}
            className="flex min-h-[420px] w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-white text-slate-500 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-600"
          >
            <Plus className="h-12 w-12" />
            <span className="mt-2 text-sm font-medium">New resume</span>
          </button>

          {loading ? (
            [...Array(3)].map((_, i) => (
              <div
                key={`skeleton-${i}`}
                className="min-h-[320px] animate-pulse rounded-xl border border-slate-200 bg-slate-100"
              />
            ))
          ) : (
            resumes.map((r) => (
              <ResumeCard
                key={r.id}
                item={r}
                accessToken={accessToken!}
                previewRefreshKey={previewRefreshKey}
                onDeleted={loadResumes}
                onDuplicated={loadResumes}
                onRenamed={handleRenamed}
                planLimit={
                  usage?.subscription != null
                    ? {
                        resumesRemaining: usage.subscription.resumesRemaining,
                        resumeLimit: usage.subscription.resumeLimit,
                        isAdmin,
                        onPlanLimitReached: () => setShowPlanAlert(true),
                      }
                    : null
                }
              />
            ))
          )}
        </div>

        {showPlanAlert && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
              <h2 className="text-lg font-semibold text-slate-900">Resume limit reached</h2>
              <p className="mt-1 text-sm text-slate-500">
                Your {usage?.subscription?.plan ?? 'Free'} plan allows up to{' '}
                {usage?.subscription?.resumeLimit ?? 1} resume
                {(usage?.subscription?.resumeLimit ?? 1) !== 1 ? 's' : ''}. Upgrade to create more.
              </p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPlanAlert(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <Link
                  href="/plans"
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
                >
                  View plans
                </Link>
              </div>
            </div>
          </div>
        )}
    </SubpageLayout>
  );
}

