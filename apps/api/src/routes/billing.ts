import type { FastifyInstance } from 'fastify';
import {
  prisma,
  Prisma,
  CreditActionType,
  CreditLedgerEntryType,
  SubscriptionPlan,
  SubscriptionBillingCycle,
} from 'database';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth.js';
import {
  BillingError,
  getBillingConfigDto,
  getPaymentOptions,
  getUserBalance,
} from '../services/billing.js';

const LOG_PREFIX = '[payment]';
function logRoute(level: 'info' | 'warn' | 'error', msg: string, meta?: Record<string, unknown>) {
  const line = meta ? `${LOG_PREFIX} ${msg} ${JSON.stringify(meta)}` : `${LOG_PREFIX} ${msg}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}
import {
  BILLING_SUBSCRIPTION_PLANS,
  getMaxSavePercent,
  getPlanSavePercent,
  getPriceForPlan,
  addSubscriptionPeriodEnd,
  normalizePlan,
  type BillingCycle,
  type PublicPlanCode,
} from '../services/subscriptionPlans.js';
import { isAdminEmail } from '../middleware/requireAdmin.js';

function toNumber(value: Prisma.Decimal | null | undefined): number {
  if (!value) return 0;
  return Number(value.toString());
}

type LedgerRow = {
  id: string;
  entryType: string;
  actionType: CreditActionType | null;
  amountUsd: Prisma.Decimal;
  balanceAfterUsd: Prisma.Decimal | null;
  reference: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
};

export default async function billingRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/billing/config', async (_request, reply) => {
    const [config, paymentOptions] = await Promise.all([getBillingConfigDto(), getPaymentOptions()]);
    return reply.send({
      config,
      paymentOptions,
      topupPackagesUsd: [10, 25, 50],
      plans: BILLING_SUBSCRIPTION_PLANS.map((p) => ({
        ...p,
        savePercent: getPlanSavePercent(p.code),
      })),
      pricingToggle: {
        defaultCycle: 'MONTHLY' as BillingCycle,
        maxSavePercent: getMaxSavePercent(),
      },
    });
  });

  app.get('/billing/balance', async (request, reply) => {
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });

    const [balanceUsd, recent] = await Promise.all([
      getUserBalance(user.sub),
      prisma.creditLedger.findMany({
        where: { userId: user.sub },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    return reply.send({
      balanceUsd,
      ledger: (recent as LedgerRow[]).map((r) => ({
        id: r.id,
        entryType: r.entryType,
        actionType: r.actionType,
        amountUsd: toNumber(r.amountUsd),
        balanceAfterUsd: toNumber(r.balanceAfterUsd),
        reference: r.reference,
        metadata: r.metadata,
        createdAt: r.createdAt,
      })),
    });
  });

  /** Current user's payments and pending order. Top-up disabled; returns empty for reimplementation. */
  app.get('/billing/my-payments', async (_request, reply) => {
    return reply.send({
      payments: [],
      pendingOrder: null,
    });
  });

  app.post<{
    Body: { amountUsd?: number; paymentOptionId?: string };
  }>('/billing/create-topup-order', async (_request, reply) => {
    return reply.status(410).send({
      error: 'Top-up is temporarily disabled. It will be reimplemented soon.',
      code: 'TOPUP_DISABLED',
    });
  });

  app.post<{
    Body: { walletAddress?: string };
  }>('/billing/link-wallet', async (_request, reply) => {
    return reply.status(410).send({
      error: 'Top-up is temporarily disabled. It will be reimplemented soon.',
      code: 'TOPUP_DISABLED',
    });
  });

  app.post<{
    Body: Record<string, unknown>;
  }>('/billing/check-payment', async (_request, reply) => {
    return reply.status(410).send({
      error: 'Top-up is temporarily disabled. It will be reimplemented soon.',
      code: 'TOPUP_DISABLED',
    });
  });

  app.post<{
    Body: { txHash?: string; walletAddress?: string };
  }>('/billing/submit-tx', async (_request, reply) => {
    return reply.status(410).send({
      error: 'Top-up is temporarily disabled. It will be reimplemented soon.',
      code: 'TOPUP_DISABLED',
    });
  });

  app.post<{
    Body: { plan: PublicPlanCode; cycle?: BillingCycle };
  }>('/billing/subscribe', async (request, reply) => {
    const cycle: BillingCycle = request.body?.cycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
    const { user } = request as AuthenticatedRequest;
    if (!user) return reply.status(401).send({ error: 'Unauthorized' });
    const requestedPlan = String(request.body?.plan ?? '').toUpperCase() as PublicPlanCode;
    if (!['FREE', 'BASIC', 'PRO'].includes(requestedPlan)) {
      return reply.status(400).send({ error: 'Invalid plan', code: 'INVALID_PLAN' });
    }

    const userRow = await prisma.user.findUnique({
      where: { id: user.sub },
      select: { subscriptionPlan: true },
    });
    const currentPlan = normalizePlan(userRow?.subscriptionPlan);
    if (currentPlan === requestedPlan) {
      const balance = await getUserBalance(user.sub);
      return reply.send({
        ok: true,
        alreadyActive: true,
        plan: currentPlan,
        chargedUsd: 0,
        balanceUsd: balance,
      });
    }

    const chargeUsd = requestedPlan === 'FREE' ? 0 : getPriceForPlan(requestedPlan, cycle);
    const isAdmin = isAdminEmail(user.email);

    try {
      const result = await prisma.$transaction(async (tx) => {
        let chargedUsd = 0;
        let nextBalance = await tx.userCreditBalance.findUnique({ where: { userId: user.sub } });
        let balanceValue = toNumber(nextBalance?.balanceUsd);

        if (!isAdmin && chargeUsd > 0) {
          const balanceRow = await tx.userCreditBalance.upsert({
            where: { userId: user.sub },
            create: { userId: user.sub, balanceUsd: new Prisma.Decimal(0) },
            update: {},
          });
          const current = toNumber(balanceRow.balanceUsd);
          if (current < chargeUsd) {
            throw new BillingError(
              `Insufficient balance for ${requestedPlan} plan. Need $${chargeUsd.toFixed(2)}.`,
              'PLAN_PAYMENT_REQUIRED',
              402,
            );
          }
          balanceValue = current - chargeUsd;
          await tx.userCreditBalance.update({
            where: { userId: user.sub },
            data: { balanceUsd: new Prisma.Decimal(balanceValue.toFixed(6)) },
          });
          await tx.creditLedger.create({
            data: {
              userId: user.sub,
              entryType: CreditLedgerEntryType.DEBIT,
              actionType: CreditActionType.ADJUSTMENT,
              amountUsd: new Prisma.Decimal(chargeUsd.toFixed(6)),
              balanceAfterUsd: new Prisma.Decimal(balanceValue.toFixed(6)),
              reference: `subscription:${requestedPlan}:${Date.now()}`,
              metadata: {
                kind: 'SUBSCRIPTION_PLAN',
                fromPlan: currentPlan,
                toPlan: requestedPlan,
                cycle,
              },
            },
          });
          chargedUsd = chargeUsd;
        }

        const planForDb = requestedPlan as SubscriptionPlan;
        const billingData =
          requestedPlan === 'FREE'
            ? {
                subscriptionBillingCycle: null,
                subscriptionPeriodEndAt: null,
              }
            : {
                subscriptionBillingCycle:
                  cycle === 'YEARLY'
                    ? SubscriptionBillingCycle.YEARLY
                    : SubscriptionBillingCycle.MONTHLY,
                subscriptionPeriodEndAt: addSubscriptionPeriodEnd(new Date(), cycle),
              };
        await tx.user.update({
          where: { id: user.sub },
          data: { subscriptionPlan: planForDb, ...billingData },
        });

        return { chargedUsd, balanceUsd: balanceValue };
      });

      return reply.send({
        ok: true,
        plan: requestedPlan,
        cycle,
        chargedUsd: result.chargedUsd,
        balanceUsd: result.balanceUsd,
      });
    } catch (err) {
      if (err instanceof BillingError) {
        return reply.status(err.statusCode).send({ error: err.message, code: err.code });
      }
      return reply.status(500).send({ error: 'Failed to update plan', code: 'PLAN_UPDATE_FAILED' });
    }
  });
}
