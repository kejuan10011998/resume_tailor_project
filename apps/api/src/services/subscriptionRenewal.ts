import {
  prisma,
  Prisma,
  SubscriptionPlan,
  SubscriptionBillingCycle,
  CreditLedgerEntryType,
  CreditActionType,
  UserActionType,
} from 'database';
import { isAdminEmail } from '../middleware/requireAdmin.js';
import {
  addSubscriptionPeriodEnd,
  getPriceForPlan,
  normalizePlan,
  type BillingCycle,
  type PublicPlanCode,
} from './subscriptionPlans.js';
import { logUserAction } from './telemetry.js';

const LOG_PREFIX = '[subscription-renewal]';

function toNumber(value: Prisma.Decimal | null | undefined): number {
  if (!value) return 0;
  return Number(value.toString());
}

function cycleFromDb(
  v: SubscriptionBillingCycle | null | undefined,
): BillingCycle {
  return v === SubscriptionBillingCycle.YEARLY ? 'YEARLY' : 'MONTHLY';
}

/**
 * Attempt renewal for BASIC/PRO users whose period ended. Debits prepaid balance;
 * on failure downgrades to FREE and clears billing fields.
 */
export async function runSubscriptionRenewalsOnce(): Promise<{
  scanned: number;
  renewed: number;
  downgraded: number;
}> {
  const now = new Date();
  const dueUsers = await prisma.user.findMany({
    where: {
      subscriptionPlan: { in: [SubscriptionPlan.BASIC, SubscriptionPlan.PRO] },
      OR: [{ subscriptionPeriodEndAt: { lte: now } }, { subscriptionPeriodEndAt: null }],
    },
    select: {
      id: true,
      email: true,
      subscriptionPlan: true,
      subscriptionBillingCycle: true,
      subscriptionPeriodEndAt: true,
    },
    take: 500,
  });

  let renewed = 0;
  let downgraded = 0;

  for (const u of dueUsers) {
    const planCode = normalizePlan(u.subscriptionPlan) as PublicPlanCode;
    if (planCode !== 'BASIC' && planCode !== 'PRO') continue;

    const cycle = cycleFromDb(
      u.subscriptionBillingCycle ?? SubscriptionBillingCycle.MONTHLY,
    );

    if (isAdminEmail(u.email)) {
      const anchor =
        u.subscriptionPeriodEndAt != null && u.subscriptionPeriodEndAt <= now
          ? u.subscriptionPeriodEndAt
          : now;
      const nextEnd = addSubscriptionPeriodEnd(anchor, cycle);
      await prisma.user.update({
        where: { id: u.id },
        data: {
          subscriptionBillingCycle:
            u.subscriptionBillingCycle ?? SubscriptionBillingCycle.MONTHLY,
          subscriptionPeriodEndAt: nextEnd,
        },
      });
      renewed += 1;
      console.info(
        `${LOG_PREFIX} admin skip charge, extended user=${u.id} until=${nextEnd.toISOString()}`,
      );
      continue;
    }

    const chargeUsd = getPriceForPlan(planCode, cycle);
    const periodAnchor = u.subscriptionPeriodEndAt ?? now;

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const balanceRow = await tx.userCreditBalance.findUnique({
          where: { userId: u.id },
        });
        const current = toNumber(balanceRow?.balanceUsd);
        if (current < chargeUsd) {
          await tx.user.update({
            where: { id: u.id },
            data: {
              subscriptionPlan: SubscriptionPlan.FREE,
              subscriptionBillingCycle: null,
              subscriptionPeriodEndAt: null,
            },
          });
          return 'downgrade' as const;
        }

        const nextBalance = current - chargeUsd;
        await tx.userCreditBalance.update({
          where: { userId: u.id },
          data: { balanceUsd: new Prisma.Decimal(nextBalance.toFixed(6)) },
        });
        await tx.creditLedger.create({
          data: {
            userId: u.id,
            entryType: CreditLedgerEntryType.DEBIT,
            actionType: CreditActionType.SUBSCRIPTION_RENEWAL,
            amountUsd: new Prisma.Decimal(chargeUsd.toFixed(6)),
            balanceAfterUsd: new Prisma.Decimal(nextBalance.toFixed(6)),
            reference: `subscription:renewal:${planCode}:${Date.now()}`,
            metadata: {
              kind: 'SUBSCRIPTION_RENEWAL',
              plan: planCode,
              cycle,
              periodStart: periodAnchor.toISOString(),
            },
          },
        });

        const nextEnd = addSubscriptionPeriodEnd(periodAnchor, cycle);
        await tx.user.update({
          where: { id: u.id },
          data: {
            subscriptionBillingCycle:
              u.subscriptionBillingCycle ?? SubscriptionBillingCycle.MONTHLY,
            subscriptionPeriodEndAt: nextEnd,
          },
        });
        return 'renewed' as const;
      });

      if (outcome === 'downgrade') {
        downgraded += 1;
        await logUserAction(u.id, UserActionType.SUBSCRIPTION_RENEWAL_FAILED, 1, {
          reason: 'INSUFFICIENT_BALANCE',
          plan: planCode,
          cycle,
          chargedUsd: chargeUsd,
        });
        console.warn(`${LOG_PREFIX} downgraded user=${u.id} plan=${planCode} insufficient balance`);
      } else {
        renewed += 1;
        await logUserAction(u.id, UserActionType.SUBSCRIPTION_RENEWED, 1, {
          plan: planCode,
          cycle,
          chargedUsd: chargeUsd,
        });
        console.info(`${LOG_PREFIX} renewed user=${u.id} plan=${planCode} cycle=${cycle}`);
      }
    } catch (e) {
      console.error(`${LOG_PREFIX} error user=${u.id}`, e);
    }
  }

  return { scanned: dueUsers.length, renewed, downgraded };
}

export function startSubscriptionRenewalScheduler(): NodeJS.Timeout {
  const intervalMs = Math.max(
    60_000,
    Number(process.env.SUBSCRIPTION_RENEWAL_INTERVAL_MS ?? 300_000) || 300_000,
  );
  const tick = () => {
    void runSubscriptionRenewalsOnce().catch((e) =>
      console.error(`${LOG_PREFIX} tick failed`, e),
    );
  };
  tick();
  return setInterval(tick, intervalMs);
}
