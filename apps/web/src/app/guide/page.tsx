import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/authOptions';
import { isAdminEmail } from '@/lib/admin';
import { DashboardSidebar } from '@/components/nav/DashboardSidebar';
import { BRAND_COMPANY } from '@/lib/branding';

export default async function GuidePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const accessToken = (session as { accessToken?: string }).accessToken;
  const isAdmin = isAdminEmail(session.user.email ?? null);

  let showUpgradeToPro = true;
  try {
    const usageRes = await fetch(`${API_URL}/api/usage/summary`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      cache: 'no-store',
    });
    if (usageRes.ok) {
      const u = (await usageRes.json()) as {
        subscription?: { plan?: string };
      };
      const plan = u.subscription?.plan ?? 'FREE';
      showUpgradeToPro = plan !== 'PRO' && plan !== 'ENTERPRISE';
    }
  } catch {
    showUpgradeToPro = true;
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100/70 via-slate-50 to-slate-50">
      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-12 gap-6 lg:justify-between">
          <DashboardSidebar currentPath="/guide" showUpgradeToPro={showUpgradeToPro} isAdmin={isAdmin} />

          <main className="col-span-12 space-y-8 lg:col-span-9">
            <header className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Help</p>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">Guide &amp; troubleshooting</h1>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
                How to use {BRAND_COMPANY} batch tailoring, what common errors mean, and what to try before
                contacting support.
              </p>
            </header>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">Typical use cases</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
                <li>
                  <span className="font-medium text-slate-800">Batch apply to many postings</span> — paste or upload
                  job URLs, select rows, parse JDs, then generate tailored resume + cover letter per job.
                </li>
                <li>
                  <span className="font-medium text-slate-800">Fix or enrich a JD</span> — open the row with the eye
                  icon, paste the full posting, save; structured fields auto-fill when possible.
                </li>
                <li>
                  <span className="font-medium text-slate-800">Export</span> — per-row PDF/DOCX/cover/JD downloads, or
                  ZIP selected rows from the Generate page.
                </li>
                <li>
                  <span className="font-medium text-slate-800">History</span> — Generation History for past tailor runs;
                  Parsed JD History for cached job text.
                </li>
              </ul>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">Recommended workflow</h2>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
                <li>Create or choose a base resume under My Resumes (valid JSON with header + experience).</li>
                <li>On Generate, add links, select rows, pick that resume under Original resume.</li>
                <li>Run Parse selected JDs; wait until each row shows Parsed (or Closed) before tailoring.</li>
                <li>Run Generate selected; use Export or Download selected when finished.</li>
                <li>Optional: use Optional tailoring preferences (Insert sample) for extra instructions—the sample is an example only.</li>
              </ol>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">When something goes wrong</h2>
              <div className="mt-4 space-y-6 text-sm leading-relaxed text-slate-700">
                <div>
                  <h3 className="font-semibold text-slate-900">Network / browser</h3>
                  <p className="mt-1">
                    <span className="font-medium">Symptoms:</span> “Failed to fetch”, stream stops mid-batch, or a
                    message about saving progress for retry.
                  </p>
                  <p className="mt-1">
                    <span className="font-medium">What to do:</span> Check internet; wait until you are online again
                    (remaining jobs may auto-retry). Deleting a row removes it from that saved queue. If stuck, run
                    Generate again only for rows that did not finish.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900">Billing &amp; limits</h3>
                  <p className="mt-1">
                    <span className="font-medium">Symptoms:</span> HTTP 402, “Insufficient balance”, or tailor check
                    failures before generation starts.
                  </p>
                  <p className="mt-1">
                    <span className="font-medium">What to do:</span> Open Billing or Top up; confirm wallet balance and
                    plan limits. Retrying a failed batch may charge again depending on pricing mode—see your ledger.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900">JD parse errors</h3>
                  <p className="mt-1">
                    <span className="font-medium">Symptoms:</span> Row stays Error / Pending, or “No JD found”.
                  </p>
                  <p className="mt-1">
                    <span className="font-medium">What to do:</span> Confirm the URL opens in a browser; try Re-parse;
                    paste the full JD in the job modal and save. Some sites block automated fetching.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900">Tailoring errors (message includes a code)</h3>
                  <p className="mt-1 text-slate-600">
                    The API returns clear reasons when the AI step cannot produce a bundle. Common codes:
                  </p>
                  <ul className="mt-2 list-disc space-y-2 pl-5">
                    <li>
                      <code className="rounded bg-slate-100 px-1 text-xs">NO_AI_CLIENT</code> — Server misconfiguration
                      (selected provider key missing). Users: contact support. Operators: save OpenAI/DeepSeek keys in
                      Admin or set{' '}
                      <code className="rounded bg-slate-100 px-1 text-xs">OPENAI_API_KEY</code> /{' '}
                      <code className="rounded bg-slate-100 px-1 text-xs">DEEPSEEK_API_KEY</code>.
                    </li>
                    <li>
                      <code className="rounded bg-slate-100 px-1 text-xs">INVALID_BASE_RESUME</code> — Stored resume is
                      not usable JSON or lacks <code className="rounded bg-slate-100 px-1 text-xs">header</code> /{' '}
                      <code className="rounded bg-slate-100 px-1 text-xs">experience</code>. Re-save the resume from the
                      editor or pick another resume.
                    </li>
                    <li>
                      <code className="rounded bg-slate-100 px-1 text-xs">EMPTY_AI_RESPONSE</code> /{' '}
                      <code className="rounded bg-slate-100 px-1 text-xs">INVALID_AI_JSON</code> — Model returned
                      nothing or non-JSON; often truncation. Retry; operators can raise{' '}
                      <code className="rounded bg-slate-100 px-1 text-xs">TAILOR_MAX_OUTPUT_TOKENS</code> or switch
                      model.
                    </li>
                    <li>
                      <code className="rounded bg-slate-100 px-1 text-xs">OPENAI_ERROR</code> — Rate limits, quota, or
                      provider outage. Retry later; check OpenAI billing and limits on the provider dashboard.
                    </li>
                  </ul>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900">Tailoring “succeeded” but no resume file</h3>
                  <p className="mt-1">
                    <span className="font-medium">Symptoms:</span> History or row shows failure text about an empty
                    resume patch.
                  </p>
                  <p className="mt-1">
                    <span className="font-medium">What to do:</span> Generate again; if it repeats, increase output
                    tokens or adjust the model—the model must return at least one tailored field in the partial JSON.
                  </p>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900">Timeouts</h3>
                  <p className="mt-1">
                    <span className="font-medium">Symptoms:</span> Error text mentions{' '}
                    <code className="rounded bg-slate-100 px-1 text-xs">timed out</code>.
                  </p>
                  <p className="mt-1">
                    <span className="font-medium">What to do:</span> Retry with fewer parallel jobs or a faster model;
                    operators can raise <code className="rounded bg-slate-100 px-1 text-xs">TAILOR_AI_TIMEOUT_MS</code>.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900">Still stuck?</h2>
              <p className="mt-2 text-sm text-slate-700">
                Use the contact email in the sidebar, and include: what you clicked, the exact error text (including any{' '}
                <code className="rounded bg-slate-100 px-1 text-xs">[CODE]</code> bracket), and one example job URL (if
                relevant).
              </p>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
