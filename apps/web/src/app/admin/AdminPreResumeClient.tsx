'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Sparkles, Link2, FileText, Briefcase, CheckCircle2, ScanSearch } from 'lucide-react';
import { SectionCard } from '@/components/ui/SectionCard';
import { btnPrimary, btnSecondary, inputBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';

type Props = {
  apiUrl: string;
  accessToken: string;
};

type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

type JobProgress = {
  stage?: string;
  draftAttempt?: number;
  reviewAttempt?: number;
};

type ReviewIssue = {
  path?: string;
  reason?: string;
  instruction?: string;
};

type HumanizationResult = {
  detector?: string;
  originalAiScore?: number;
  finalAiScore?: number;
  targetAiScore?: number;
  targetMet?: boolean;
  scoreMeaning?: string;
};

function progressLabel(progress: JobProgress | null): string | null {
  if (!progress?.stage) return null;
  const stage = progress.stage;
  const draft =
    typeof progress.draftAttempt === 'number' ? ` · draft ${progress.draftAttempt}` : '';
  const review =
    typeof progress.reviewAttempt === 'number' ? ` · review ${progress.reviewAttempt}` : '';
  switch (stage) {
    case 'researching':
      return `Researching public sources${draft}${review}`;
    case 'reviewing':
      return `Editorial review in progress${draft}${review}`;
    case 'revising':
      return `Revising after review feedback${draft}${review}`;
    case 'approved':
      return `Review approved — finishing up${draft}${review}`;
    case 'detecting':
      return `Running local AI detector${draft}${review}`;
    case 'humanizing':
      return `Rewriting flagged passages${draft}${review}`;
    default:
      return `${stage}${draft}${review}`;
  }
}

/** Extract HTTP(S) URLs from free text, including "Label: https://..." lines. */
function parseLinks(raw: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const re = /https?:\/\/[^\s<>"'`]+/gi;
  for (const match of raw.matchAll(re)) {
    // Trim trailing punctuation commonly pasted after URLs.
    const url = match[0].replace(/[.,;:)\]]+$/g, '');
    if (!url || seen.has(url)) continue;
    seen.add(url);
    found.push(url);
  }
  return found;
}

function FieldLabel({
  icon: Icon,
  children,
  hint,
}: {
  icon?: typeof FileText;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="mb-1.5 flex items-end justify-between gap-3">
      <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
        {Icon ? <Icon className="h-4 w-4 text-slate-500" /> : null}
        {children}
      </span>
      {hint ? <span className="text-2xs font-medium uppercase tracking-wide text-slate-400">{hint}</span> : null}
    </div>
  );
}

