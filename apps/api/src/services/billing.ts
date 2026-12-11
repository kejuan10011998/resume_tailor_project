import { prisma, Prisma, BillingPricingMode, CreditActionType, CreditLedgerEntryType } from 'database';

const DEFAULT_CHAIN_ID =
  Number(process.env.PAYMENT_CHAIN_ID ?? process.env.BASE_CHAIN_ID ?? 56) || 56;

export class BillingError extends Error {
  code: string;
  statusCode: number;

  constructor(message: string, code = 'BILLING_ERROR', statusCode = 400) {
    super(message);
    this.name = 'BillingError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type BillingConfigDto = {
  chainId: number;
  usdcTokenAddress: string;
  paymentContractAddress: string;
  /** @deprecated Global default only; users choose provider per generate/parse request. */
  aiProvider: 'OPENAI' | 'DEEPSEEK';
  hasOpenaiApiKey: boolean;
  hasDeepseekApiKey: boolean;
  pricingMode: BillingPricingMode;
  fixedJdParseUsd: number;
  fixedResumeTailorUsd: number;
  /** RATE-mode multiplier for OpenAI. */
  rateMultiplier: number;
  /** RATE-mode multiplier for DeepSeek. */
  deepseekRateMultiplier: number;
  active: boolean;
};

export type BillingAiProvider = 'OPENAI' | 'DEEPSEEK';

export function normalizeAddress(value: string | undefined | null): string {
  if (!value) return '';
  return value.trim().toLowerCase();
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined): number {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  return Number(value.toString());
}

export async function getOrCreateBillingConfig() {
  const existing = await prisma.billingConfig.findUnique({ where: { id: 'default' } });
  if (existing) return existing;

  const tokenAddress =
    process.env.PAYMENT_TOKEN_ADDRESS?.trim() ??
    process.env.USDC_TOKEN_ADDRESS?.trim() ??
    '';
  const created = await prisma.billingConfig.create({
    data: {
      id: 'default',
      chainId: DEFAULT_CHAIN_ID,
      usdcTokenAddress: tokenAddress,
      paymentContractAddress: process.env.PAYMENT_CONTRACT_ADDRESS?.trim() ?? '',
      aiProvider: 'OPENAI',
      pricingMode: BillingPricingMode.FIXED,
      fixedJdParseUsd: new Prisma.Decimal('0.007'),
      fixedResumeTailorUsd: new Prisma.Decimal('0.0028'),
      rateMultiplier: new Prisma.Decimal('2'),
      deepseekRateMultiplier: new Prisma.Decimal('2'),
      active: false,
    },
  });
  return created;
}

export async function getBillingConfigDto(): Promise<BillingConfigDto> {
  const cfg = await getOrCreateBillingConfig();
  return {
    chainId: cfg.chainId,
    usdcTokenAddress: cfg.usdcTokenAddress,
    paymentContractAddress: cfg.paymentContractAddress,
    aiProvider:
      cfg.aiProvider === 'DEEPSEEK' ? 'DEEPSEEK' : 'OPENAI',
    hasOpenaiApiKey: Boolean(cfg.openaiApiKey?.trim()),
    hasDeepseekApiKey: Boolean(cfg.deepseekApiKey?.trim()),
    pricingMode: cfg.pricingMode,
    fixedJdParseUsd: decimalToNumber(cfg.fixedJdParseUsd),
    fixedResumeTailorUsd: decimalToNumber(cfg.fixedResumeTailorUsd),
    rateMultiplier: decimalToNumber(cfg.rateMultiplier),
    deepseekRateMultiplier: decimalToNumber(cfg.deepseekRateMultiplier),
    active: cfg.active,
  };
}

export type PaymentOption = {
  id: string;
  label: string;
  symbol: string;
  chainId: number;
  tokenAddress: string;
  paymentAddress: string;
  networkName: string;
  rpcUrl?: string;
  /** Alternate RPC URLs to try if primary returns empty (e.g. BSC backup). */
  rpcUrls?: string[];
  /** Token decimals (e.g. 6 for USDC, 18 for BEP-20 USDT). Default 6. */
  tokenDecimals?: number;
  usdtTokenAddress?: string; // optional second token for same chain (e.g. BSC USDT when primary is USDC)
};

/** Returns available payment options. Top-up is disabled; returns empty for reimplementation. */
export async function getPaymentOptions(): Promise<PaymentOption[]> {
  return [];
}

/** Default welcome credit for new accounts (USD). Unset = $0.20. Set SIGNUP_BONUS_USD=0 to disable. */
export function getSignupBonusUsd(): number {
  const raw = process.env.SIGNUP_BONUS_USD?.trim();
  if (raw === undefined || raw === '') return 0.2;
  if (raw === '0' || raw === 'false') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0.2;
  return Math.round(n * 1e6) / 1e6;
}

const SIGNUP_BONUS_REFERENCE = 'signup_bonus';

/**
 * Grants one-time pay-as-you-go credit when an account is created.
 * Idempotent: skips if a signup_bonus ledger row already exists for this user.
 */
export async function grantSignupBonusForNewUser(userId: string): Promise<void> {
  const amount = getSignupBonusUsd();
  if (amount <= 0) return;

  const already = await prisma.creditLedger.findFirst({
    where: { userId, reference: SIGNUP_BONUS_REFERENCE },
    select: { id: true },
  });
  if (already) return;

  await prisma.$transaction(async (tx) => {
    const dup = await tx.creditLedger.findFirst({
      where: { userId, reference: SIGNUP_BONUS_REFERENCE },
      select: { id: true },
    });
    if (dup) return;

    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId },
      create: { userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    const next = Math.round((current + amount) * 1e6) / 1e6;

    await tx.userCreditBalance.update({
      where: { userId },
      data: { balanceUsd: new Prisma.Decimal(next.toFixed(6)) },
    });
    await tx.creditLedger.create({
      data: {
        userId,
        entryType: CreditLedgerEntryType.CREDIT,
        actionType: CreditActionType.ADJUSTMENT,
        amountUsd: new Prisma.Decimal(amount.toFixed(6)),
        balanceAfterUsd: new Prisma.Decimal(next.toFixed(6)),
        reference: SIGNUP_BONUS_REFERENCE,
        metadata: { source: 'registration', kind: 'signup_bonus' },
      },
    });
  });
}

export async function getOrCreateUserBalance(userId: string) {
  const existing = await prisma.userCreditBalance.findUnique({ where: { userId } });
  if (existing) return existing;
  return prisma.userCreditBalance.create({
    data: {
      userId,
      balanceUsd: new Prisma.Decimal(0),
    },
  });
}

const REFERRER_FIRST_TOPUP_REF_PREFIX = 'referrer_bonus_first_topup:';

/**
 * When a referred user completes their first wallet top-up, credit the referrer 10% of that top-up (once).
 * Idempotent via ledger reference. Call inside the same transaction as the top-up credit.
 */
export async function applyReferrerFirstTopupBonusInTx(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  referredUserId: string,
  firstTopupAmountUsd: number,
): Promise<void> {
  const bonusRate = 0.1;
  const bonus = Math.round(firstTopupAmountUsd * bonusRate * 1e6) / 1e6;
  if (bonus <= 0) return;

  const referred = await tx.user.findUnique({
    where: { id: referredUserId },
    select: { referredByUserId: true },
  });
  const referrerId = referred?.referredByUserId;
  if (!referrerId) return;

  const ref = `${REFERRER_FIRST_TOPUP_REF_PREFIX}${referredUserId}`;
  const exists = await tx.creditLedger.findFirst({
    where: { userId: referrerId, reference: ref },
    select: { id: true },
  });
  if (exists) return;

  const balanceRow = await tx.userCreditBalance.upsert({
    where: { userId: referrerId },
    create: { userId: referrerId, balanceUsd: new Prisma.Decimal(0) },
    update: {},
  });
  const current = decimalToNumber(balanceRow.balanceUsd);
  const next = Math.round((current + bonus) * 1e6) / 1e6;

  await tx.userCreditBalance.update({
    where: { userId: referrerId },
    data: { balanceUsd: new Prisma.Decimal(next.toFixed(6)) },
  });
  await tx.creditLedger.create({
    data: {
      userId: referrerId,
      entryType: CreditLedgerEntryType.CREDIT,
      actionType: CreditActionType.REFERRAL_BONUS,
      amountUsd: new Prisma.Decimal(bonus.toFixed(6)),
      balanceAfterUsd: new Prisma.Decimal(next.toFixed(6)),
      reference: ref,
      metadata: {
        source: 'referral_first_topup',
        referredUserId,
        topupAmountUsd: firstTopupAmountUsd,
        bonusRate,
      },
    },
  });
}

export async function getUserBalance(userId: string): Promise<number> {
  const row = await getOrCreateUserBalance(userId);
  return decimalToNumber(row.balanceUsd);
}


/**
 * Unit cost in USD for an action. Uses the plan set in Admin → Billing:
 * - RATE: charge = baseAiCostUsd × provider rate multiplier (per request)
 * - FIXED: charge = fixedJdParseUsd or fixedResumeTailorUsd per action
 */
export function getUnitCostUsd(
  config: BillingConfigDto,
  action: CreditActionType,
  baseAiCostUsd = 0,
  aiProvider: BillingAiProvider = 'OPENAI',
): number {
  if (config.pricingMode === BillingPricingMode.RATE) {
    const multiplier =
      aiProvider === 'DEEPSEEK' ? config.deepseekRateMultiplier : config.rateMultiplier;
    if (action === CreditActionType.JD_PARSE) return Math.max(0, baseAiCostUsd * multiplier);
    if (action === CreditActionType.RESUME_TAILOR) return Math.max(0, baseAiCostUsd * multiplier);
    return 0;
  }
  if (action === CreditActionType.JD_PARSE) return config.fixedJdParseUsd;
  if (action === CreditActionType.RESUME_TAILOR) return config.fixedResumeTailorUsd;
  return 0;
}

export async function debitUserCredits(input: {
  userId: string;
  action: CreditActionType;
  units: number;
  reference?: string;
  metadata?: Prisma.InputJsonValue;
  baseAiCostPerUnitUsd?: number;
  aiProvider?: BillingAiProvider;
}): Promise<{
  debitedUsd: number;
  balanceUsd: number;
  unitCostUsd: number;
}> {
  const cfg = await getBillingConfigDto();
  const units = Math.max(1, input.units || 1);
  const unitCostUsd = getUnitCostUsd(
    cfg,
    input.action,
    input.baseAiCostPerUnitUsd ?? 0,
    input.aiProvider === 'DEEPSEEK' ? 'DEEPSEEK' : 'OPENAI',
  );
  const debitedUsd = unitCostUsd * units;
  if (debitedUsd <= 0) {
    return { debitedUsd: 0, balanceUsd: await getUserBalance(input.userId), unitCostUsd };
  }

  const result = await prisma.$transaction(async (tx) => {
    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    if (current < debitedUsd) {
      throw new BillingError(
        `Insufficient balance. Need $${debitedUsd.toFixed(4)}, available $${current.toFixed(4)}.`,
        'INSUFFICIENT_CREDITS',
        402,
      );
    }
    const nextBalance = current - debitedUsd;
    await tx.userCreditBalance.update({
      where: { userId: input.userId },
      data: { balanceUsd: new Prisma.Decimal(nextBalance.toFixed(6)) },
    });
    await tx.creditLedger.create({
      data: {
        userId: input.userId,
        entryType: CreditLedgerEntryType.DEBIT,
        actionType: input.action,
        amountUsd: new Prisma.Decimal(debitedUsd.toFixed(6)),
        balanceAfterUsd: new Prisma.Decimal(nextBalance.toFixed(6)),
        reference: input.reference,
        metadata: input.metadata,
      },
    });
    return { balanceUsd: nextBalance };
  });

  return { debitedUsd, balanceUsd: result.balanceUsd, unitCostUsd };
}

/** Admin-only: debit a user's balance by a fixed amount (e.g. charge/fine). Uses ADJUSTMENT. */
export async function adminDebitUser(input: {
  userId: string;
  amountUsd: number;
  reason: string;
  metadata?: Prisma.InputJsonValue;
}): Promise<{ balanceUsd: number }> {
  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
    throw new BillingError('Amount must be a positive number', 'INVALID_AMOUNT', 400);
  }
  const result = await prisma.$transaction(async (tx) => {
    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    if (current < input.amountUsd) {
      throw new BillingError(
        `Insufficient balance. User has $${current.toFixed(4)}, requested debit $${input.amountUsd.toFixed(4)}.`,
        'INSUFFICIENT_CREDITS',
        402,
      );
    }
    const nextBalance = current - input.amountUsd;
    await tx.userCreditBalance.update({
      where: { userId: input.userId },
      data: { balanceUsd: new Prisma.Decimal(nextBalance.toFixed(6)) },
    });
    await tx.creditLedger.create({
      data: {
        userId: input.userId,
        entryType: CreditLedgerEntryType.DEBIT,
        actionType: CreditActionType.ADJUSTMENT,
        amountUsd: new Prisma.Decimal(input.amountUsd.toFixed(6)),
        balanceAfterUsd: new Prisma.Decimal(nextBalance.toFixed(6)),
        reference: input.reason,
        metadata: input.metadata,
      },
    });
    return { balanceUsd: nextBalance };
  });
  return { balanceUsd: result.balanceUsd };
}

