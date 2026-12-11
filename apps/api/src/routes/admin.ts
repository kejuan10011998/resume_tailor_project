import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { Prisma, prisma, SubscriptionPlan, UserActionType } from 'database';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import {
  BillingError,
  adminDebitUser,
  adminSetBalance,
  getBillingConfigDto,
} from '../services/billing.js';
import {
  listDepositsAdmin,
  confirmDepositByAdmin,
  verifyDepositByTxHashAdmin,
  DepositError,
} from '../services/deposit.js';
import { generateResumeDocx } from '../services/exportDocx.js';
import {
  submitPreResumeJob,
  getPreResumeJob,
  documentFromAfterQueryResult,
  ensureTemplateSectionsForDocument,
  formatHumanizationSummary,
  detectAiText,
  PreResumeAgentError,
} from '../lib/preResumeAgent.js';
import { logUserAction } from '../services/telemetry.js';

const SALT_ROUNDS = 10;
const DEFAULT_ADMIN_PASSWORD = '12345678';

function toNumber(value: Prisma.Decimal | null | undefined): number {
  if (!value) return 0;
  return Number(value.toString());
}

function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function parseDate(value: string | undefined): Date | null {
  if (!value?.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function buildDateWhere(from: string | undefined, to: string | undefined): Prisma.DateTimeFilter | undefined {
  const fromDate = parseDate(from);
  const toDate = parseDate(to);
  if (!fromDate && !toDate) return undefined;
  return {
    ...(fromDate ? { gte: fromDate } : {}),
    ...(toDate ? { lte: toDate } : {}),
  };
}

function csvEscape(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

export default async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);
  app.addHook('preHandler', requireAdmin);

  app.get<{
    Querystring: { from?: string; to?: string };
  }>('/admin/dashboard', async (request, reply) => {
    try {
      const dateWhere = buildDateWhere(request.query?.from, request.query?.to);
      const todayStart = startOfUtcDay();
      const fromDate = parseDate(request.query?.from);
      const toDate = parseDate(request.query?.to);
      // Build WHERE fragment without Prisma.sql.join (not available in all Prisma versions)
      const jdDateWhere =
        fromDate && toDate
          ? Prisma.sql`updated_at >= ${fromDate} AND updated_at <= ${toDate}`
          : fromDate
            ? Prisma.sql`updated_at >= ${fromDate}`
            : toDate
              ? Prisma.sql`updated_at <= ${toDate}`
              : Prisma.sql`1 = 1`;

      const [
        totalUsers,
        totalResumes,
        totalParsed,
        totalGenerated,
        totalCost,
        dailyParsed,
        dailyGenerated,
        dailyCost,
        totalIncomeAgg,
        totalOutcomeAgg,
        jdsByStatusRows,
      ] =
        await Promise.all([
          prisma.user.count(),
          prisma.resume.count(),
          prisma.parsedJobCache.count({
            where: dateWhere ? { updatedAt: dateWhere } : undefined,
          }),
          prisma.userActionLog.aggregate({
            where: {
              action: UserActionType.RESUME_GENERATED,
              ...(dateWhere ? { createdAt: dateWhere } : {}),
            },
            _sum: { count: true },
          }),
          prisma.aiRequestLog.aggregate({
            where: dateWhere ? { createdAt: dateWhere } : undefined,
            _sum: { totalCostUsd: true },
          }),
          prisma.parsedJobCache.count({
            where: { updatedAt: { gte: todayStart } },
          }),
          prisma.userActionLog.aggregate({
            where: { action: UserActionType.RESUME_GENERATED, createdAt: { gte: todayStart } },
            _sum: { count: true },
          }),
          prisma.aiRequestLog.aggregate({
            where: { createdAt: { gte: todayStart } },
            _sum: { totalCostUsd: true },
          }),
          prisma.creditLedger.aggregate({
            where: { entryType: 'CREDIT', actionType: 'TOPUP' },
            _sum: { amountUsd: true },
          }),
          prisma.creditLedger.aggregate({
            where: {
              entryType: 'DEBIT',
              actionType: { in: ['JD_PARSE', 'RESUME_TAILOR'] },
            },
            _sum: { amountUsd: true },
          }),
          prisma.$queryRaw<Array<{ status: string; count: bigint }>>`
            SELECT
              CASE
                WHEN (payload->>'closed') = 'true' THEN 'closed'
                WHEN COALESCE(TRIM(COALESCE(payload->>'descriptionText', '')), '') <> '' THEN 'parsed'
                ELSE 'error'
              END AS status,
              COUNT(*)::bigint AS count
            FROM parsed_job_caches
            WHERE ${jdDateWhere}
            GROUP BY 1
          `,
        ]);

      const totalIncome = toNumber(totalIncomeAgg._sum.amountUsd);
      const totalOutcome = toNumber(totalOutcomeAgg._sum.amountUsd);
      const profit = totalIncome - totalOutcome;

      const jdsByStatus = { parsed: 0, closed: 0, error: 0 };
      for (const row of jdsByStatusRows) {
        const key = row.status as keyof typeof jdsByStatus;
        if (key in jdsByStatus) jdsByStatus[key] = Number(row.count ?? 0);
      }

    return reply.send({
      totals: {
        users: totalUsers,
        resumes: totalResumes,
        parsedJds: totalParsed,
        generatedResumes: totalGenerated._sum.count ?? 0,
        spentCostUsd: toNumber(totalCost._sum.totalCostUsd),
        totalIncome,
        totalOutcome,
        profit,
      },
      today: {
        parsedJds: dailyParsed,
        generatedResumes: dailyGenerated._sum.count ?? 0,
        spentCostUsd: toNumber(dailyCost._sum.totalCostUsd),
      },
      jdsByStatus,
    });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[admin/dashboard]', err);
      return reply.status(500).send({ error: 'Failed to load admin dashboard', details: message });
    }
  });

  app.get<{
    Querystring: { groupBy?: 'day' | 'month'; from?: string; to?: string };
  }>('/admin/analytics/series', async (request, reply) => {
    try {
      const groupBy = request.query?.groupBy === 'month' ? 'month' : 'day';
      const fromDate = parseDate(request.query?.from);
      const toDate = parseDate(request.query?.to);
      const end = toDate ?? new Date();
      const start = fromDate ?? new Date(end.getTime() - (groupBy === 'month' ? 365 : 90) * 24 * 60 * 60 * 1000);

      type Row = { d: Date; value: Prisma.Decimal };
      const runDay = () =>
        Promise.all([
          prisma.$queryRaw<Row[]>`
            SELECT (created_at AT TIME ZONE 'UTC')::date AS d, SUM(amount_usd) AS value
            FROM credit_ledgers
            WHERE entry_type = 'CREDIT' AND action_type = 'TOPUP'
              AND created_at >= ${start} AND created_at <= ${end}
            GROUP BY 1 ORDER BY 1
          `,
          prisma.$queryRaw<Row[]>`
            SELECT (created_at AT TIME ZONE 'UTC')::date AS d, SUM(total_cost_usd) AS value
            FROM ai_request_logs
            WHERE created_at >= ${start} AND created_at <= ${end}
            GROUP BY 1 ORDER BY 1
          `,
          prisma.$queryRaw<Row[]>`
            SELECT (created_at AT TIME ZONE 'UTC')::date AS d, SUM(amount_usd) AS value
            FROM credit_ledgers
            WHERE entry_type = 'DEBIT' AND action_type IN ('JD_PARSE', 'RESUME_TAILOR')
              AND created_at >= ${start} AND created_at <= ${end}
            GROUP BY 1 ORDER BY 1
          `,
        ]);
      const runMonth = () =>
        Promise.all([
          prisma.$queryRaw<Row[]>`
            SELECT (date_trunc('month', created_at AT TIME ZONE 'UTC'))::date AS d, SUM(amount_usd) AS value
            FROM credit_ledgers
            WHERE entry_type = 'CREDIT' AND action_type = 'TOPUP'
              AND created_at >= ${start} AND created_at <= ${end}
            GROUP BY 1 ORDER BY 1
          `,
          prisma.$queryRaw<Row[]>`
            SELECT (date_trunc('month', created_at AT TIME ZONE 'UTC'))::date AS d, SUM(total_cost_usd) AS value
            FROM ai_request_logs
            WHERE created_at >= ${start} AND created_at <= ${end}
            GROUP BY 1 ORDER BY 1
          `,
          prisma.$queryRaw<Row[]>`
            SELECT (date_trunc('month', created_at AT TIME ZONE 'UTC'))::date AS d, SUM(amount_usd) AS value
            FROM credit_ledgers
            WHERE entry_type = 'DEBIT' AND action_type IN ('JD_PARSE', 'RESUME_TAILOR')
              AND created_at >= ${start} AND created_at <= ${end}
            GROUP BY 1 ORDER BY 1
          `,
        ]);

      const [incomeRows, outcomeRows, spentRows] = groupBy === 'month' ? await runMonth() : await runDay();

      const toNum = (v: Prisma.Decimal | null) => (v ? Number(v.toString()) : 0);
      const byKey = new Map<string, { income: number; outcome: number; spentPlan: number }>();
      const keyLen = groupBy === 'month' ? 7 : 10;
      const add = (rows: Row[], field: 'income' | 'outcome' | 'spentPlan') => {
        for (const r of rows) {
          const k = r.d instanceof Date ? r.d.toISOString().slice(0, keyLen) : String(r.d).slice(0, keyLen);
          const cur = byKey.get(k) ?? { income: 0, outcome: 0, spentPlan: 0 };
          cur[field] = toNum(r.value);
          byKey.set(k, cur);
        }
      };
      add(incomeRows, 'income');
      add(outcomeRows, 'outcome');
      add(spentRows, 'spentPlan');

      const sorted = Array.from(byKey.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      const series = sorted.map(([date, v]) => ({
        date,
        income: v.income,
        outcome: v.outcome,
        spentPlan: v.spentPlan,
        profit: v.income - v.outcome,
      }));

      return reply.send({ groupBy, series });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[admin/analytics/series]', err);
      return reply.status(500).send({ error: 'Failed to load analytics series', details: message });
    }
  });

  app.get('/admin/billing/config', async (_request, reply) => {
    const config = await getBillingConfigDto();
    return reply.send({ config });
  });

  app.patch<{
    Body: {
      chainId?: number;
      usdcTokenAddress?: string;
      paymentContractAddress?: string;
      aiProvider?: 'OPENAI' | 'DEEPSEEK';
      openaiApiKey?: string | null;
      deepseekApiKey?: string | null;
      pricingMode?: 'FIXED' | 'RATE';
      fixedJdParseUsd?: number;
      fixedResumeTailorUsd?: number;
      rateMultiplier?: number;
      deepseekRateMultiplier?: number;
      active?: boolean;
    };
  }>('/admin/billing/config', async (request, reply) => {
    const body = request.body ?? {};
    const current = await prisma.billingConfig.findUnique({ where: { id: 'default' } });
    const defaultChainId =
      Number(process.env.PAYMENT_CHAIN_ID ?? process.env.BASE_CHAIN_ID ?? 56) || 56;
    const defaultTokenAddress =
      process.env.PAYMENT_TOKEN_ADDRESS?.trim() ??
      process.env.USDC_TOKEN_ADDRESS?.trim() ??
      '';
    const cfg =
      current ??
      (await prisma.billingConfig.create({
        data: {
          id: 'default',
          chainId: defaultChainId,
          usdcTokenAddress: defaultTokenAddress,
          paymentContractAddress: process.env.PAYMENT_CONTRACT_ADDRESS?.trim() ?? '',
          active: false,
        },
      }));

    const next = await prisma.billingConfig.update({
      where: { id: cfg.id },
      data: {
        ...(body.chainId != null ? { chainId: Number(body.chainId) } : {}),
        ...(body.usdcTokenAddress != null
          ? { usdcTokenAddress: String(body.usdcTokenAddress).trim().toLowerCase() }
          : {}),
        ...(body.paymentContractAddress != null
          ? { paymentContractAddress: String(body.paymentContractAddress).trim().toLowerCase() }
          : {}),
        ...(body.aiProvider
          ? { aiProvider: body.aiProvider === 'DEEPSEEK' ? 'DEEPSEEK' : 'OPENAI' }
          : {}),
        ...(body.openaiApiKey !== undefined
          ? { openaiApiKey: String(body.openaiApiKey ?? '').trim() || null }
          : {}),
        ...(body.deepseekApiKey !== undefined
          ? { deepseekApiKey: String(body.deepseekApiKey ?? '').trim() || null }
          : {}),
        ...(body.pricingMode ? { pricingMode: body.pricingMode } : {}),
        ...(body.fixedJdParseUsd != null
          ? { fixedJdParseUsd: new Prisma.Decimal(Number(body.fixedJdParseUsd).toFixed(6)) }
          : {}),
        ...(body.fixedResumeTailorUsd != null
          ? { fixedResumeTailorUsd: new Prisma.Decimal(Number(body.fixedResumeTailorUsd).toFixed(6)) }
          : {}),
        ...(body.rateMultiplier != null
          ? { rateMultiplier: new Prisma.Decimal(Number(body.rateMultiplier).toFixed(4)) }
          : {}),
        ...(body.deepseekRateMultiplier != null
          ? {
              deepseekRateMultiplier: new Prisma.Decimal(
                Number(body.deepseekRateMultiplier).toFixed(4),
              ),
            }
          : {}),
        ...(body.active != null ? { active: Boolean(body.active) } : {}),
      },
    });

    return reply.send({
      config: {
        chainId: next.chainId,
        usdcTokenAddress: next.usdcTokenAddress,
        paymentContractAddress: next.paymentContractAddress,
        aiProvider: next.aiProvider === 'DEEPSEEK' ? 'DEEPSEEK' : 'OPENAI',
        hasOpenaiApiKey: Boolean(next.openaiApiKey?.trim()),
        hasDeepseekApiKey: Boolean(next.deepseekApiKey?.trim()),
        pricingMode: next.pricingMode,
        fixedJdParseUsd: toNumber(next.fixedJdParseUsd),
        fixedResumeTailorUsd: toNumber(next.fixedResumeTailorUsd),
        rateMultiplier: toNumber(next.rateMultiplier),
        deepseekRateMultiplier: toNumber(next.deepseekRateMultiplier),
        active: next.active,
      },
    });
  });

  /** Payment transactions and pending orders (from deposits). */
  app.get<{
    Querystring: { page?: string; pageSize?: string; status?: string; userId?: string };
  }>('/admin/billing/transactions', async (request, reply) => {
    const page = Math.max(1, Number(request.query?.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize ?? 20) || 20));
    const status = (request.query?.status as string)?.trim() || undefined;
    const userId = (request.query?.userId as string)?.trim() || undefined;
    const statusFilter =
      status && status !== 'all' && status !== 'pending_orders'
        ? (status as 'PENDING' | 'CONFIRMED' | 'FAILED')
        : undefined;

    const mapToTxItem = (d: Awaited<ReturnType<typeof listDepositsAdmin>>['items'][0]) => ({
      id: d.id,
      txHash: d.txHash ?? '',
      chainId: 56,
      fromAddress: '',
      toAddress: '',
      tokenAddress: '',
      amountToken: 0,
      amountUsd: d.amountUsd,
      status: d.status,
      confirmations: d.status === 'CONFIRMED' ? 1 : 0,
      createdAt: d.createdAt.toISOString(),
      user: d.user,
    });
    const mapToPendingOrder = (d: Awaited<ReturnType<typeof listDepositsAdmin>>['items'][0]) => ({
      id: d.id,
      orderId: 0,
      userId: d.userId,
      amountUsd: d.amountUsd,
      feeUsd: 0,
      encodedAmountUsdc: 0,
      status: d.status,
      expiryAt: d.createdAt.toISOString(),
      createdAt: d.createdAt.toISOString(),
      user: d.user,
    });

    if (statusFilter === 'PENDING' || statusFilter === 'FAILED') {
      const list = await listDepositsAdmin({ status: statusFilter, userId, page, pageSize });
      return reply.send({
        page: list.page,
        pageSize: list.pageSize,
        total: list.total,
        totalPages: list.totalPages,
        items: list.items.map(mapToTxItem),
        pendingOrders: [],
      });
    }

    const confirmedList = await listDepositsAdmin({
      status: 'CONFIRMED',
      userId,
      page,
      pageSize,
    });
    const pendingList =
      !statusFilter
        ? await listDepositsAdmin({ status: 'PENDING', userId, page: 1, pageSize: 100 })
        : { items: [] };

    return reply.send({
      page: confirmedList.page,
      pageSize: confirmedList.pageSize,
      total: confirmedList.total,
      totalPages: confirmedList.totalPages,
      items: confirmedList.items.map(mapToTxItem),
      pendingOrders: pendingList.items.map(mapToPendingOrder),
    });
  });

  app.get<{
    Querystring: { status?: string };
  }>('/admin/billing/pending-orders', async (request, reply) => {
    const { items } = await listDepositsAdmin({
      status: 'PENDING',
      pageSize: 200,
    });
    const pendingOrders = items.map((d) => ({
      id: d.id,
      orderId: 0,
      userId: d.userId,
      amountUsd: d.amountUsd,
      feeUsd: 0,
      encodedAmountUsdc: 0,
      status: d.status,
      expiryAt: d.createdAt.toISOString(),
      createdAt: d.createdAt.toISOString(),
      user: d.user,
    }));
    return reply.send({ items: pendingOrders });
  });

  app.post<{
    Body: { txHash: string };
  }>('/admin/billing/confirm-payment', async (request, reply) => {
    const txHash = (request.body?.txHash as string)?.trim();
    if (!txHash) {
      return reply.status(400).send({ error: 'txHash is required' });
    }
    try {
      const result = await verifyDepositByTxHashAdmin(txHash);
      return reply.send({
        ok: true,
        userEmail: result.userEmail,
        amountUsd: result.amount_usd,
        balanceUsd: result.balance_usd,
      });
    } catch (e) {
      if (e instanceof DepositError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }
  });

  app.post<{
    Body: { orderId: string };
  }>('/admin/billing/credit-order', async (request, reply) => {
    const orderId = (request.body?.orderId as string)?.trim();
    if (!orderId) {
      return reply.status(400).send({ error: 'orderId is required' });
    }
    try {
      const result = await confirmDepositByAdmin(orderId);
      return reply.send({
        ok: true,
        userEmail: result.userEmail,
        amountUsd: result.amount_usd,
        balanceUsd: result.balance_usd,
      });
    } catch (e) {
      if (e instanceof DepositError) {
        return reply.status(e.statusCode).send({ error: e.message, code: e.code });
      }
      throw e;
    }
  });

  const P2021 = 'P2021';
  async function deleteManyOrSkip(
    name: string,
    fn: () => Promise<{ count: number }>,
  ): Promise<{ count: number } | { skipped: string }> {
    try {
      return await fn();
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (code === P2021) return { skipped: name };
      throw e;
    }
  }

  app.post<{
    Body: { from_date?: string; to_date?: string };
  }>('/admin/history/delete-by-date', async (request, reply) => {
    const from = (request.body as { from_date?: string })?.from_date?.trim();
    const to = (request.body as { to_date?: string })?.to_date?.trim();
    if (!from && !to) {
      return reply.status(400).send({
        error: 'At least one of from_date or to_date is required (YYYY-MM-DD)',
      });
    }
    const fromDate = parseDate(from);
    const toDate = parseDate(to);
    if (!fromDate && !toDate) {
      return reply.status(400).send({
        error: 'Invalid from_date or to_date; use YYYY-MM-DD',
      });
    }
    const dateWhere = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    };
    const [tailorDeleted, parsedDeleted] = await Promise.all([
      prisma.tailorHistory.deleteMany({ where: { createdAt: dateWhere } }),
      prisma.parsedJobCache.deleteMany({ where: { updatedAt: dateWhere } }),
    ]);
    return reply.send({
      ok: true,
      deleted: {
        tailorHistory: tailorDeleted.count,
        parsedJobCache: parsedDeleted.count,
      },
    });
  });

  app.post('/admin/db/clear', async (_request, reply) => {
    const deleted = {
      tailorHistory: await deleteManyOrSkip('tailorHistory', () => prisma.tailorHistory.deleteMany({})),
      userActionLog: await deleteManyOrSkip('userActionLog', () => prisma.userActionLog.deleteMany({})),
      aiRequestLog: await deleteManyOrSkip('aiRequestLog', () => prisma.aiRequestLog.deleteMany({})),
      usageLog: await deleteManyOrSkip('usageLog', () => prisma.usageLog.deleteMany({})),
      parsedJobCache: await deleteManyOrSkip('parsedJobCache', () => prisma.parsedJobCache.deleteMany({})),
      creditLedger: await deleteManyOrSkip('creditLedger', () => prisma.creditLedger.deleteMany({})),
      paymentTx: await deleteManyOrSkip('paymentTx', () => prisma.paymentTx.deleteMany({})),
      userCreditBalance: await deleteManyOrSkip('userCreditBalance', () => prisma.userCreditBalance.deleteMany({})),
      topupOrder: await deleteManyOrSkip('topupOrder', () => prisma.topupOrder.deleteMany({})),
    };
    return reply.send({ ok: true, deleted });
  });

  app.get<{
    Querystring: {
      page?: string;
      pageSize?: string;
      q?: string;
      from?: string;
      to?: string;
      sortKey?: string;
      sortDir?: string;
    };
  }>('/admin/users', async (request, reply) => {
    const page = Math.max(1, Number(request.query?.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize ?? 20) || 20));
    const q = (request.query?.q ?? '').trim();
    const dateWhere = buildDateWhere(request.query?.from, request.query?.to);
    const fromDate = dateWhere?.gte instanceof Date ? dateWhere.gte : null;
    const toDate = dateWhere?.lte instanceof Date ? dateWhere.lte : null;

    const sortKeyRaw = String(request.query?.sortKey ?? '').trim().toLowerCase();
    const sortDirRaw = String(request.query?.sortDir ?? '').trim().toLowerCase();
    const sortDir = sortDirRaw === 'asc' ? 'asc' : 'desc';
    const sortKey = (
      [
        'user',
        'status',
        'plan',
        'topup',
        'balance',
        'spentplan',
        'parsedjds',
        'generated',
        'resumes',
        'spentapi',
      ] as const
    ).includes(sortKeyRaw as any)
      ? (sortKeyRaw as
          | 'user'
          | 'status'
          | 'plan'
          | 'topup'
          | 'balance'
          | 'spentplan'
          | 'parsedjds'
          | 'generated'
          | 'resumes'
          | 'spentapi')
      : 'user';

    const qLike = q ? `%${q}%` : null;

    const orderExpr =
      sortKey === 'status'
        ? Prisma.sql`(CASE WHEN u.banned_at IS NULL THEN 0 ELSE 1 END)`
        : sortKey === 'plan'
          ? Prisma.sql`u.subscription_plan`
          : sortKey === 'topup'
            ? Prisma.sql`total_topup_usd`
            : sortKey === 'balance'
              ? Prisma.sql`current_balance_usd`
              : sortKey === 'spentplan'
                ? Prisma.sql`spent_by_plan_usd`
                : sortKey === 'parsedjds'
                  ? Prisma.sql`parsed_jds`
                  : sortKey === 'generated'
                    ? Prisma.sql`generated_resumes`
                    : sortKey === 'resumes'
                      ? Prisma.sql`resume_count`
                      : sortKey === 'spentapi'
                        ? Prisma.sql`spent_cost_usd`
                        : Prisma.sql`LOWER(COALESCE(u.name, '')) || ' ' || LOWER(u.email)`;

    const orderDirSql = sortDir === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const offset = (page - 1) * pageSize;

    const whereSql = qLike
      ? Prisma.sql`WHERE (u.email ILIKE ${qLike} OR u.name ILIKE ${qLike})`
      : Prisma.sql``;

    const [totalRow, rows] = await Promise.all([
      prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint as total
        FROM users u
        ${whereSql}
      `),
      prisma.$queryRaw<Array<any>>(Prisma.sql`
        WITH base_users AS (
          SELECT u.id, u.email, u.name, u.subscription_plan, u.banned_at, u.important_client, u.created_at, u.updated_at
          FROM users u
          ${whereSql}
        ),
        parsed AS (
          SELECT user_id, COUNT(*)::int AS parsed_jds
          FROM parsed_job_caches
          WHERE user_id IN (SELECT id FROM base_users)
          ${fromDate ? Prisma.sql`AND updated_at >= ${fromDate}` : Prisma.sql``}
          ${toDate ? Prisma.sql`AND updated_at <= ${toDate}` : Prisma.sql``}
          GROUP BY user_id
        ),
        generated AS (
          SELECT user_id, COALESCE(SUM(count), 0)::int AS generated_resumes
          FROM user_action_logs
          WHERE user_id IN (SELECT id FROM base_users)
            AND action = ${UserActionType.RESUME_GENERATED}
          ${fromDate ? Prisma.sql`AND created_at >= ${fromDate}` : Prisma.sql``}
          ${toDate ? Prisma.sql`AND created_at <= ${toDate}` : Prisma.sql``}
          GROUP BY user_id
        ),
        costs AS (
          SELECT user_id, COALESCE(SUM(total_cost_usd), 0)::float8 AS spent_cost_usd
          FROM ai_request_logs
          WHERE user_id IN (SELECT id FROM base_users)
          ${fromDate ? Prisma.sql`AND created_at >= ${fromDate}` : Prisma.sql``}
          ${toDate ? Prisma.sql`AND created_at <= ${toDate}` : Prisma.sql``}
          GROUP BY user_id
        ),
        resumes AS (
          SELECT user_id, COUNT(*)::int AS resume_count
          FROM resumes
          WHERE user_id IN (SELECT id FROM base_users)
          ${fromDate ? Prisma.sql`AND created_at >= ${fromDate}` : Prisma.sql``}
          ${toDate ? Prisma.sql`AND created_at <= ${toDate}` : Prisma.sql``}
          GROUP BY user_id
        ),
        topup AS (
          SELECT user_id, COALESCE(SUM(amount_usd), 0)::float8 AS total_topup_usd
          FROM credit_ledgers
          WHERE user_id IN (SELECT id FROM base_users)
            AND entry_type = 'CREDIT'
            AND action_type = 'TOPUP'
          GROUP BY user_id
        ),
        debit AS (
          SELECT user_id, COALESCE(SUM(amount_usd), 0)::float8 AS spent_by_plan_usd
          FROM credit_ledgers
          WHERE user_id IN (SELECT id FROM base_users)
            AND entry_type = 'DEBIT'
          GROUP BY user_id
        ),
        balances AS (
          SELECT user_id, COALESCE(balance_usd, 0)::float8 AS current_balance_usd
          FROM user_credit_balances
          WHERE user_id IN (SELECT id FROM base_users)
        )
        SELECT
          u.id,
          u.email,
          u.name,
          u.subscription_plan,
          u.banned_at,
          u.important_client,
          u.created_at,
          u.updated_at,
          COALESCE(r.resume_count, 0) AS resume_count,
          COALESCE(p.parsed_jds, 0) AS parsed_jds,
          COALESCE(g.generated_resumes, 0) AS generated_resumes,
          COALESCE(c.spent_cost_usd, 0) AS spent_cost_usd,
          COALESCE(t.total_topup_usd, 0) AS total_topup_usd,
          COALESCE(b.current_balance_usd, 0) AS current_balance_usd,
          COALESCE(d.spent_by_plan_usd, 0) AS spent_by_plan_usd
        FROM base_users u
        LEFT JOIN resumes r ON r.user_id = u.id
        LEFT JOIN parsed p ON p.user_id = u.id
        LEFT JOIN generated g ON g.user_id = u.id
        LEFT JOIN costs c ON c.user_id = u.id
        LEFT JOIN topup t ON t.user_id = u.id
        LEFT JOIN debit d ON d.user_id = u.id
        LEFT JOIN balances b ON b.user_id = u.id
        ORDER BY ${orderExpr} ${orderDirSql}, u.created_at DESC
        LIMIT ${pageSize} OFFSET ${offset}
      `),
    ]);

    const total = totalRow?.[0]?.total != null ? Number(totalRow[0].total) : 0;

    return reply.send({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      users: rows.map((u: any) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        subscriptionPlan: u.subscription_plan,
        bannedAt: u.banned_at ? new Date(u.banned_at).toISOString() : null,
        importantClient: Boolean(u.important_client),
        createdAt: u.created_at,
        updatedAt: u.updated_at,
        stats: {
          resumes: Number(u.resume_count ?? 0),
          parsedJds: Number(u.parsed_jds ?? 0),
          generatedResumes: Number(u.generated_resumes ?? 0),
          spentCostUsd: Number(u.spent_cost_usd ?? 0),
          totalTopupUsd: Number(u.total_topup_usd ?? 0),
          currentBalanceUsd: Number(u.current_balance_usd ?? 0),
          spentByPlanUsd: Number(u.spent_by_plan_usd ?? 0),
        },
      })),
      sort: { key: sortKey, dir: sortDir },
    });
  });

  app.get<{ Params: { userId: string } }>('/admin/users/:userId/actions', async (request, reply) => {
    const userId = request.params.userId;
    const limit = Math.min(200, Math.max(1, Number((request.query as any)?.limit ?? 100) || 100));
    const dateWhere = buildDateWhere((request.query as any)?.from, (request.query as any)?.to);
    const actions = await prisma.userActionLog.findMany({
      where: { userId, ...(dateWhere ? { createdAt: dateWhere } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return reply.send({ actions });
  });

  app.get<{ Params: { userId: string } }>('/admin/users/:userId/resumes', async (request, reply) => {
    const userId = request.params.userId;
    const dateWhere = buildDateWhere((request.query as any)?.from, (request.query as any)?.to);
    const resumes = await prisma.resume.findMany({
      where: { userId, ...(dateWhere ? { createdAt: dateWhere } : {}) },
      include: { template: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return reply.send({
      resumes: resumes.map((r: any) => ({
        id: r.id,
        name: r.name,
        templateId: r.templateId,
        templateName: r.template?.name ?? 'Template',
        jobLink: r.jobLink,
        createdAt: r.createdAt,
      })),
    });
  });

  /** JSON for browser PDF (react-pdf); server no longer renders PDF bytes. */
  app.get<{ Params: { resumeId: string } }>('/admin/resumes/:resumeId/pdf-source', async (request, reply) => {
    const resumeId = request.params.resumeId;
    const resume = await prisma.resume.findUnique({
      where: { id: resumeId },
      include: { template: { select: { schema: true } } },
    });
    if (!resume) return reply.status(404).send({ error: 'Resume not found' });
    const schema =
      (resume.templateSnapshot as Prisma.JsonValue) ??
      (resume.template?.schema as Prisma.JsonValue) ??
      {};
    return reply.send({
      schema,
      document: resume.document ?? null,
    });
  });

  app.get<{ Params: { resumeId: string } }>('/admin/resumes/:resumeId/docx', async (request, reply) => {
    const resumeId = request.params.resumeId;
    const resume = await prisma.resume.findUnique({
      where: { id: resumeId },
      include: { template: { select: { name: true } } },
    });
    if (!resume) return reply.status(404).send({ error: 'Resume not found' });
    const bytes = await generateResumeDocx(resume as any);
    const name = (resume.name ?? resume.id).replace(/[^\w.-]/g, '_');
    reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .header('Content-Disposition', `attachment; filename="resume-${name}.docx"`)
      .send(Buffer.from(bytes));
  });

  app.get<{
    Querystring: {
      page?: string;
      pageSize?: string;
      q?: string;
      userId?: string;
      from?: string;
      to?: string;
    };
  }>('/admin/resumes', async (request, reply) => {
    const page = Math.max(1, Number(request.query?.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize ?? 20) || 20));
    const q = (request.query?.q ?? '').trim();
    const userId = request.query?.userId?.trim() || undefined;
    const dateWhere = buildDateWhere(request.query?.from, request.query?.to);

    const where: Prisma.ResumeWhereInput = {
      ...(userId ? { userId } : {}),
      ...(dateWhere ? { createdAt: dateWhere } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { jobLink: { contains: q, mode: 'insensitive' } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
              { user: { name: { contains: q, mode: 'insensitive' } } },
              { template: { name: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.resume.count({ where }),
      prisma.resume.findMany({
        where,
        include: {
          user: { select: { id: true, email: true, name: true } },
          template: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return reply.send({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      resumes: rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        createdAt: r.createdAt,
        jobLink: r.jobLink,
        user: r.user,
        template: r.template,
      })),
    });
  });

  app.get<{
    Querystring: {
      page?: string;
      pageSize?: string;
      userId?: string;
      action?: string;
      from?: string;
      to?: string;
    };
  }>('/admin/action-logs', async (request, reply) => {
    const page = Math.max(1, Number(request.query?.page ?? 1) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(request.query?.pageSize ?? 50) || 50));
    const userId = request.query?.userId?.trim() || undefined;
    const action = request.query?.action?.trim() || undefined;
    const dateWhere = buildDateWhere(request.query?.from, request.query?.to);

    const where: Prisma.UserActionLogWhereInput = {
      ...(userId ? { userId } : {}),
      ...(action ? { action: action as UserActionType } : {}),
      ...(dateWhere ? { createdAt: dateWhere } : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.userActionLog.count({ where }),
      prisma.userActionLog.findMany({
        where,
        include: {
          user: { select: { id: true, email: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return reply.send({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      actions: rows.map((a: any) => ({
        id: a.id,
        action: a.action,
        count: a.count,
        metadata: a.metadata,
        createdAt: a.createdAt,
        user: a.user,
      })),
    });
  });

  app.get<{
    Querystring: { from?: string; to?: string };
  }>('/admin/export/users.csv', async (request, reply) => {
    const dateWhere = buildDateWhere(request.query?.from, request.query?.to);
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
    const userIds = users.map((u: { id: string }) => u.id);
    const [
      jdParsedSums,
      generatedSums,
      aiCosts,
      resumeCounts,
      topupByUser,
      debitByUser,
      balances,
    ] = userIds.length
      ? await Promise.all([
          prisma.parsedJobCache.groupBy({
            by: ['userId'],
            where: {
              userId: { in: userIds },
              ...(dateWhere ? { updatedAt: dateWhere } : {}),
            },
            _count: { _all: true },
          }),
          prisma.userActionLog.groupBy({
            by: ['userId'],
            where: {
              userId: { in: userIds },
              action: UserActionType.RESUME_GENERATED,
              ...(dateWhere ? { createdAt: dateWhere } : {}),
            },
            _sum: { count: true },
          }),
          prisma.aiRequestLog.groupBy({
            by: ['userId'],
            where: { userId: { in: userIds }, ...(dateWhere ? { createdAt: dateWhere } : {}) },
            _sum: { totalCostUsd: true },
          }),
          prisma.resume.groupBy({
            by: ['userId'],
            where: { userId: { in: userIds }, ...(dateWhere ? { createdAt: dateWhere } : {}) },
            _count: { _all: true },
          }),
          prisma.creditLedger.groupBy({
            by: ['userId'],
            where: {
              userId: { in: userIds },
              entryType: 'CREDIT',
              actionType: 'TOPUP',
            },
            _sum: { amountUsd: true },
          }),
          prisma.creditLedger.groupBy({
            by: ['userId'],
            where: { userId: { in: userIds }, entryType: 'DEBIT' },
            _sum: { amountUsd: true },
          }),
          prisma.userCreditBalance.findMany({
            where: { userId: { in: userIds } },
            select: { userId: true, balanceUsd: true },
          }),
        ])
      : [[], [], [], [], [], [], []];

    const parsedByUser = new Map<string, number>(jdParsedSums.map((r: any) => [r.userId, r._count._all]));
    const generatedByUser = new Map<string, number>(generatedSums.map((r: any) => [r.userId, r._sum.count ?? 0]));
    const costByUser = new Map<string, number>(aiCosts.map((r: any) => [r.userId, toNumber(r._sum.totalCostUsd)]));
    const resumeCountByUser = new Map<string, number>(resumeCounts.map((r: any) => [r.userId, r._count._all]));
    const totalTopupByUser = new Map<string, number>(
      (topupByUser as Array<{ userId: string; _sum: { amountUsd: Prisma.Decimal | null } }>).map((r) => [
        r.userId,
        toNumber(r._sum.amountUsd),
      ]),
    );
    const spentByPlanByUser = new Map<string, number>(
      (debitByUser as Array<{ userId: string; _sum: { amountUsd: Prisma.Decimal | null } }>).map((r) => [
        r.userId,
        toNumber(r._sum.amountUsd),
      ]),
    );
    const balanceByUser = new Map<string, number>(
      (balances as Array<{ userId: string; balanceUsd: Prisma.Decimal }>).map((r) => [r.userId, toNumber(r.balanceUsd)]),
    );
    const csv = toCsv(
      [
        'user_id',
        'email',
        'name',
        'subscription_plan',
        'important_client',
        'created_at',
        'parsed_jds',
        'generated_resumes',
        'resumes_count',
        'spent_cost_usd',
        'spent_by_plan_usd',
        'balance_usd',
        'topup_usd',
      ],
      users.map((u: any) => [
        u.id,
        u.email,
        u.name ?? '',
        u.subscriptionPlan,
        u.importantClient ? 'true' : 'false',
        u.createdAt.toISOString(),
        parsedByUser.get(u.id) ?? 0,
        generatedByUser.get(u.id) ?? 0,
        resumeCountByUser.get(u.id) ?? 0,
        Number(costByUser.get(u.id) ?? 0).toFixed(6),
        Number(spentByPlanByUser.get(u.id) ?? 0).toFixed(6),
        Number(balanceByUser.get(u.id) ?? 0).toFixed(6),
        Number(totalTopupByUser.get(u.id) ?? 0).toFixed(6),
      ]),
    );
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="admin-users.csv"')
      .send(csv);
  });

  app.get<{
    Querystring: { from?: string; to?: string; userId?: string };
  }>('/admin/export/actions.csv', async (request, reply) => {
    const dateWhere = buildDateWhere(request.query?.from, request.query?.to);
    const userId = request.query?.userId?.trim() || undefined;
    const actions = await prisma.userActionLog.findMany({
      where: {
        ...(userId ? { userId } : {}),
        ...(dateWhere ? { createdAt: dateWhere } : {}),
      },
      include: {
        user: { select: { email: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const csv = toCsv(
      ['action_id', 'created_at', 'user_id', 'user_email', 'user_name', 'action', 'count', 'metadata_json'],
      actions.map((a: any) => [
        a.id,
        a.createdAt.toISOString(),
        a.userId,
        a.user.email,
        a.user.name ?? '',
        a.action,
        a.count,
        a.metadata ? JSON.stringify(a.metadata) : '',
      ]),
    );
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="admin-actions.csv"')
      .send(csv);
  });

  app.patch<{
    Params: { userId: string };
    Body: {
      name?: string;
      subscriptionPlan?: SubscriptionPlan;
      banned?: boolean;
      importantClient?: boolean;
    };
  }>('/admin/users/:userId', async (request, reply) => {
    const userId = request.params.userId;
    const authUser = (request as AuthenticatedRequest).user;
    if (authUser?.sub === userId && request.body?.banned === true) {
      return reply.status(400).send({ error: 'You cannot ban yourself' });
    }
    const { name, subscriptionPlan, banned, importantClient } = request.body ?? {};
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name !== undefined ? { name: name?.trim() || null } : {}),
        ...(subscriptionPlan !== undefined ? { subscriptionPlan } : {}),
        ...(banned !== undefined ? { bannedAt: banned ? new Date() : null } : {}),
        ...(importantClient !== undefined ? { importantClient: Boolean(importantClient) } : {}),
      },
    });
    return reply.send({
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        subscriptionPlan: updated.subscriptionPlan,
        bannedAt: updated.bannedAt ? updated.bannedAt.toISOString() : null,
        importantClient: Boolean(updated.importantClient),
      },
    });
  });

  app.post<{
    Params: { userId: string };
    Body: { password?: string };
  }>('/admin/users/:userId/set-password', async (request, reply) => {
    const userId = request.params.userId;
    const rawPassword = (request.body?.password as string | undefined)?.trim();
    const password = rawPassword && rawPassword.length >= 6 ? rawPassword : DEFAULT_ADMIN_PASSWORD;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return reply.status(404).send({ error: 'User not found' });
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null,
      },
    });
    return reply.send({
      ok: true,
      message: password === DEFAULT_ADMIN_PASSWORD
        ? `Password set to default (${DEFAULT_ADMIN_PASSWORD}). User can sign in with it.`
        : 'Password updated.',
    });
  });

  app.post<{
    Params: { userId: string };
    Body: { amountUsd: number };
  }>('/admin/users/:userId/charge', async (request, reply) => {
    const userId = request.params.userId;
    const amountUsd = Number(request.body?.amountUsd);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      return reply.status(400).send({ error: 'amountUsd must be a positive number' });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return reply.status(404).send({ error: 'User not found' });
    try {
      const { balanceUsd } = await adminDebitUser({
        userId,
        amountUsd,
        reason: `admin-charge:${(request as AuthenticatedRequest).user?.sub ?? 'admin'}:${Date.now()}`,
        metadata: { source: 'admin.charge' },
      });
      return reply.send({ ok: true, balanceUsd });
    } catch (err) {
      if (err instanceof BillingError) {
        return reply.status(err.statusCode).send({ error: err.message, code: err.code });
      }
      return reply.status(500).send({ error: 'Failed to charge user', code: 'CHARGE_FAILED' });
    }
  });

  app.post<{
    Params: { userId: string };
    Body: { balanceUsd: number };
  }>('/admin/users/:userId/set-balance', async (request, reply) => {
    const userId = request.params.userId;
    const balanceUsd = Number(request.body?.balanceUsd);
    if (!Number.isFinite(balanceUsd) || balanceUsd < 0) {
      return reply.status(400).send({ error: 'balanceUsd must be a non-negative number' });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return reply.status(404).send({ error: 'User not found' });
    try {
      const result = await adminSetBalance({
        userId,
        balanceUsd,
        reason: `admin-set-balance:${(request as AuthenticatedRequest).user?.sub ?? 'admin'}:${Date.now()}`,
        metadata: { source: 'admin.set-balance' },
      });
      return reply.send({ ok: true, balanceUsd: result.balanceUsd });
    } catch (err) {
      if (err instanceof BillingError) {
        return reply.status(err.statusCode).send({ error: err.message, code: err.code });
      }
      return reply.status(500).send({ error: 'Failed to set balance', code: 'SET_BALANCE_FAILED' });
    }
  });

  app.delete<{ Params: { userId: string } }>('/admin/users/:userId', async (request, reply) => {
    const authUser = (request as AuthenticatedRequest).user;
    if (authUser?.sub === request.params.userId) {
      return reply.status(400).send({ error: 'Admins cannot delete themselves' });
    }
    await prisma.user.delete({ where: { id: request.params.userId } });
    return reply.status(204).send();
  });

  // Dashboard notices (shown on /dashboard for all users when published)
  app.get('/admin/notices', async (_request, reply) => {
    const notices = await prisma.dashboardNotice.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return reply.send({ notices });
  });

  app.post<{
    Body: { title?: string; body?: string; published?: boolean; sortOrder?: number };
  }>('/admin/notices', async (request, reply) => {
    const title = String(request.body?.title ?? '').trim();
    const body = String(request.body?.body ?? '').trim();
    if (!title || !body) {
      return reply.status(400).send({ error: 'title and body are required' });
    }
    const sortOrder = Number(request.body?.sortOrder);
    const notice = await prisma.dashboardNotice.create({
      data: {
        title,
        body,
        published: request.body?.published !== false,
        sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
      },
    });
    return reply.status(201).send({ notice });
  });

  app.patch<{
    Params: { id: string };
    Body: { title?: string; body?: string; published?: boolean; sortOrder?: number };
  }>('/admin/notices/:id', async (request, reply) => {
    const { id } = request.params;
    const existing = await prisma.dashboardNotice.findUnique({ where: { id } });
    if (!existing) return reply.status(404).send({ error: 'Notice not found' });
    const data: {
      title?: string;
      body?: string;
      published?: boolean;
      sortOrder?: number;
    } = {};
    if (request.body.title !== undefined) {
      const t = String(request.body.title).trim();
      if (!t) return reply.status(400).send({ error: 'title cannot be empty' });
      data.title = t;
    }
    if (request.body.body !== undefined) {
      const b = String(request.body.body).trim();
      if (!b) return reply.status(400).send({ error: 'body cannot be empty' });
      data.body = b;
    }
    if (request.body.published !== undefined) data.published = Boolean(request.body.published);
    if (request.body.sortOrder !== undefined) {
      const n = Number(request.body.sortOrder);
      if (!Number.isFinite(n)) return reply.status(400).send({ error: 'sortOrder must be a number' });
      data.sortOrder = n;
    }
    const notice = await prisma.dashboardNotice.update({
      where: { id },
      data,
    });
    return reply.send({ notice });
  });

  app.delete<{ Params: { id: string } }>('/admin/notices/:id', async (request, reply) => {
    await prisma.dashboardNotice.delete({ where: { id: request.params.id } });
    return reply.status(204).send();
  });

  /** Accept bare URLs or labeled lines like "LinkedIn: https://...". */
  function extractHttpUrls(text: string): string[] {
    const found: string[] = [];
    const re = /https?:\/\/[^\s<>"'`]+/gi;
    for (const match of text.matchAll(re)) {
      const url = match[0].replace(/[.,;:)\]]+$/g, '');
      if (url) found.push(url);
    }
    return found;
  }

  function parseLinkList(raw: unknown): string[] {
    if (Array.isArray(raw)) {
      return raw.flatMap((l) => {
        const s = String(l ?? '').trim();
        if (!s) return [];
        if (/^https?:\/\//i.test(s)) return [s];
        return extractHttpUrls(s);
      });
    }
    if (typeof raw === 'string') {
      return extractHttpUrls(raw);
    }
    return [];
  }

  function agentHttpStatus(err: PreResumeAgentError): number {
    if (err.status && err.status >= 400 && err.status < 600) return err.status;
    if (err.code === 'PRE_RESUME_NOT_CONFIGURED') return 503;
    if (
      err.code === 'PRE_RESUME_NO_PROFILE' ||
      err.code === 'PRE_RESUME_NO_JOB' ||
      err.code === 'PRE_RESUME_NO_TEXT'
    ) {
      return 400;
    }
    if (err.status === 429 || err.code === 'TOO_MANY_REQUESTS') return 429;
    return 502;
  }

  async function resolveTemplateForAdmin(userId: string, templateId?: string) {
    let template =
      templateId
        ? await prisma.template.findFirst({
            where: {
              id: templateId,
              OR: [{ userId: null }, { userId }],
            },
          })
        : null;
    if (!template) {
      template = await prisma.template.findFirst({
        where: { userId: null },
        orderBy: { createdAt: 'asc' },
      });
    }
    if (!template) {
      template = await prisma.template.findFirst({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });
    }
    return template;
  }

  /**
   * Admin-only: submit profile text + links to the AfterQuery HTTP resume API.
   * Returns 202 immediately with a job id — poll GET /admin/pre-resume/:jobId.
   */
  app.post<{
    Body: {
      profileText?: string;
      links?: string[] | string;
      socialLinks?: string[] | string;
      targetRole?: { company?: string; title?: string; jobDescription?: string };
      name?: string;
      templateId?: string;
      /** Enable detector-driven rewrites (default true). Pass false to skip. */
      humanize?: boolean;
      humanization?: { targetAiScore?: number; maxRevisions?: number } | false;
    };
  }>('/admin/pre-resume', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const body = request.body ?? {};
    const profileText = String(body.profileText ?? '').trim();
    const links = [
      ...parseLinkList(body.links),
      ...parseLinkList(body.socialLinks),
    ].filter((l, i, arr) => arr.indexOf(l) === i);

    if (!profileText) {
      return reply.status(400).send({
        error: 'profileText is required (paste the full candidate profile description)',
        code: 'PRE_RESUME_NO_PROFILE',
      });
    }

    const humanizeEnabled =
      body.humanize !== false && body.humanization !== false;
    const humanization = humanizeEnabled
      ? {
          targetAiScore:
            typeof body.humanization === 'object' && body.humanization
              ? body.humanization.targetAiScore
              : 20,
          maxRevisions:
            typeof body.humanization === 'object' && body.humanization
              ? body.humanization.maxRevisions
              : 3,
        }
      : false;

    try {
      const job = await submitPreResumeJob({
        profileText,
        links,
        targetRole: body.targetRole,
        humanization,
      });
      return reply.status(202).send({
        jobId: job.id,
        status: job.status,
        pollUrl: `/api/admin/pre-resume/${job.id}`,
        humanization: humanizeEnabled ? humanization : null,
      });
    } catch (err) {
      if (err instanceof PreResumeAgentError) {
        return reply.status(agentHttpStatus(err)).send({ error: err.message, code: err.code });
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(502).send({ error: message, code: 'PRE_RESUME_AGENT_ERROR' });
    }
  });

  /** Admin-only: score text with the self-hosted Desklib detector. */
  app.post<{ Body: { text?: string } }>('/admin/pre-resume/detect', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const text = String(request.body?.text ?? '').trim();
    if (!text) {
      return reply.status(400).send({ error: 'text is required', code: 'PRE_RESUME_NO_TEXT' });
    }

    try {
      const result = await detectAiText(text);
      return reply.send(result);
    } catch (err) {
      if (err instanceof PreResumeAgentError) {
        return reply.status(agentHttpStatus(err)).send({ error: err.message, code: err.code });
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(502).send({ error: message, code: 'PRE_RESUME_AGENT_ERROR' });
    }
  });

  /** Admin-only: poll AfterQuery job status (short request). */
  app.get<{ Params: { jobId: string } }>('/admin/pre-resume/:jobId', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    try {
      const job = await getPreResumeJob(request.params.jobId);
      return reply.send({
        jobId: job.id,
        status: job.status,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        progress: job.progress,
        result: job.status === 'completed' ? job.result : undefined,
        error: job.status === 'failed' ? job.error : undefined,
      });
    } catch (err) {
      if (err instanceof PreResumeAgentError) {
        return reply.status(agentHttpStatus(err)).send({ error: err.message, code: err.code });
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(502).send({ error: message, code: 'PRE_RESUME_AGENT_ERROR' });
    }
  });

  /**
   * Admin-only: materialize a completed AfterQuery job into an editable resume.
   */
  app.post<{
    Params: { jobId: string };
    Body: { name?: string; templateId?: string; links?: string[] | string };
  }>('/admin/pre-resume/:jobId/create', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    let job;
    try {
      job = await getPreResumeJob(request.params.jobId);
    } catch (err) {
      if (err instanceof PreResumeAgentError) {
        return reply.status(agentHttpStatus(err)).send({ error: err.message, code: err.code });
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(502).send({ error: message, code: 'PRE_RESUME_AGENT_ERROR' });
    }

    if (job.status === 'failed') {
      return reply.status(422).send({
        error: job.error?.message || 'Pre-resume generation failed',
        code: job.error?.code || 'RESUME_GENERATION_FAILED',
        jobId: job.id,
        status: job.status,
        issues: job.error?.issues,
      });
    }
    if (job.status !== 'completed') {
      return reply.status(409).send({
        error: `Job is still ${job.status}; wait until completed before creating a resume`,
        code: 'PRE_RESUME_NOT_READY',
        jobId: job.id,
        status: job.status,
      });
    }
    if (!job.result?.document && !job.result?.resumeMarkdown) {
      return reply.status(422).send({
        error: 'Completed job has no result.document',
        code: 'PRE_RESUME_BAD_RESPONSE',
        jobId: job.id,
        status: job.status,
      });
    }

    const template = await resolveTemplateForAdmin(user.sub, request.body?.templateId);
    if (!template) {
      return reply.status(404).send({ error: 'No template available to create a pre-resume' });
    }

    const fallbackLinks = parseLinkList(request.body?.links).filter((l) => /^https?:\/\//i.test(l));
    let document;
    try {
      document = documentFromAfterQueryResult(job.result, fallbackLinks);
    } catch (err) {
      if (err instanceof PreResumeAgentError) {
        return reply.status(agentHttpStatus(err)).send({ error: err.message, code: err.code });
      }
      throw err;
    }

    const schema = (template.schema as Record<string, any> | null) ?? {};
    const { document: _ignoredDoc, ...schemaWithoutDocument } = schema;
    const snapshot = ensureTemplateSectionsForDocument(schemaWithoutDocument, document);
    const fullName = document.header?.fullName?.trim();
    const name =
      (typeof request.body?.name === 'string' && request.body.name.trim()) ||
      (fullName ? `${fullName} (pre-resume)` : 'Pre-resume');

    const resume = await prisma.resume.create({
      data: {
        userId: user.sub,
        templateId: template.id,
        templateSnapshot: snapshot as Prisma.InputJsonValue,
        document: document as unknown as Prisma.InputJsonValue,
        name,
      },
    });

    await logUserAction(user.sub, UserActionType.RESUME_CREATED, 1, {
      resumeId: resume.id,
      templateId: template.id,
      source: 'admin_pre_resume',
      jobId: job.id,
    });

    // Persist research notes + humanization summary for admin review.
    const notesParts = [
      job.result.researchNotesMarkdown?.trim(),
      formatHumanizationSummary(job.result.humanization),
    ].filter(Boolean);
    const notes = notesParts.join('\n\n');
    if (notes) {
      await prisma.resumePrompt.upsert({
        where: { resumeId: resume.id },
        create: { resumeId: resume.id, content: notes.slice(0, 20000) },
        update: { content: notes.slice(0, 20000) },
      });
    }

    return reply.status(201).send({
      resumeId: resume.id,
      name: resume.name,
      templateId: template.id,
      jobId: job.id,
      document,
      researchNotesMarkdown: job.result.researchNotesMarkdown,
      humanization: job.result.humanization ?? null,
      sources: job.result.sources,
    });
  });
}