export function AdminPreResumeClient({ apiUrl, accessToken }: Props) {
  const router = useRouter();
  const [profileText, setProfileText] = useState('');
  const [linksText, setLinksText] = useState('');
  const [targetCompany, setTargetCompany] = useState('AfterQuery');
  const [targetTitle, setTargetTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [name, setName] = useState('');
  const [humanize, setHumanize] = useState(true);
  const [targetAiScore, setTargetAiScore] = useState(20);
  const [maxRevisions, setMaxRevisions] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [progress, setProgress] = useState<JobProgress | null>(null);
  const [reviewIssues, setReviewIssues] = useState<ReviewIssue[]>([]);
  const [lastResumeId, setLastResumeId] = useState<string | null>(null);
  const [researchNotes, setResearchNotes] = useState('');
  const [humanization, setHumanization] = useState<HumanizationResult | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const creatingRef = useRef(false);

  const links = useMemo(() => parseLinks(linksText), [linksText]);
  const headers = useMemo(
    () => ({
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    }),
    [accessToken],
  );

  function stopPolling() {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }

  useEffect(() => () => stopPolling(), []);

  async function materialize(id: string) {
    if (creatingRef.current) return;
    creatingRef.current = true;
    try {
      const res = await fetch(`${apiUrl}/api/admin/pre-resume/${id}/create`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...(name.trim() ? { name: name.trim() } : {}),
          links,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        resumeId?: string;
        researchNotesMarkdown?: string;
        humanization?: HumanizationResult | null;
      };
      if (!res.ok || !data.resumeId) {
        throw new Error(data.error || `Create failed (${res.status})`);
      }
      setLastResumeId(data.resumeId);
      setResearchNotes(data.researchNotesMarkdown || '');
      setHumanization(data.humanization || null);
      router.push(`/resumes/${data.resumeId}`);
    } finally {
      creatingRef.current = false;
      setBusy(false);
    }
  }

  async function pollOnce(id: string) {
    const res = await fetch(`${apiUrl}/api/admin/pre-resume/${id}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      status?: JobStatus;
      progress?: JobProgress;
      error?:
        | string
        | { message?: string; code?: string; issues?: ReviewIssue[] };
      result?: { researchNotesMarkdown?: string };
    };
    if (!res.ok) {
      const msg =
        typeof data.error === 'string'
          ? data.error
          : data.error?.message || `Poll failed (${res.status})`;
      throw new Error(msg);
    }
    const status = data.status;
    if (!status) throw new Error('Poll response missing status');
    setJobStatus(status);
    if (data.progress) setProgress(data.progress);
    if (status === 'failed') {
      stopPolling();
      const errObj = typeof data.error === 'object' && data.error ? data.error : null;
      const issues = Array.isArray(errObj?.issues) ? errObj.issues : [];
      setReviewIssues(issues);
      const code = errObj?.code;
      const baseMsg =
        errObj?.message ||
        (typeof data.error === 'string' ? data.error : null) ||
        'Pre-resume generation failed';
      const failMsg =
        code === 'HUMAN_REVIEW_FAILED'
          ? `${baseMsg} (editorial review did not approve after revisions)`
          : baseMsg;
      setBusy(false);
      throw new Error(failMsg);
    }
    if (status === 'completed') {
      stopPolling();
      setProgress({ stage: 'approved' });
      if (data.result?.researchNotesMarkdown) {
        setResearchNotes(data.result.researchNotesMarkdown);
      }
      await materialize(id);
    }
  }

  function startPolling(id: string) {
    stopPolling();
    void pollOnce(id).catch((err) => {
      setError(err instanceof Error ? err.message : 'Polling failed');
      setBusy(false);
    });
    pollRef.current = setInterval(() => {
      void pollOnce(id).catch((err) => {
        stopPolling();
        setError(err instanceof Error ? err.message : 'Polling failed');
        setBusy(false);
      });
    }, 4000);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!profileText.trim() || busy) return;
    setBusy(true);
    setError('');
    setLastResumeId(null);
    setResearchNotes('');
    setHumanization(null);
    setProgress(null);
    setReviewIssues([]);
    setJobId(null);
    setJobStatus(null);
    creatingRef.current = false;
    stopPolling();
    try {
      const res = await fetch(`${apiUrl}/api/admin/pre-resume`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          profileText: profileText.trim(),
          links,
          targetRole: {
            ...(targetCompany.trim() ? { company: targetCompany.trim() } : {}),
            ...(targetTitle.trim() ? { title: targetTitle.trim() } : {}),
            ...(jobDescription.trim() ? { jobDescription: jobDescription.trim() } : {}),
          },
          humanize,
          ...(humanize
            ? {
                humanization: {
                  targetAiScore,
                  maxRevisions,
                },
              }
            : { humanization: false }),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        jobId?: string;
        status?: JobStatus;
      };
      if (res.status === 429) {
        throw new Error(
          data.error || 'Too many active research jobs (limit 4). Retry in a minute.',
        );
      }
      if ((!res.ok && res.status !== 202) || !data.jobId) {
        throw new Error(data.error || `Submit failed (${res.status})`);
      }
      setJobId(data.jobId);
      setJobStatus(data.status || 'queued');
      startPolling(data.jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start pre-resume job');
      setBusy(false);
    }
  }

  const step =
    jobStatus === 'completed' || lastResumeId
      ? 3
      : jobStatus === 'queued' || jobStatus === 'running' || busy
        ? 2
        : 1;

  const stageCopy = progressLabel(progress);
  const statusCopy =
    jobStatus === 'completed'
      ? 'Done — opening the editor'
      : stageCopy
        ? stageCopy
        : jobStatus === 'queued'
          ? 'Queued — research will start shortly'
          : jobStatus === 'running'
            ? 'Researching public sources…'
            : busy
              ? 'Submitting job…'
              : null;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { n: 1, label: 'Candidate brief' },
          { n: 2, label: 'Research job' },
          { n: 3, label: 'Editable resume' },
        ].map((s) => {
          const active = step === s.n;
          const done = step > s.n;
          return (
            <div
              key={s.n}
              className={cn(
                'flex items-center gap-3 rounded-2xl border px-4 py-3 transition',
                done
                  ? 'border-emerald-200 bg-emerald-50/80'
                  : active
                    ? 'border-indigo-200 bg-indigo-50/70 shadow-sm'
                    : 'border-slate-200/80 bg-white',
              )}
            >
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                  done
                    ? 'bg-emerald-600 text-white'
                    : active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-500',
                )}
              >
                {done ? <CheckCircle2 className="h-4 w-4" /> : s.n}
              </span>
              <div>
                <p className="text-2xs font-semibold uppercase tracking-wider text-slate-400">Step {s.n}</p>
                <p className="text-sm font-semibold text-slate-900">{s.label}</p>
              </div>
            </div>
          );
        })}
      </div>

      <SectionCard
        title="Candidate brief"
        description="Paste the full profile description. Optional links and a target role help the research API tailor content."
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="space-y-4">
              <label className="block">
                <FieldLabel icon={FileText} hint="Required">
                  Profile text
                </FieldLabel>
                <textarea
                  value={profileText}
                  onChange={(e) => setProfileText(e.target.value)}
                  rows={12}
                  placeholder="Paste the complete candidate profile description, including contact details…"
                  className={cn(inputBase, 'min-h-[220px] w-full resize-y text-sm leading-relaxed')}
                  disabled={busy}
                  required
                />
              </label>

              <label className="block">
                <FieldLabel icon={Link2} hint="Optional">
                  Public links
                </FieldLabel>
                <textarea
                  value={linksText}
                  onChange={(e) => setLinksText(e.target.value)}
                  rows={5}
                  placeholder={
                    'LinkedIn: https://linkedin.com/in/…\nGitHub: https://github.com/…\nhttps://personal.site'
                  }
                  className={cn(inputBase, 'min-h-[120px] w-full resize-y font-mono text-sm')}
                  disabled={busy}
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  Paste bare URLs or “Label: https://…” lines.{' '}
                  <span className="font-medium text-slate-700">
                    {links.length} link{links.length === 1 ? '' : 's'}
                  </span>{' '}
                  ready.
                </p>
              </label>
            </div>

            <div className="space-y-4 rounded-2xl border border-slate-100 bg-slate-50/70 p-4 sm:p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Briefcase className="h-4 w-4 text-indigo-600" />
                Target role
              </div>
              <label className="block">
                <FieldLabel hint="Optional">Company</FieldLabel>
                <input
                  type="text"
                  value={targetCompany}
                  onChange={(e) => setTargetCompany(e.target.value)}
                  className={cn(inputBase, 'w-full text-sm')}
                  disabled={busy}
                />
              </label>
              <label className="block">
                <FieldLabel hint="Optional">Title</FieldLabel>
                <input
                  type="text"
                  value={targetTitle}
                  onChange={(e) => setTargetTitle(e.target.value)}
                  className={cn(inputBase, 'w-full text-sm')}
                  disabled={busy}
                />
              </label>
              <label className="block">
                <FieldLabel hint="Optional">Job description</FieldLabel>
                <textarea
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  rows={6}
                  placeholder="Paste a JD to tailor research toward a role…"
                  className={cn(inputBase, 'min-h-[140px] w-full resize-y text-sm')}
                  disabled={busy}
                />
              </label>
              <label className="block">
                <FieldLabel hint="Optional">Resume name</FieldLabel>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Defaults to “{Name} (pre-resume)”"
                  className={cn(inputBase, 'w-full text-sm')}
                  disabled={busy}
                />
              </label>
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={humanize}
                    onChange={(e) => setHumanize(e.target.checked)}
                    disabled={busy}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <ScanSearch className="h-4 w-4 text-indigo-600" />
                      Local AI detect + humanize
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                      Self-hosted Desklib detector rewrites summary/descriptions up to the revision
                      limit. Experimental local score — not ZeroGPT/Solvely.
                    </span>
                  </span>
                </label>
                {humanize ? (
                  <div className="grid grid-cols-2 gap-2 pl-7">
                    <label className="block">
                      <span className="text-2xs font-medium uppercase tracking-wide text-slate-400">
                        Target AI score
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={targetAiScore}
                        onChange={(e) =>
                          setTargetAiScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                        }
                        className={cn(inputBase, 'mt-1 w-full text-sm')}
                        disabled={busy}
                      />
                    </label>
                    <label className="block">
                      <span className="text-2xs font-medium uppercase tracking-wide text-slate-400">
                        Max revisions
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={maxRevisions}
                        onChange={(e) =>
                          setMaxRevisions(Math.max(0, Math.min(10, Number(e.target.value) || 0)))
                        }
                        className={cn(inputBase, 'mt-1 w-full text-sm')}
                        disabled={busy}
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {statusCopy ? (
            <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-white px-4 py-3 text-sm text-indigo-950">
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-indigo-600" />
              <div>
                <p className="font-semibold">{statusCopy}</p>
                {jobId ? (
                  <p className="mt-0.5 font-mono text-xs text-indigo-700/70">Job {jobId}</p>
                ) : null}
                <p className="mt-1 text-xs text-indigo-800/80">
                  Research, review{humanize ? ', and detector rewrites' : ''} can take up to ~15
                  minutes. Keep this tab open while we poll.
                </p>
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <p>{error}</p>
              {reviewIssues.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-900/90">
                  {reviewIssues.map((issue, i) => (
                    <li key={`${issue.path || 'issue'}-${i}`}>
                      {issue.path ? <span className="font-semibold">{issue.path}: </span> : null}
                      {issue.reason || issue.instruction || 'Needs attention'}
                      {issue.instruction && issue.reason ? (
                        <span className="block text-rose-800/80">{issue.instruction}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {lastResumeId ? (
            <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              Pre-resume created.{' '}
              <a className="font-semibold underline" href={`/resumes/${lastResumeId}`}>
                Open editor
              </a>
            </p>
          ) : null}

          {humanization ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Detector humanization</p>
              <p className="mt-1 text-xs text-slate-500">
                Local Desklib signal (experimental) — not a ZeroGPT/Solvely score.
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-slate-400">Original</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {humanization.originalAiScore ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Final</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {humanization.finalAiScore ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Target</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">
                    {humanization.targetAiScore ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Target met</dt>
                  <dd
                    className={cn(
                      'font-semibold',
                      humanization.targetMet ? 'text-emerald-700' : 'text-amber-700',
                    )}
                  >
                    {typeof humanization.targetMet === 'boolean'
                      ? humanization.targetMet
                        ? 'Yes'
                        : 'No (best draft kept)'
                      : '—'}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {researchNotes ? (
            <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
              <summary className="cursor-pointer font-semibold text-slate-900">Research notes</summary>
              <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-600">
                {researchNotes}
              </pre>
            </details>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className={cn(btnPrimary, 'inline-flex items-center gap-2')}
              disabled={busy || !profileText.trim()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {busy ? 'Working…' : 'Generate pre-resume'}
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={busy}
              onClick={() => {
                stopPolling();
                setProfileText('');
                setLinksText('');
                setTargetTitle('');
                setJobDescription('');
                setName('');
                setHumanize(true);
                setTargetAiScore(20);
                setMaxRevisions(3);
                setError('');
                setJobId(null);
                setJobStatus(null);
                setProgress(null);
                setReviewIssues([]);
                setLastResumeId(null);
                setResearchNotes('');
                setHumanization(null);
                setBusy(false);
              }}
            >
              Clear
            </button>
          </div>
        </form>
      </SectionCard>
    </div>
  );
}