/** Admin-only: set user balance to an exact value. Creates a ledger ADJUSTMENT entry for the difference. */
export async function adminSetBalance(input: {
  userId: string;
  balanceUsd: number;
  reason: string;
  metadata?: Prisma.InputJsonValue;
}): Promise<{ balanceUsd: number }> {
  if (!Number.isFinite(input.balanceUsd) || input.balanceUsd < 0) {
    throw new BillingError('Balance must be a non-negative number', 'INVALID_AMOUNT', 400);
  }
  const result = await prisma.$transaction(async (tx) => {
    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId: input.userId },
      create: { userId: input.userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    const newBalance = Math.round(input.balanceUsd * 1e6) / 1e6;
    await tx.userCreditBalance.update({
      where: { userId: input.userId },
      data: { balanceUsd: new Prisma.Decimal(newBalance.toFixed(6)) },
    });
    const diff = newBalance - current;
    if (diff !== 0) {
      await tx.creditLedger.create({
        data: {
          userId: input.userId,
          entryType: diff > 0 ? CreditLedgerEntryType.CREDIT : CreditLedgerEntryType.DEBIT,
          actionType: CreditActionType.ADJUSTMENT,
          amountUsd: new Prisma.Decimal(Math.abs(diff).toFixed(6)),
          balanceAfterUsd: new Prisma.Decimal(newBalance.toFixed(6)),
          reference: input.reason,
          metadata: input.metadata,
        },
      });
    }
    return { balanceUsd: newBalance };
  });
  return { balanceUsd: result.balanceUsd };
}
