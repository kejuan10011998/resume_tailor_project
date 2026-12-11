import { prisma, SubscriptionPlan } from 'database';
import { getResumeLimitForPlan } from './subscriptionPlans.js';
import { isAdminEmail } from '../middleware/requireAdmin.js';
import { BillingError } from './billing.js';

/**
 * Resume IDs that exceed the user's current plan slot count (oldest N stay in-plan).
 * Admins and unlimited plans get an empty set (nothing locked).
 */
export async function getPlanLockedResumeIds(
  userId: string,
  plan: SubscriptionPlan | string | null | undefined,
  email: string | null | undefined,
): Promise<Set<string>> {
  if (isAdminEmail(email ?? undefined)) return new Set();
  const limit = getResumeLimitForPlan(plan);
  if (limit == null) return new Set();
  const rows = await prisma.resume.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (rows.length <= limit) return new Set();
  return new Set(rows.slice(limit).map((r) => r.id));
}

export async function assertResumeNotPlanLocked(input: {
  userId: string;
  email: string | null | undefined;
  plan: SubscriptionPlan | string | null | undefined;
  resumeId: string;
}): Promise<void> {
  const locked = await getPlanLockedResumeIds(input.userId, input.plan, input.email);
  if (locked.has(input.resumeId)) {
    throw new BillingError(
      'This resume exceeds your plan limit. Renew your plan or delete extra resumes.',
      'RESUME_PLAN_LOCKED',
      402,
    );
  }
}
