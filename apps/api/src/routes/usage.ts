import { FastifyInstance } from 'fastify';
import {
  prisma,
  UserActionType,
  CreditActionType,
  CreditLedgerEntryType,
} from 'database';
import { requireAuth, AuthenticatedRequest } from '../middleware/requireAuth.js';
import { isAdminEmail } from '../middleware/requireAdmin.js';
import { getBillingConfigDto, getUnitCostUsd, getUserBalance } from '../services/billing.js';
import { getResumeLimitForPlan, normalizePlan } from '../services/subscriptionPlans.js';

export default async function usageRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  function startOfUtcDay(date = new Date()): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }

  app.get('/usage', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const logs = await prisma.usageLog.findMany({
      where: { userId: user.sub },
      orderBy: { date: 'desc' },
      take: 90,
    });
    const totalResumes = logs.reduce((acc: number, l: any) => acc + l.resumeCount, 0);
    const totalCredits = logs.reduce((acc: number, l: any) => acc + l.creditsUsed, 0);
    return reply.send({ logs, totalResumes, totalCredits });
  });

  app.get('/usage/summary', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const todayStart = startOfUtcDay();
    const isAdmin = isAdminEmail(user.email);
    const billingConfig = await getBillingConfigDto();
    const balanceUsd = await getUserBalance(user.sub);

    const [
      totalGenerated,
      totalCost,
      dailyGenerated,
      dailyCost,
      totalTailorUsed,
      dailyTailorUsed,
      totalResumesOwned,
      userInfo,
      totalJdParseLog,
      dailyJdParseLog,
      totalDebitedUsd,
      todayDebitedUsd,
    ] =
      await Promise.all([
        prisma.userActionLog.aggregate({
          where: { userId: user.sub, action: UserActionType.RESUME_GENERATED },
          _sum: { count: true },
        }),
        prisma.aiRequestLog.aggregate({
          where: { userId: user.sub },
          _sum: { totalCostUsd: true },
        }),
        prisma.userActionLog.aggregate({
          where: {
            userId: user.sub,
            action: UserActionType.RESUME_GENERATED,
            createdAt: { gte: todayStart },
          },
          _sum: { count: true },
        }),
        prisma.aiRequestLog.aggregate({
          where: { userId: user.sub, createdAt: { gte: todayStart } },
          _sum: { totalCostUsd: true },
        }),
        prisma.userActionLog.aggregate({
          where: { userId: user.sub, action: UserActionType.RESUME_GENERATED },
          _sum: { count: true },
        }),
        prisma.userActionLog.aggregate({
          where: {
            userId: user.sub,
            action: UserActionType.RESUME_GENERATED,
            createdAt: { gte: todayStart },
          },
          _sum: { count: true },
        }),
        prisma.resume.count({
          where: { userId: user.sub },
        }),
        prisma.user.findUnique({
          where: { id: user.sub },
          select: {
            subscriptionPlan: true,
            subscriptionBillingCycle: true,
            subscriptionPeriodEndAt: true,
          },
        }),
        prisma.userActionLog.aggregate({
          where: { userId: user.sub, action: UserActionType.JD_PARSED },
          _sum: { count: true },
        }),
        prisma.userActionLog.aggregate({
          where: {
            userId: user.sub,
            action: UserActionType.JD_PARSED,
            createdAt: { gte: todayStart },
          },
          _sum: { count: true },
        }),
        prisma.creditLedger.aggregate({
          where: { userId: user.sub, entryType: CreditLedgerEntryType.DEBIT },
          _sum: { amountUsd: true },
        }),
        prisma.creditLedger.aggregate({
          where: {
            userId: user.sub,
            entryType: CreditLedgerEntryType.DEBIT,
            createdAt: { gte: todayStart },
          },
          _sum: { amountUsd: true },
        }),
      ]);

    const usableJdTotal = totalJdParseLog._sum.count ?? 0;
    const usableJdToday = dailyJdParseLog._sum.count ?? 0;
    const jdParseUsedToday = usableJdToday;
    const tailorUsedToday = dailyTailorUsed._sum.count ?? 0;
    const jdParseCostUsd = getUnitCostUsd(billingConfig, CreditActionType.JD_PARSE, 0);
    const tailorCostUsd = getUnitCostUsd(billingConfig, CreditActionType.RESUME_TAILOR, 0);
    const affordableJdParseCount =
      isAdmin || jdParseCostUsd <= 0 ? null : Math.floor(balanceUsd / jdParseCostUsd);
    const affordableTailorCount =
      isAdmin || tailorCostUsd <= 0 ? null : Math.floor(balanceUsd / tailorCostUsd);
    const currentPlan = normalizePlan(userInfo?.subscriptionPlan);
    const planResumeLimit = getResumeLimitForPlan(userInfo?.subscriptionPlan);
    const resumeLimit = isAdmin ? null : planResumeLimit;
    const resumeRemaining = resumeLimit == null ? null : Math.max(0, resumeLimit - totalResumesOwned);

    const totalSpentFromBalance = Number(totalDebitedUsd._sum.amountUsd?.toString() ?? '0');
    const todaySpentFromBalance = Number(todayDebitedUsd._sum.amountUsd?.toString() ?? '0');
    return reply.send({
      totals: {
        parsedJds: usableJdTotal,
        generatedResumes: totalGenerated._sum.count ?? 0,
        jdParseUsed: usableJdTotal,
        tailorUsed: totalTailorUsed._sum.count ?? 0,
        spentCostUsd: totalSpentFromBalance,
      },
      today: {
        parsedJds: usableJdToday,
        generatedResumes: dailyGenerated._sum.count ?? 0,
        jdParseUsed: jdParseUsedToday,
        tailorUsed: tailorUsedToday,
        spentCostUsd: todaySpentFromBalance,
      },
      limits: {
        isAdmin,
      },
      remaining: {
        jdParse: null,
        tailor: null,
      },
      billing: {
        active: billingConfig.active,
        pricingMode: billingConfig.pricingMode,
        jdParseCostUsd,
        tailorCostUsd,
        balanceUsd,
        affordableJdParseCount,
        affordableTailorCount,
      },
      subscription: {
        plan: currentPlan,
        resumeLimit,
        resumesUsed: totalResumesOwned,
        resumesRemaining: resumeRemaining,
        billingCycle: userInfo?.subscriptionBillingCycle ?? null,
        periodEndAt: userInfo?.subscriptionPeriodEndAt?.toISOString() ?? null,
      },
    });
  });

  app.get('/usage/analytics', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const days = Math.min(90, Math.max(7, Number((request.query as { days?: string }).days) || 30));
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - (days - 1));
    since.setUTCHours(0, 0, 0, 0);

    const [parsedLogs, tailorLogs, spendRows, subscriptionLogs] = await Promise.all([
      prisma.userActionLog.findMany({
        where: {
          userId: user.sub,
          createdAt: { gte: since },
          action: UserActionType.JD_PARSED,
        },
        select: { count: true, createdAt: true },
      }),
      prisma.userActionLog.findMany({
        where: {
          userId: user.sub,
          createdAt: { gte: since },
          action: UserActionType.RESUME_GENERATED,
        },
        select: { count: true, createdAt: true },
      }),
      prisma.creditLedger.findMany({
        where: {
          userId: user.sub,
          entryType: CreditLedgerEntryType.DEBIT,
          createdAt: { gte: since },
          actionType: {
            in: [
              CreditActionType.JD_PARSE,
              CreditActionType.RESUME_TAILOR,
              CreditActionType.SUBSCRIPTION_RENEWAL,
            ],
          },
        },
        select: { actionType: true, amountUsd: true, createdAt: true },
      }),
      prisma.userActionLog.findMany({
        where: {
          userId: user.sub,
          createdAt: { gte: since },
          action: {
            in: [
              UserActionType.SUBSCRIPTION_RENEWED,
              UserActionType.SUBSCRIPTION_RENEWAL_FAILED,
            ],
          },
        },
        select: { action: true, createdAt: true, metadata: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const dayMap = new Map<
      string,
      {
        date: string;
        parsedJds: number;
        tailoredResumes: number;
        jdParseSpentUsd: number;
        tailorSpentUsd: number;
        subscriptionSpentUsd: number;
      }
    >();
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setUTCDate(d.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      dayMap.set(key, {
        date: key,
        parsedJds: 0,
        tailoredResumes: 0,
        jdParseSpentUsd: 0,
        tailorSpentUsd: 0,
        subscriptionSpentUsd: 0,
      });
    }
    for (const log of parsedLogs) {
      const key = new Date(log.createdAt).toISOString().slice(0, 10);
      const day = dayMap.get(key);
      if (day) day.parsedJds += log.count ?? 0;
    }
    for (const log of tailorLogs) {
      const key = new Date(log.createdAt).toISOString().slice(0, 10);
      const day = dayMap.get(key);
      if (day) day.tailoredResumes += (log.count ?? 0);
    }
    for (const row of spendRows) {
      const key = new Date(row.createdAt).toISOString().slice(0, 10);
      const day = dayMap.get(key);
      if (!day || !row.actionType) continue;
      const amt = Number(row.amountUsd?.toString() ?? '0');
      if (row.actionType === CreditActionType.JD_PARSE) day.jdParseSpentUsd += amt;
      else if (row.actionType === CreditActionType.RESUME_TAILOR) day.tailorSpentUsd += amt;
      else if (row.actionType === CreditActionType.SUBSCRIPTION_RENEWAL) day.subscriptionSpentUsd += amt;
    }
    const daily = Array.from(dayMap.values()).sort(
      (a, b) => a.date.localeCompare(b.date)
    );
    const totals = {
      parsedJds: parsedLogs.reduce((sum, l) => sum + (l.count ?? 0), 0),
      tailoredResumes: tailorLogs.reduce((sum, l) => sum + (l.count ?? 0), 0),
      jdParseSpentUsd: daily.reduce((s, d) => s + d.jdParseSpentUsd, 0),
      tailorSpentUsd: daily.reduce((s, d) => s + d.tailorSpentUsd, 0),
      subscriptionSpentUsd: daily.reduce((s, d) => s + d.subscriptionSpentUsd, 0),
    };
    const subscriptionEvents = subscriptionLogs.map((row) => ({
      at: row.createdAt.toISOString(),
      action: row.action,
      metadata: row.metadata,
    }));
    return reply.send({ daily, totals, subscriptionEvents });
  });
}
