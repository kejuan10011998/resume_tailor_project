/**
 * Clears the database except:
 * - Users (user info)
 * - Resumes (and Templates, which resumes depend on)
 * - BillingConfig (single row; keep so app still has billing config)
 *
 * Deletes: TailorHistory, UserActionLog, AiRequestLog, UsageLog, ParsedJobCache,
 * CreditLedger, PaymentTx, UserCreditBalance, TopupOrder.
 * Skips tables that don't exist (e.g. if some migrations weren't run).
 *
 * Run from repo root: npm run db:clear --workspace=api
 * Or from apps/api: npm run db:clear
 * Requires DATABASE_URL (e.g. from .env).
 */

import { prisma } from 'database';

const P2021 = 'P2021'; // Table does not exist

async function deleteManyOrSkip<T>(
  name: string,
  fn: () => Promise<{ count: number }>,
): Promise<{ count: number } | { skipped: string }> {
  try {
    return await fn();
  } catch (e: unknown) {
    const code = (e as { code?: string })?.code;
    if (code === P2021) {
      console.warn(`Skipped ${name}: table does not exist.`);
      return { skipped: name };
    }
    throw e;
  }
}

async function main() {
  console.log('Clearing database (keeping users, resumes, templates, billing config)...');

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

  console.log('Result:', deleted);
  console.log('Done. Kept: users, resumes, templates, billing_configs.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
