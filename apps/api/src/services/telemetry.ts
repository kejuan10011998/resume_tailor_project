import { prisma, Prisma, UserActionType } from 'database';

export type AiUsageCost = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
};

export async function logAiUsage(
  userId: string,
  action: string,
  usageItems: AiUsageCost[],
  metadata?: Prisma.InputJsonValue,
): Promise<void> {
  if (!usageItems.length) return;

  await prisma.aiRequestLog.createMany({
    data: usageItems.map((u) => ({
      userId,
      action,
      model: u.model,
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      totalTokens: u.totalTokens,
      inputCostUsd: new Prisma.Decimal(u.inputCostUsd.toFixed(6)),
      outputCostUsd: new Prisma.Decimal(u.outputCostUsd.toFixed(6)),
      totalCostUsd: new Prisma.Decimal(u.totalCostUsd.toFixed(6)),
      metadata,
    })),
  });
}

export async function logUserAction(
  userId: string,
  action: UserActionType,
  count = 1,
  metadata?: Prisma.InputJsonValue,
): Promise<void> {
  await prisma.userActionLog.create({
    data: {
      userId,
      action,
      count,
      metadata,
    },
  });
}

