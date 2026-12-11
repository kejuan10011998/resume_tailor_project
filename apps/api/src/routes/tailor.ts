import type { FastifyInstance } from 'fastify';
import { prisma, TailorHistoryStatus, UserActionType, CreditActionType } from 'database';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { isAdminEmail } from '../middleware/requireAdmin.js';
import {
  generateTailoringBundleDetailed,
  hasAiClientForProvider,
  normalizeExperienceUpdateCount,
  normalizeProvider,
  type AiProvider,
  type ExperienceUpdateCount,
} from '../lib/aiClient.js';
import { userHasPremiumGenerateFeatures } from '../lib/importantClient.js';
import { generateResumeDocx } from '../services/exportDocx.js';
import { generateCoverLetterDocx } from '../services/exportCoverLetterDocx.js';
import { logAiUsage, logUserAction, type AiUsageCost } from '../services/telemetry.js';
import { BillingError, debitUserCredits, getBillingConfigDto, getUserBalance } from '../services/billing.js';
import { assertResumeNotPlanLocked } from '../services/resumePlanSlots.js';
import { normalizeExportFolderName } from '../lib/exportFolderName.js';
import { mergeResumeDocumentOrPatch } from '../lib/mergeResumeDocument.js';

type BatchJob = {
  jobId: string;
  url: string;
  jdText: string;
  exportFolderName?: string;
};

/** Align with web `normalizeJobParseUrl` / jobs `normalizeUrl` for URL matching. */
function normalizeTailorJobUrl(url: string): string {
  const raw = url.trim();
  if (!raw) return raw;
  try {
    const u = new URL(raw);
    for (const key of [...u.searchParams.keys()]) {
      const k = key.toLowerCase();
      if (
        k.startsWith('rx_') ||
        k.startsWith('utm_') ||
        k === 'codes' ||
        k === 'source' ||
        k === 'src' ||
        k === 'ref' ||
        k === 'referer'
      ) {
        u.searchParams.delete(key);
      }
    }
    u.hash = '';
    return u.toString();
  } catch {
    return raw;
  }
}

type BatchResult = {
  jobId: string;
  url: string;
  tailoredResume?: string;
  coverLetter?: string;
  jdText?: string;
  atsScore?: number | null;
  originalAtsScore?: number | null;
  error?: string;
};

type TailoredExportBody = {
  resumeId?: string;
  tailoredResume?: string;
  /** When set, loads tailored JSON + base resume id from TailorHistory (avoids re-uploading large payloads). */
  tailorHistoryId?: string;
};

/** Resolve resumeId + tailored JSON: explicit body or a history row owned by the user. */
async function resolveTailoredExportPayload(
  userId: string,
  body: TailoredExportBody,
): Promise<
  | { ok: true; resumeId: string; tailoredResume: string }
  | { ok: false; status: number; error: string }
> {
  const tid = typeof body.tailorHistoryId === 'string' ? body.tailorHistoryId.trim() : '';
  if (tid) {
    const h = await prisma.tailorHistory.findFirst({
      where: { id: tid, userId },
      select: { baseResumeId: true, tailoredResumeJson: true },
    });
    if (!h) {
      return { ok: false, status: 404, error: 'History record not found' };
    }
    const resumeId = h.baseResumeId?.trim();
    const tailoredResume = h.tailoredResumeJson?.trim();
    if (!resumeId) {
      return { ok: false, status: 400, error: 'History record has no base resume' };
    }
    if (!tailoredResume) {
      return { ok: false, status: 400, error: 'History record has no tailored resume to export' };
    }
    return { ok: true, resumeId, tailoredResume };
  }

  const resumeId = typeof body.resumeId === 'string' ? body.resumeId.trim() : '';
  const tailoredResume = typeof body.tailoredResume === 'string' ? body.tailoredResume.trim() : '';
  if (!resumeId || !tailoredResume) {
    return {
      ok: false,
      status: 400,
      error: 'resumeId and tailoredResume are required, or provide tailorHistoryId',
    };
  }
  return { ok: true, resumeId, tailoredResume };
}

const AI_TIMEOUT_MS = Math.max(
  10_000,
  Number(process.env.TAILOR_AI_TIMEOUT_MS ?? 45_0000) || 45_0000,
);
const BATCH_CONCURRENCY = Math.max(
  1,
  Number(process.env.TAILOR_BATCH_CONCURRENCY ?? 5) || 5,
);
const MIN_ATS_SCORE = Math.max(
  0,
  Math.min(100, Number(process.env.TAILOR_MIN_ATS_SCORE ?? 90) || 90),
);
const TAILOR_HISTORY_RETENTION_DAYS = Math.max(
  1,
  Number(process.env.TAILOR_HISTORY_RETENTION_DAYS ?? 60) || 60,
);
const TAILOR_HISTORY_MAX_PER_USER = Math.max(
  100,
  Number(process.env.TAILOR_HISTORY_MAX_PER_USER ?? 3000) || 3000,
);
/** Minimum balance required per tailor/generate (USD). User must have at least n * this before generating n resumes. */
const MIN_BALANCE_PER_TAILOR_USD = 0.05;
/** Maximum jobs per batch (parse or tailor). Enforced in API and frontend. */
const MAX_BATCH_SIZE = 200;
/** Number of tailor workers running in parallel in stream endpoint (queue → workers → OpenAI → stream result). */
const TAILOR_STREAM_CONCURRENCY = Math.max(
  1,
  Math.min(10, Number(process.env.TAILOR_STREAM_CONCURRENCY ?? 3) || 3),
);

