import { prisma } from 'database';
import { isAdminEmail } from '../middleware/requireAdmin.js';

/** Admins and flagged important clients can use DeepSeek + multi-experience tailor options. */
export async function userHasPremiumGenerateFeatures(
  userId: string,
  email?: string | null,
): Promise<boolean> {
  if (email && isAdminEmail(email)) return true;
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { importantClient: true },
  });
  return Boolean(row?.importantClient);
}