/** User ids that called POST /tailor/cancel; stream workers stop dequeuing (works after client refresh). */
const tailorStreamCancelRequested = new Set<string>();

class TailorGenerationError extends Error {
  usage: AiUsageCost[];
  /** Machine-readable code from aiClient when tailoring fails before a bundle exists. */
  failureCode?: string;

  constructor(message: string, usage: AiUsageCost[] = [], failureCode?: string) {
    super(message);
    this.name = 'TailorGenerationError';
    this.usage = usage;
    this.failureCode = failureCode;
  }
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${AI_TIMEOUT_MS}ms`));
        }, AI_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

async function pruneTailorHistoryForUser(userId: string): Promise<void> {
  const cutoff = new Date(
    Date.now() - TAILOR_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );

  // 1) Time-based pruning
  await prisma.tailorHistory.deleteMany({
    where: {
      userId,
      createdAt: { lt: cutoff },
    },
  });

  // 2) Size-based pruning (keep most recent N entries per user)
  const total = await prisma.tailorHistory.count({ where: { userId } });
  const overflow = total - TAILOR_HISTORY_MAX_PER_USER;
  if (overflow <= 0) return;

  const oldest = await prisma.tailorHistory.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
    take: overflow,
  });
  if (!oldest.length) return;

  await prisma.tailorHistory.deleteMany({
    where: {
      id: { in: oldest.map((r: { id: string }) => r.id) },
    },
  });
}

function optionalCustomPromptFromBody(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const v = (body as { customPrompt?: unknown }).customPrompt;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t.length ? t : undefined;
}

function experienceUpdateCountFromBody(body: unknown): ExperienceUpdateCount {
  if (!body || typeof body !== 'object') return 1;
  return normalizeExperienceUpdateCount(
    (body as { experienceUpdateCount?: unknown }).experienceUpdateCount,
  );
}

async function generateBundleWithAtsTarget(
  jdText: string,
  baseResumeText: string,
  customPrompt?: string,
  aiProvider?: 'OPENAI' | 'DEEPSEEK',
  experienceUpdateCount: ExperienceUpdateCount = 1,
): Promise<{
  tailoredResume: string | undefined;
  coverLetter: string;
  jdText: string;
  atsScore: number | null;
  originalAtsScore: number | null;
  usage: AiUsageCost[];
}> {
  const bundle = await withTimeout(
    generateTailoringBundleDetailed({
      jdText,
      baseResumeText,
      minAtsScore: MIN_ATS_SCORE,
      customPrompt,
      aiProvider,
      experienceUpdateCount,
    }),
    'Tailoring bundle generation',
  );
  if (!bundle?.output) {
    const f = bundle.failure;
    const message = f
      ? `Tailoring failed [${f.code}]: ${f.detail}`
      : 'Tailoring failed: no bundle was produced (unknown reason).';
    throw new TailorGenerationError(message, bundle?.usage ?? [], f?.code);
  }

  return {
    tailoredResume: bundle.output.tailoredResume
      ? JSON.stringify(bundle.output.tailoredResume, null, 2)
      : undefined,
    coverLetter: bundle.output.coverLetter,
    jdText,
    atsScore: bundle.output.atsScore,
    originalAtsScore: bundle.output.originalAtsScore,
    usage: bundle.usage,
  };
}

export default async function tailorRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  /** Pre-check: can the user tailor this many jobs? (daily limit + balance). No job data sent. */
  app.post<{
    Body: { count: number };
  }>('/tailor/check', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const count = Math.max(0, Math.floor(Number(request.body?.count ?? 0)) || 0);
    if (count === 0) {
      return reply.status(400).send({ error: 'count must be a positive number' });
    }
    if (count > MAX_BATCH_SIZE) {
      return reply.status(400).send({
        error: `Maximum ${MAX_BATCH_SIZE} jobs per batch. Please reduce the number of selected jobs to ${MAX_BATCH_SIZE} or fewer.`,
        code: 'BATCH_LIMIT_EXCEEDED',
        maxBatchSize: MAX_BATCH_SIZE,
      });
    }

    const isAdminUser = isAdminEmail(user.email);
    if (!isAdminUser) {
      const balance = await getUserBalance(user.sub);
      const requiredUsd = count * MIN_BALANCE_PER_TAILOR_USD;
      if (balance < requiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${requiredUsd.toFixed(2)} (${count} × $${MIN_BALANCE_PER_TAILOR_USD.toFixed(2)}-max estimated cost per generate). Current balance: $${balance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd,
          balanceUsd: balance,
          requestedCount: count,
        });
      }
    }
    return reply.send({ ok: true, requestedCount: count });
  });

  /** Stream tailor: queue → workers → OpenAI → store → stream each result (one-by-one to client). */
  app.post<{
    Body: {
      resumeId: string;
      jobs: BatchJob[];
      customPrompt?: string;
      aiProvider?: AiProvider;
      experienceUpdateCount?: ExperienceUpdateCount;
    };
  }>('/tailor/stream', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const { resumeId, jobs: rawJobs } = request.body ?? {};
    const streamCustomPrompt = optionalCustomPromptFromBody(request.body);
    const canUsePremiumFeatures = await userHasPremiumGenerateFeatures(user.sub, user.email);
    const aiProvider = canUsePremiumFeatures
      ? normalizeProvider(request.body?.aiProvider)
      : 'OPENAI';
    const experienceUpdateCount = canUsePremiumFeatures
      ? experienceUpdateCountFromBody(request.body)
      : 1;
    if (!resumeId || !Array.isArray(rawJobs) || rawJobs.length === 0) {
      return reply.status(400).send({ error: 'resumeId and non-empty jobs array are required' });
    }
    const jobs = rawJobs.filter((j) => j?.jdText?.trim());
    if (jobs.length === 0) {
      return reply.status(400).send({ error: 'At least one job with jdText is required' });
    }
    if (jobs.length > MAX_BATCH_SIZE) {
      return reply.status(400).send({
        error: `Maximum ${MAX_BATCH_SIZE} jobs per batch.`,
        code: 'BATCH_LIMIT_EXCEEDED',
        maxBatchSize: MAX_BATCH_SIZE,
      });
    }

    if (!(await hasAiClientForProvider(aiProvider))) {
      return reply.status(500).send({
        error:
          aiProvider === 'DEEPSEEK'
            ? 'DeepSeek API key is not configured for tailoring'
            : 'OpenAI API key is not configured for tailoring',
      });
    }

    const billingConfig = await getBillingConfigDto();
    const isRateMode = billingConfig.pricingMode === 'RATE';
    const isAdminUser = isAdminEmail(user.email);

    if (!isAdminUser) {
      const balance = await getUserBalance(user.sub);
      const requiredUsd = jobs.length * MIN_BALANCE_PER_TAILOR_USD;
      if (balance < requiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${requiredUsd.toFixed(2)}. Current balance: $${balance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd,
          balanceUsd: balance,
          requestedCount: jobs.length,
        });
      }
      /** FIXED mode: debit per completed job in the worker (same as RATE), not upfront for the whole batch,
       *  so dropped connections and client retries for remaining jobs do not double-charge. */
    }

    const [resume, planUser] = await Promise.all([
      prisma.resume.findFirst({
        where: { id: resumeId, userId: user.sub },
      }),
      prisma.user.findUnique({
        where: { id: user.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!resume) {
      return reply.status(404).send({ error: 'Base resume not found' });
    }
    try {
      await assertResumeNotPlanLocked({
        userId: user.sub,
        email: user.email,
        plan: planUser?.subscriptionPlan,
        resumeId,
      });
    } catch (e) {
      if (e instanceof BillingError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }
    const baseResumeText =
      typeof resume.document === 'string'
        ? resume.document
        : JSON.stringify(resume.document ?? {}, null, 2);

    const raw = reply.raw;
    const origin = (request as any).headers?.origin;
    const corsHeaders: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': origin || '*',
    };
    if (origin) corsHeaders['Access-Control-Allow-Credentials'] = 'true';
    raw.writeHead(200, corsHeaders);
    const send = (data: object) => {
      raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
    tailorStreamCancelRequested.delete(user.sub);

    let aborted = false;
    raw.on('close', () => { aborted = true; });

    const queue = jobs.slice();
    let completedCount = 0;
    const total = jobs.length;
    const concurrency = Math.min(TAILOR_STREAM_CONCURRENCY, queue.length);

    const runWorker = async () => {
      while (queue.length > 0 && !aborted && !tailorStreamCancelRequested.has(user.sub)) {
        const job = queue.shift()!;
        try {
          const output = await generateBundleWithAtsTarget(
            job.jdText!,
            baseResumeText,
            streamCustomPrompt,
            aiProvider,
            experienceUpdateCount,
          );
          const hasResume = Boolean(output.tailoredResume);
          const hasCoverLetter = Boolean(output.coverLetter);
          const success = hasResume && hasCoverLetter;

          if (isRateMode && !isAdminUser) {
            const usageSumUsd = output.usage.reduce((s, u) => s + u.totalCostUsd, 0);
            try {
              await debitUserCredits({
                userId: user.sub,
                action: CreditActionType.RESUME_TAILOR,
                units: 1,
                baseAiCostPerUnitUsd: usageSumUsd,
                aiProvider,
                reference: `tailor.stream.job:${job.jobId}`,
                metadata: { jobId: job.jobId, url: job.url, aiProvider },
              });
            } catch {
              // skip
            }
          } else if (!isRateMode && !isAdminUser) {
            try {
              await debitUserCredits({
                userId: user.sub,
                action: CreditActionType.RESUME_TAILOR,
                units: 1,
                aiProvider,
                reference: `tailor.stream.job:${job.jobId}`,
                metadata: { jobId: job.jobId, url: job.url, aiProvider },
              });
            } catch {
              // skip
            }
          }

          await Promise.all([
            logUserAction(user.sub, UserActionType.TAILOR_SINGLE_RUN, 1, {
              resumeId,
              jobId: job.jobId,
              url: job.url,
            }),
            logUserAction(user.sub, UserActionType.RESUME_GENERATED, 1, {
              resumeId,
              jobId: job.jobId,
              url: job.url,
              atsScore: output.atsScore,
              success,
              hasResume,
              hasCoverLetter,
            }),
            logAiUsage(user.sub, 'tailor.bundle', output.usage, {
              resumeId,
              jobId: job.jobId,
              url: job.url,
              success,
              hasResume,
              hasCoverLetter,
            }),
            prisma.tailorHistory.create({
              data: {
                userId: user.sub,
                baseResumeId: resumeId,
                jobId: job.jobId,
                jobUrl: job.url,
                exportFolderName: normalizeExportFolderName(job.exportFolderName),
                status: success ? TailorHistoryStatus.SUCCESS : TailorHistoryStatus.FAILED,
                atsScore: output.atsScore ?? undefined,
                hasResume,
                hasCoverLetter,
                error: success
                  ? null
                  : 'Tailoring ran, but the model returned no resume patch (empty tailoredResume). Try again; if it persists, raise TAILOR_MAX_OUTPUT_TOKENS or check the model.',
                metadata: { usageCalls: output.usage.length },
                tailoredResumeJson: output.tailoredResume ?? null,
                coverLetter: output.coverLetter ?? null,
                jdText: job.jdText ?? output.jdText ?? null,
              },
            }),
          ]);

          completedCount += 1;
          send({ type: 'progress', index: completedCount, total, jobId: job.jobId, url: job.url });
          send({
            type: 'job',
            jobId: job.jobId,
            url: job.url,
            tailoredResume: output.tailoredResume,
            coverLetter: output.coverLetter,
            atsScore: output.atsScore,
            originalAtsScore: output.originalAtsScore,
            exportFolderName: normalizeExportFolderName(job.exportFolderName) ?? undefined,
          });
        } catch (err: any) {
          const usage = err instanceof TailorGenerationError ? err.usage : [];
          await Promise.all([
            logUserAction(user.sub, UserActionType.TAILOR_SINGLE_RUN, 1, {
              resumeId,
              jobId: job.jobId,
              url: job.url,
              success: false,
              error: err?.message || 'Tailoring failed',
            }),
            logUserAction(user.sub, UserActionType.RESUME_GENERATED, 1, {
              resumeId,
              jobId: job.jobId,
              url: job.url,
              success: false,
              hasResume: false,
              hasCoverLetter: false,
              error: err?.message || 'Tailoring failed',
            }),
            logAiUsage(user.sub, 'tailor.bundle', usage, {
              resumeId,
              jobId: job.jobId,
              url: job.url,
              success: false,
              hasResume: false,
              hasCoverLetter: false,
              error: err?.message || 'Tailoring failed',
            }),
            prisma.tailorHistory.create({
              data: {
                userId: user.sub,
                baseResumeId: resumeId,
                jobId: job.jobId,
                jobUrl: job.url,
                exportFolderName: normalizeExportFolderName(job.exportFolderName),
                status: TailorHistoryStatus.FAILED,
                hasResume: false,
                hasCoverLetter: false,
                error: err?.message || 'Tailoring failed',
              },
            }),
          ]);
          completedCount += 1;
          send({ type: 'progress', index: completedCount, total, jobId: job.jobId, url: job.url });
          send({
            type: 'job',
            jobId: job.jobId,
            url: job.url,
            error: err?.message || 'Tailoring failed',
            exportFolderName: normalizeExportFolderName(job.exportFolderName) ?? undefined,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

    if (!aborted) {
      try {
        await pruneTailorHistoryForUser(user.sub);
      } catch {
        // ignore
      }
      send({ type: 'done', total: completedCount });
    }
    raw.end();
    } finally {
      tailorStreamCancelRequested.delete(user.sub);
    }
  });

  app.post('/tailor/cancel', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    tailorStreamCancelRequested.add(user.sub);
    return reply.send({ ok: true });
  });

  app.post<{
    Body: {
      resumeId: string;
      jobs: BatchJob[];
      customPrompt?: string;
      aiProvider?: AiProvider;
      experienceUpdateCount?: ExperienceUpdateCount;
    };
  }>('/tailor/batch', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const userId = user.sub;

    const { resumeId, jobs } = request.body ?? {};
    const batchCustomPrompt = optionalCustomPromptFromBody(request.body);
    const canUsePremiumFeatures = await userHasPremiumGenerateFeatures(userId, user.email);
    const aiProvider = canUsePremiumFeatures
      ? normalizeProvider(request.body?.aiProvider)
      : 'OPENAI';
    const experienceUpdateCount = canUsePremiumFeatures
      ? experienceUpdateCountFromBody(request.body)
      : 1;
    if (!resumeId || !Array.isArray(jobs) || jobs.length === 0) {
      return reply.status(400).send({
        error: 'resumeId and non-empty jobs array are required',
      });
    }
    if (jobs.length > BATCH_CONCURRENCY) {
      return reply.status(400).send({
        error: `You can tailor up to ${BATCH_CONCURRENCY} jobs per batch request.`,
      });
    }

    if (!(await hasAiClientForProvider(aiProvider))) {
      return reply.status(500).send({
        error:
          aiProvider === 'DEEPSEEK'
            ? 'DeepSeek API key is not configured for tailoring'
            : 'OpenAI API key is not configured for tailoring',
      });
    }

    const billingConfig = await getBillingConfigDto();
    const isRateMode = billingConfig.pricingMode === 'RATE';
    const isAdminUser = isAdminEmail(user.email);

    if (!isAdminUser) {
      const balance = await getUserBalance(userId);
      const requiredUsd = jobs.length * MIN_BALANCE_PER_TAILOR_USD;
      if (balance < requiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${requiredUsd.toFixed(2)} (${jobs.length} × $${MIN_BALANCE_PER_TAILOR_USD.toFixed(2)}-max estimated cost per generate). Current balance: $${balance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd,
          balanceUsd: balance,
          requestedCount: jobs.length,
        });
      }

      if (!isRateMode) {
        try {
          await debitUserCredits({
            userId,
            action: CreditActionType.RESUME_TAILOR,
            units: jobs.length,
            aiProvider,
            reference: `tailor.batch:${Date.now()}`,
            metadata: {
              requestedCount: jobs.length,
              aiProvider,
            },
          });
        } catch (err) {
          if (err instanceof BillingError) {
            return reply.status(err.statusCode).send({
              error: err.message,
              code: err.code,
            });
          }
          return reply.status(500).send({
            error: 'Failed to charge for tailor',
            code: 'BILLING_DEBIT_FAILED',
          });
        }
      }
    }

    const [resume, planUser] = await Promise.all([
      prisma.resume.findFirst({
        where: { id: resumeId, userId: user.sub },
      }),
      prisma.user.findUnique({
        where: { id: user.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!resume) {
      return reply.status(404).send({ error: 'Base resume not found' });
    }
    try {
      await assertResumeNotPlanLocked({
        userId: user.sub,
        email: user.email,
        plan: planUser?.subscriptionPlan,
        resumeId,
      });
    } catch (e) {
      if (e instanceof BillingError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }

    const baseResumeText =
      typeof resume.document === 'string'
        ? resume.document
        : JSON.stringify(resume.document ?? {}, null, 2);

    const results: BatchResult[] = new Array(jobs.length);
    let cursor = 0;

    await logUserAction(userId, UserActionType.TAILOR_BATCH_RUN, 1, {
      resumeId,
      jobCount: jobs.length,
    });

    async function processOne(job: BatchJob): Promise<BatchResult> {
      if (!job.jdText?.trim()) {
        await prisma.tailorHistory.create({
          data: {
            userId: userId,
            baseResumeId: resumeId,
            jobId: job.jobId,
            jobUrl: job.url,
            exportFolderName: normalizeExportFolderName(job.exportFolderName),
            status: TailorHistoryStatus.FAILED,
            hasResume: false,
            hasCoverLetter: false,
            error: 'Missing jdText for job',
          },
        });
        return {
          jobId: job.jobId,
          url: job.url,
          error: 'Missing jdText for job',
        };
      }

      try {
        const output = await generateBundleWithAtsTarget(
          job.jdText,
          baseResumeText,
          batchCustomPrompt,
          aiProvider,
          experienceUpdateCount,
        );
        const hasResume = Boolean(output.tailoredResume);
        const hasCoverLetter = Boolean(output.coverLetter);
        const success = hasResume && hasCoverLetter;

        if (isRateMode && !isAdminUser) {
          const usageSumUsd = output.usage.reduce((s, u) => s + u.totalCostUsd, 0);
          try {
            await debitUserCredits({
              userId,
              action: CreditActionType.RESUME_TAILOR,
              units: 1,
              baseAiCostPerUnitUsd: usageSumUsd,
              aiProvider,
              reference: `tailor.batch.job:${job.jobId}`,
              metadata: { jobId: job.jobId, url: job.url, aiProvider },
            });
          } catch (chargeErr: any) {
            if (chargeErr instanceof BillingError) {
              await prisma.tailorHistory.create({
                data: {
                  userId,
                  baseResumeId: resumeId,
                  jobId: job.jobId,
                  jobUrl: job.url,
                  exportFolderName: normalizeExportFolderName(job.exportFolderName),
                  status: TailorHistoryStatus.FAILED,
                  hasResume: false,
                  hasCoverLetter: false,
                  error: chargeErr.message,
                },
              });
              return {
                jobId: job.jobId,
                url: job.url,
                error: chargeErr.message,
              };
            }
            throw chargeErr;
          }
        }

        // Recharge user (already done above for FIXED or per-job for RATE), save updated results, add to tailoring count/history.
        await Promise.all([
          logUserAction(userId, UserActionType.RESUME_GENERATED, 1, {
            resumeId,
            jobId: job.jobId,
            url: job.url,
            atsScore: output.atsScore,
            success,
            hasResume,
            hasCoverLetter,
          }),
          logAiUsage(userId, 'tailor.bundle', output.usage, {
            resumeId,
            jobId: job.jobId,
            url: job.url,
            success,
            hasResume,
            hasCoverLetter,
          }),
          prisma.tailorHistory.create({
            data: {
              userId,
              baseResumeId: resumeId,
              jobId: job.jobId,
              jobUrl: job.url,
              exportFolderName: normalizeExportFolderName(job.exportFolderName),
              status: success ? TailorHistoryStatus.SUCCESS : TailorHistoryStatus.FAILED,
              atsScore: output.atsScore ?? undefined,
              hasResume,
              hasCoverLetter,
              error: success
                ? null
                : 'Tailoring ran, but the model returned no resume patch (empty tailoredResume). Try again; if it persists, raise TAILOR_MAX_OUTPUT_TOKENS or check the model.',
              metadata: {
                usageCalls: output.usage.length,
              },
              tailoredResumeJson: output.tailoredResume ?? null,
              coverLetter: output.coverLetter ?? null,
              jdText: job.jdText ?? output.jdText ?? null,
            },
          }),
        ]);

        return {
          jobId: job.jobId,
          url: job.url,
          tailoredResume: output.tailoredResume,
          coverLetter: output.coverLetter,
          jdText: output.jdText,
          atsScore: output.atsScore,
          originalAtsScore: output.originalAtsScore,
        };
      } catch (err: any) {
        const usage = err instanceof TailorGenerationError ? err.usage : [];
        await Promise.all([
          logUserAction(userId, UserActionType.RESUME_GENERATED, 1, {
            resumeId,
            jobId: job.jobId,
            url: job.url,
            success: false,
            hasResume: false,
            hasCoverLetter: false,
            error: err?.message || 'Tailoring failed',
          }),
          logAiUsage(userId, 'tailor.bundle', usage, {
            resumeId,
            jobId: job.jobId,
            url: job.url,
            success: false,
            hasResume: false,
            hasCoverLetter: false,
            error: err?.message || 'Tailoring failed',
          }),
          prisma.tailorHistory.create({
            data: {
              userId,
              baseResumeId: resumeId,
              jobId: job.jobId,
              jobUrl: job.url,
              exportFolderName: normalizeExportFolderName(job.exportFolderName),
              status: TailorHistoryStatus.FAILED,
              hasResume: false,
              hasCoverLetter: false,
              error: err?.message || 'Tailoring failed',
            },
          }),
        ]);
        return {
          jobId: job.jobId,
          url: job.url,
          error: err?.message || 'Tailoring failed',
        };
      }
    }

    async function worker() {
      while (true) {
        const idx = cursor++;
        if (idx >= jobs.length) return;
        results[idx] = await processOne(jobs[idx]);
      }
    }

    const workerCount = Math.min(BATCH_CONCURRENCY, jobs.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    try {
      await pruneTailorHistoryForUser(userId);
    } catch {
      // ignore history maintenance failures
    }

    return reply.send({ results });
  });

  app.post<{
    Body: {
      resumeId: string;
      job: BatchJob;
      customPrompt?: string;
      aiProvider?: AiProvider;
      experienceUpdateCount?: ExperienceUpdateCount;
    };
  }>('/tailor/single', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const { resumeId, job } = request.body ?? {};
    const singleCustomPrompt = optionalCustomPromptFromBody(request.body);
    const canUsePremiumFeatures = await userHasPremiumGenerateFeatures(user.sub, user.email);
    const aiProvider = canUsePremiumFeatures
      ? normalizeProvider(request.body?.aiProvider)
      : 'OPENAI';
    const experienceUpdateCount = canUsePremiumFeatures
      ? experienceUpdateCountFromBody(request.body)
      : 1;
    if (!resumeId || !job || !job.jdText?.trim()) {
      return reply
        .status(400)
        .send({ error: 'resumeId and job with jdText are required' });
    }

    if (!(await hasAiClientForProvider(aiProvider))) {
      return reply.status(500).send({
        error:
          aiProvider === 'DEEPSEEK'
            ? 'DeepSeek API key is not configured for tailoring'
            : 'OpenAI API key is not configured for tailoring',
      });
    }

    const singleBillingConfig = await getBillingConfigDto();
    const singleIsRateMode = singleBillingConfig.pricingMode === 'RATE';

    if (!isAdminEmail(user.email)) {
      const singleBalance = await getUserBalance(user.sub);
      const singleRequiredUsd = 1 * MIN_BALANCE_PER_TAILOR_USD;
      if (singleBalance < singleRequiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${singleRequiredUsd.toFixed(2)} -max estimated cost per generate. Current balance: $${singleBalance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd: singleRequiredUsd,
          balanceUsd: singleBalance,
          requestedCount: 1,
        });
      }

      if (!singleIsRateMode) {
        try {
          await debitUserCredits({
            userId: user.sub,
            action: CreditActionType.RESUME_TAILOR,
            units: 1,
            aiProvider,
            reference: `tailor.single:${job.jobId || Date.now()}`,
            metadata: {
              jobId: job.jobId,
              url: job.url,
              aiProvider,
            },
          });
        } catch (err) {
          if (err instanceof BillingError) {
            return reply.status(err.statusCode).send({
              error: err.message,
              code: err.code,
            });
          }
          return reply.status(500).send({
            error: 'Failed to charge for tailor',
            code: 'BILLING_DEBIT_FAILED',
          });
        }
      }
    }

    const [resume, singlePlanUser] = await Promise.all([
      prisma.resume.findFirst({
        where: { id: resumeId, userId: user.sub },
      }),
      prisma.user.findUnique({
        where: { id: user.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!resume) {
      return reply.status(404).send({ error: 'Base resume not found' });
    }
    try {
      await assertResumeNotPlanLocked({
        userId: user.sub,
        email: user.email,
        plan: singlePlanUser?.subscriptionPlan,
        resumeId,
      });
    } catch (e) {
      if (e instanceof BillingError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }

    const baseResumeText =
      typeof resume.document === 'string'
        ? resume.document
        : JSON.stringify(resume.document ?? {}, null, 2);

    try {
      const output = await generateBundleWithAtsTarget(
        job.jdText,
        baseResumeText,
        singleCustomPrompt,
        aiProvider,
        experienceUpdateCount,
      );
      const hasResume = Boolean(output.tailoredResume);
      const hasCoverLetter = Boolean(output.coverLetter);
      const success = hasResume && hasCoverLetter;

      if (singleIsRateMode && !isAdminEmail(user.email)) {
        const usageSumUsd = output.usage.reduce((s, u) => s + u.totalCostUsd, 0);
        try {
          await debitUserCredits({
            userId: user.sub,
            action: CreditActionType.RESUME_TAILOR,
            units: 1,
            baseAiCostPerUnitUsd: usageSumUsd,
            aiProvider,
            reference: `tailor.single:${job.jobId || Date.now()}`,
            metadata: { jobId: job.jobId, url: job.url, aiProvider },
          });
        } catch (chargeErr: any) {
          if (chargeErr instanceof BillingError) {
            return reply.status(chargeErr.statusCode).send({
              error: chargeErr.message,
              code: chargeErr.code,
            });
          }
          throw chargeErr;
        }
      }

      // Recharge already done above; save updated result and add to tailoring count/history.
      await Promise.all([
        logUserAction(user.sub, UserActionType.TAILOR_SINGLE_RUN, 1, {
          resumeId,
          jobId: job.jobId,
          url: job.url,
        }),
        logUserAction(user.sub, UserActionType.RESUME_GENERATED, 1, {
          resumeId,
          jobId: job.jobId,
          url: job.url,
          atsScore: output.atsScore,
          success,
          hasResume,
          hasCoverLetter,
        }),
        logAiUsage(user.sub, 'tailor.bundle', output.usage, {
          resumeId,
          jobId: job.jobId,
          url: job.url,
          success,
          hasResume,
          hasCoverLetter,
        }),
        prisma.tailorHistory.create({
          data: {
            userId: user.sub,
            baseResumeId: resumeId,
            jobId: job.jobId,
            jobUrl: job.url,
            exportFolderName: normalizeExportFolderName(job.exportFolderName),
            status: success ? TailorHistoryStatus.SUCCESS : TailorHistoryStatus.FAILED,
            atsScore: output.atsScore ?? undefined,
            hasResume,
            hasCoverLetter,
            error: success
              ? null
              : 'Tailoring ran, but the model returned no resume patch (empty tailoredResume). Try again; if it persists, raise TAILOR_MAX_OUTPUT_TOKENS or check the model.',
            metadata: {
              usageCalls: output.usage.length,
            },
            tailoredResumeJson: output.tailoredResume ?? null,
            coverLetter: output.coverLetter ?? null,
            jdText: job.jdText ?? output.jdText ?? null,
          },
        }),
      ]);

      try {
        await pruneTailorHistoryForUser(user.sub);
      } catch {
        // ignore history maintenance failures
      }

      return reply.send({
        jobId: job.jobId,
        url: job.url,
        tailoredResume: output.tailoredResume,
        coverLetter: output.coverLetter,
        jdText: output.jdText,
        atsScore: output.atsScore,
        originalAtsScore: output.originalAtsScore,
        exportFolderName: normalizeExportFolderName(job.exportFolderName),
      });
    } catch (err: any) {
      const usage = err instanceof TailorGenerationError ? err.usage : [];
      await Promise.all([
        logUserAction(user.sub, UserActionType.TAILOR_SINGLE_RUN, 1, {
          resumeId,
          jobId: job.jobId,
          url: job.url,
          success: false,
          error: err?.message || 'Tailoring failed',
        }),
        logUserAction(user.sub, UserActionType.RESUME_GENERATED, 1, {
          resumeId,
          jobId: job.jobId,
          url: job.url,
          success: false,
          hasResume: false,
          hasCoverLetter: false,
          error: err?.message || 'Tailoring failed',
        }),
        logAiUsage(user.sub, 'tailor.bundle', usage, {
          resumeId,
          jobId: job.jobId,
          url: job.url,
          success: false,
          hasResume: false,
          hasCoverLetter: false,
          error: err?.message || 'Tailoring failed',
        }),
        prisma.tailorHistory.create({
          data: {
            userId: user.sub,
            baseResumeId: resumeId,
            jobId: job.jobId,
            jobUrl: job.url,
            exportFolderName: normalizeExportFolderName(job.exportFolderName),
            status: TailorHistoryStatus.FAILED,
            hasResume: false,
            hasCoverLetter: false,
            error: err?.message || 'Tailoring failed',
          },
        }),
      ]);
      try {
        await pruneTailorHistoryForUser(user.sub);
      } catch {
        // ignore history maintenance failures
      }
      return reply.status(502).send({
        error: err?.message || 'Tailoring failed',
      });
    }
  });

  app.post<{
    Body: TailoredExportBody;
  }>('/tailor/docx', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const resolved = await resolveTailoredExportPayload(user.sub, request.body ?? {});
    if (!resolved.ok) {
      return reply.status(resolved.status).send({ error: resolved.error });
    }
    const { resumeId, tailoredResume } = resolved;

    const [baseResume, docxPlanUser] = await Promise.all([
      prisma.resume.findFirst({
        where: { id: resumeId, userId: user.sub },
        include: {
          template: { select: { name: true } },
        },
      }),
      prisma.user.findUnique({
        where: { id: user.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!baseResume) {
      return reply.status(404).send({ error: 'Base resume not found' });
    }
    try {
      await assertResumeNotPlanLocked({
        userId: user.sub,
        email: user.email,
        plan: docxPlanUser?.subscriptionPlan,
        resumeId,
      });
    } catch (e) {
      if (e instanceof BillingError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }

    let parsedDoc: unknown;
    try {
      parsedDoc = JSON.parse(tailoredResume);
    } catch {
      return reply.status(400).send({ error: 'tailoredResume must be valid JSON' });
    }

    const baseDocRaw =
      typeof baseResume.document === 'string'
        ? (() => {
            try {
              return JSON.parse(baseResume.document);
            } catch {
              return baseResume.document;
            }
          })()
        : baseResume.document;

    const mergedResume = {
      ...baseResume,
      document: mergeResumeDocumentOrPatch(baseDocRaw, parsedDoc) as any,
    };
    const bytes = await generateResumeDocx(mergedResume);

    reply
      .header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
      .header('Content-Disposition', `attachment; filename="tailored-${baseResume.id}.docx"`)
      .send(Buffer.from(bytes));
  });

  app.post<{
    Body: TailoredExportBody;
  }>('/tailor/pdf', async (_request, reply) => {
    return reply.status(410).send({
      error:
        'Server-side PDF export is disabled. Use the in-app Download PDF (browser) from Job links or History.',
    });
  });

  app.post<{
    Body: { coverLetter?: string; tailorHistoryId?: string };
  }>('/tailor/cover-letter/docx', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const tid = typeof request.body?.tailorHistoryId === 'string' ? request.body.tailorHistoryId.trim() : '';
    let coverLetter = String(request.body?.coverLetter ?? '').trim();
    if (tid) {
      const h = await prisma.tailorHistory.findFirst({
        where: { id: tid, userId: user.sub },
        select: { coverLetter: true },
      });
      if (!h) {
        return reply.status(404).send({ error: 'History record not found' });
      }
      coverLetter = (h.coverLetter ?? '').trim();
    }
    if (!coverLetter) {
      return reply.status(400).send({ error: 'coverLetter is required, or tailorHistoryId with a saved cover letter' });
    }
    const bytes = await generateCoverLetterDocx(coverLetter);
    reply
      .header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
      .header('Content-Disposition', 'attachment; filename="cover-letter.docx"')
      .send(Buffer.from(bytes));
  });

  app.get<{
    Querystring: { page?: string; pageSize?: string; windowHours?: string };
  }>('/tailor/history', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const page = Math.max(1, Number(request.query?.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize ?? 20) || 20));
    const windowHoursRaw = Number(request.query?.windowHours ?? 0);
    const windowHours = Number.isFinite(windowHoursRaw) ? windowHoursRaw : 0;
    const createdAfter =
      windowHours > 0
        ? new Date(Date.now() - windowHours * 60 * 60 * 1000)
        : undefined;
    const where = {
      userId: user.sub,
      ...(createdAfter ? { createdAt: { gte: createdAfter } } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.tailorHistory.count({ where }),
      prisma.tailorHistory.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          baseResume: { select: { id: true, name: true } },
        },
      }),
    ]);
    return reply.send({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items: rows,
    });
  });

  /** Latest successful tailor snapshot per normalized job URL for a specific base resume (multi-resume profiles). */
  app.post<{
    Body: { urls?: string[]; baseResumeId?: string };
  }>('/tailor/history/latest-for-urls', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const raw = Array.isArray(request.body?.urls) ? request.body.urls : [];
    const urls = raw
      .map((u) => String(u ?? '').trim())
      .filter(Boolean)
      .slice(0, MAX_BATCH_SIZE);
    if (!urls.length) {
      return reply.status(400).send({ error: 'urls array is required' });
    }
    const baseResumeId = String(request.body?.baseResumeId ?? '').trim();
    if (!baseResumeId) {
      return reply.status(400).send({ error: 'baseResumeId is required' });
    }
    const [owned, latestPlanUser] = await Promise.all([
      prisma.resume.findFirst({
        where: { id: baseResumeId, userId: user.sub },
        select: { id: true, name: true },
      }),
      prisma.user.findUnique({
        where: { id: user.sub },
        select: { subscriptionPlan: true },
      }),
    ]);
    if (!owned) {
      return reply.status(404).send({ error: 'Base resume not found' });
    }
    try {
      await assertResumeNotPlanLocked({
        userId: user.sub,
        email: user.email,
        plan: latestPlanUser?.subscriptionPlan,
        resumeId: baseResumeId,
      });
    } catch (e) {
      if (e instanceof BillingError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }
    const normalized = [...new Set(urls.map(normalizeTailorJobUrl))].filter(Boolean);
    const want = new Set(normalized);
    /** Raw + normalized forms help `jobUrl IN (...)` hit the DB index without scanning thousands of rows. */
    const candidateUrls = [...new Set(urls.flatMap((u) => [u, normalizeTailorJobUrl(u)]))].filter(Boolean);

    const baseWhere = {
      userId: user.sub,
      baseResumeId,
      status: TailorHistoryStatus.SUCCESS,
      hasResume: true,
      jobUrl: { not: null },
    } as const;

    const fastRows = await prisma.tailorHistory.findMany({
      where: {
        ...baseWhere,
        jobUrl: { in: candidateUrls },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(15_000, Math.max(400, candidateUrls.length * 60)),
    });
    type Row = (typeof fastRows)[number];
    const best = new Map<string, Row>();

    const consider = (rows: Row[]) => {
      for (const r of rows) {
        const key = normalizeTailorJobUrl(r.jobUrl ?? '');
        if (!key || !want.has(key) || best.has(key)) continue;
        best.set(key, r);
      }
    };

    consider(fastRows);

    if (normalized.some((u) => !best.has(u))) {
      const legacyRows = await prisma.tailorHistory.findMany({
        where: baseWhere,
        orderBy: { createdAt: 'desc' },
        take: 5000,
      });
      consider(legacyRows);
    }

    const items = normalized
      .map((u) => {
        const row = best.get(u);
        if (!row?.tailoredResumeJson?.trim()) return null;
        return {
          jobUrl: u,
          baseResumeId,
          baseResumeName: owned.name ?? 'Untitled resume',
          tailoredResumeJson: row.tailoredResumeJson,
          coverLetter: row.coverLetter,
          atsScore: row.atsScore,
          exportFolderName: row.exportFolderName,
          hasCoverLetter: row.hasCoverLetter,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x != null);
    return reply.send({ items, baseResumeId, baseResumeName: owned.name ?? 'Untitled resume' });
  });

  app.post<{
    Body: { ids: string[] };
  }>('/tailor/history/delete', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const ids = Array.isArray(request.body?.ids) ? (request.body.ids as string[]).filter(Boolean) : [];
    if (ids.length === 0) {
      return reply.status(400).send({ error: 'ids array is required' });
    }
    const result = await prisma.tailorHistory.deleteMany({
      where: { id: { in: ids }, userId: user.sub },
    });
    return reply.send({ deleted: result.count });
  });
}

