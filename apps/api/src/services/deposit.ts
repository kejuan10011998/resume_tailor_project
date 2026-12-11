/**
 * Deposit (top-up) flow: BEP-20 USDT on BSC.
 * User creates deposit → sends USDT to our wallet → submits tx hash → we verify on-chain and credit.
 * Deposit wallet: Admin "Payment contract address" (BillingConfig) takes precedence; env DEPOSIT_WALLET as fallback.
 */
import { prisma, Prisma, CreditActionType, CreditLedgerEntryType } from 'database';
import { applyReferrerFirstTopupBonusInTx, getOrCreateBillingConfig } from './billing.js';

const BSC_RPC = process.env.BSC_RPC_URL?.trim() || process.env.DEPOSIT_BSC_RPC_URL?.trim() || 'https://bsc-dataseed.binance.org/';
const DEPOSIT_WALLET_ENV = (process.env.DEPOSIT_WALLET || process.env.DEPOSIT_BSC_WALLET || '').trim().toLowerCase();

/** Resolve deposit wallet: Admin Payment contract address (BillingConfig) if set, else env. */
export async function getDepositWallet(): Promise<string | null> {
  const cfg = await getOrCreateBillingConfig();
  const fromConfig = (cfg.paymentContractAddress ?? '').trim().toLowerCase();
  if (fromConfig) return fromConfig.startsWith('0x') ? fromConfig : `0x${fromConfig}`;
  if (DEPOSIT_WALLET_ENV) return DEPOSIT_WALLET_ENV.startsWith('0x') ? DEPOSIT_WALLET_ENV : `0x${DEPOSIT_WALLET_ENV}`;
  return null;
}
/** USDT BEP-20 on BSC */
const USDT_BEP20 = '0x55d398326f99059ff775485246999027b3197955';
const USDT_DECIMALS = 18;
const MIN_CONFIRMATIONS = 1;
/** Keccak256("Transfer(address,address,uint256)") */
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export class DepositError extends Error {
  code: string;
  statusCode: number;
  constructor(message: string, code: string, statusCode = 400) {
    super(message);
    this.name = 'DepositError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function toComparableAddress(addr: string): string {
  const a = (addr || '').trim().toLowerCase().replace(/^0x/, '');
  return ('0x' + (a.length >= 40 ? a.slice(-40) : a.padStart(40, '0'))).toLowerCase();
}

function parseAmountFromLogData(data: string | undefined): bigint {
  if (!data || data === '0x') return 0n;
  return BigInt(data);
}

async function jsonRpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(BSC_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new DepositError(`RPC HTTP ${res.status}`, 'RPC_ERROR', 502);
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (body.error) throw new DepositError(body.error.message || 'RPC error', 'RPC_ERROR', 502);
  if (body.result === undefined) throw new DepositError('RPC missing result', 'RPC_ERROR', 502);
  return body.result;
}

type ReceiptLog = { address?: string; topics?: string[]; data?: string; blockNumber?: string };

/** Get USDT amount transferred to our wallet in this tx. Returns null if none; logs diagnostics when no match. */
async function getUsdtTransferToWallet(
  txHash: string,
  depositWallet: string
): Promise<{ amountUsd: number; fromAddress: string } | null> {
  const receipt = await jsonRpc<{ status?: string; logs?: ReceiptLog[]; blockNumber?: string }>(
    'eth_getTransactionReceipt',
    [txHash]
  );
  const wallet = toComparableAddress(depositWallet);
  const usdt = toComparableAddress(USDT_BEP20);
  const transferTopicNorm = TRANSFER_TOPIC.toLowerCase();

  if (!receipt) {
    console.warn('[deposit] verify: no receipt for tx (wrong network or invalid hash?)', { txHash: txHash.slice(0, 18) + '...', rpc: BSC_RPC.slice(0, 40) + '...' });
    return null;
  }
  if (receipt.status !== '0x1') {
    console.warn('[deposit] verify: tx failed or reverted', { txHash: txHash.slice(0, 18) + '...', status: receipt.status });
    return null;
  }

  const logs = receipt.logs || [];
  const transferToRecipients: { token: string; to: string; amountRaw?: string }[] = [];
  let totalRaw = 0n;
  let fromAddress = '';

  for (const log of logs) {
    const logAddress = log.address ?? '';
    if (!logAddress) continue;
    const addr = toComparableAddress(logAddress);
    const topics = log.topics || [];
    const topic0 = (topics[0] || '').toLowerCase();
    if (topic0 !== transferTopicNorm) continue;
    const toAddr = topics[2] ? toComparableAddress('0x' + (topics[2].slice(-40) || topics[2])) : '';
    transferToRecipients.push({ token: addr.slice(0, 10) + '...', to: toAddr, amountRaw: log.data?.slice(0, 20) });
    if (addr !== usdt) continue;
    if (toAddr !== wallet) continue;
    totalRaw += parseAmountFromLogData(log.data);
    if (!fromAddress && topics[1]) fromAddress = '0x' + (topics[1].slice(-40) || topics[1]);
  }

  if (totalRaw <= 0n) {
    console.warn('[deposit] verify: no USDT transfer to deposit wallet in receipt', {
      txHash: txHash.slice(0, 18) + '...',
      depositWallet: depositWallet.slice(0, 10) + '...' + depositWallet.slice(-8),
      expectedUsdt: USDT_BEP20.slice(0, 10) + '...',
      logCount: logs.length,
      transferRecipientsSample: transferToRecipients.slice(0, 5),
    });
    return null;
  }
  const amountUsd = Number(totalRaw) / 10 ** USDT_DECIMALS;
  return { amountUsd, fromAddress };
}

function decimalToNumber(v: Prisma.Decimal | number | null | undefined): number {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  return Number(v.toString());
}

/** Create a pending deposit; returns deposit_id, wallet, amount for the user to send. */
export async function createDeposit(userId: string, amountUsd: number): Promise<{
  deposit_id: string;
  wallet: string;
  amount: number;
}> {
  const wallet = await getDepositWallet();
  if (!wallet) throw new DepositError('Deposit wallet not configured. Set Payment contract address in Admin Billing or DEPOSIT_WALLET in env.', 'CONFIG', 500);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) throw new DepositError('Amount must be a positive number', 'INVALID_AMOUNT', 400);

  const rounded = Math.round(amountUsd * 1e6) / 1e6;
  const deposit = await prisma.deposit.create({
    data: {
      userId,
      amountUsd: new Prisma.Decimal(rounded.toFixed(6)),
      status: 'PENDING',
    },
  });
  const walletFormatted = wallet.startsWith('0x') ? wallet : `0x${wallet}`;
  return {
    deposit_id: deposit.id,
    wallet: walletFormatted,
    amount: rounded,
  };
}

/** Verify tx on BSC and credit user if a pending deposit matches the transfer amount. */
export async function verifyDepositByTxHash(
  userId: string,
  txHash: string
): Promise<{ deposit_id: string; amount_usd: number; balance_usd: number }> {
  const hash = (txHash || '').trim();
  if (!hash || !hash.startsWith('0x')) throw new DepositError('Valid tx hash (0x...) is required', 'INVALID_TX_HASH', 400);
  const depositWallet = await getDepositWallet();
  if (!depositWallet) throw new DepositError('Deposit wallet not configured. Set Payment contract address in Admin Billing or DEPOSIT_WALLET in env.', 'CONFIG', 500);

  const existing = await prisma.deposit.findUnique({ where: { txHash: hash } });
  if (existing) {
    if (existing.userId === userId) {
      const balance = await prisma.userCreditBalance.findUnique({ where: { userId } });
      return {
        deposit_id: existing.id,
        amount_usd: decimalToNumber(existing.amountUsd),
        balance_usd: decimalToNumber(balance?.balanceUsd ?? 0),
      };
    }
    throw new DepositError('This transaction was already used for another deposit.', 'TX_ALREADY_USED', 400);
  }

  const transfer = await getUsdtTransferToWallet(hash, depositWallet);
  const walletShort = depositWallet.length >= 10 ? `${depositWallet.slice(0, 8)}…${depositWallet.slice(-6)}` : depositWallet;
  if (!transfer) {
    throw new DepositError(
      `No USDT (BEP-20) transfer to our wallet (${walletShort}) found for this tx. Send USDT on BSC to the exact address shown on the deposit page. Check API logs for details.`,
      'NO_TRANSFER',
      400
    );
  }

  const amountRounded = Math.round(transfer.amountUsd * 1e6) / 1e6;
  const tolerance = 0.000001;
  const pending = await prisma.deposit.findMany({
    where: { userId, status: 'PENDING' },
    orderBy: { createdAt: 'desc' },
  });
  const match = pending.find((d) => Math.abs(decimalToNumber(d.amountUsd) - amountRounded) <= tolerance);
  if (!match) throw new DepositError(`No pending deposit for $${amountRounded.toFixed(6)}. Create a deposit with that amount first, then submit the tx hash.`, 'NO_MATCHING_DEPOSIT', 400);

  const priorConfirmedDeposits = await prisma.deposit.count({
    where: { userId, status: 'CONFIRMED' },
  });
  const isFirstWalletTopup = priorConfirmedDeposits === 0;

  const result = await prisma.$transaction(async (tx) => {
    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId },
      create: { userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    const creditAmount = decimalToNumber(match.amountUsd);
    const nextBalance = current + creditAmount;

    await tx.deposit.update({
      where: { id: match.id },
      data: { txHash: hash, status: 'CONFIRMED' },
    });
    await tx.userCreditBalance.update({
      where: { userId },
      data: { balanceUsd: new Prisma.Decimal(nextBalance.toFixed(6)) },
    });
    await tx.creditLedger.create({
      data: {
        userId,
        entryType: CreditLedgerEntryType.CREDIT,
        actionType: CreditActionType.TOPUP,
        amountUsd: new Prisma.Decimal(creditAmount.toFixed(6)),
        balanceAfterUsd: new Prisma.Decimal(nextBalance.toFixed(6)),
        reference: hash,
        metadata: { depositId: match.id, source: 'deposit.verify' },
      },
    });
    if (isFirstWalletTopup) {
      await applyReferrerFirstTopupBonusInTx(tx, userId, creditAmount);
    }
    return { deposit_id: match.id, amount_usd: creditAmount, balance_usd: nextBalance };
  });

  return result;
}

/** Get deposit config for UI (wallet address, network, token). Uses Admin Payment contract address when set. */
export async function getDepositConfig(): Promise<{ wallet: string; network: string; token: string } | null> {
  const wallet = await getDepositWallet();
  if (!wallet) return null;
  return {
    wallet: wallet.startsWith('0x') ? wallet : `0x${wallet}`,
    network: 'BNB Smart Chain',
    token: 'USDT (BEP-20)',
  };
}

/** List deposits for the user (for UI). */
export async function listDeposits(userId: string, limit = 20) {
  const rows = await prisma.deposit.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  return rows.map((d) => ({
    id: d.id,
    amount_usd: decimalToNumber(d.amountUsd),
    tx_hash: d.txHash,
    status: d.status,
    created_at: d.createdAt,
    updated_at: d.updatedAt,
  }));
}

/** Admin: list deposits with optional status/userId filter, with user. */
export async function listDepositsAdmin(options: {
  status?: 'PENDING' | 'CONFIRMED' | 'FAILED';
  userId?: string;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 20));
  const where: Prisma.DepositWhereInput = {};
  if (options.status) where.status = options.status;
  if (options.userId) where.userId = options.userId;
  const [rows, total] = await Promise.all([
    prisma.deposit.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { id: true, email: true, name: true } } },
    }),
    prisma.deposit.count({ where }),
  ]);
  return {
    items: rows.map((d) => ({
      id: d.id,
      userId: d.userId,
      amountUsd: decimalToNumber(d.amountUsd),
      txHash: d.txHash,
      status: d.status,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      user: d.user,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize) || 1,
  };
}

/** Admin: credit user for a PENDING deposit without on-chain verify. */
export async function confirmDepositByAdmin(depositId: string): Promise<{
  deposit_id: string;
  amount_usd: number;
  balance_usd: number;
  userEmail: string;
}> {
  const deposit = await prisma.deposit.findUnique({
    where: { id: depositId },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!deposit) throw new DepositError('Deposit not found', 'NOT_FOUND', 404);
  if (deposit.status !== 'PENDING') throw new DepositError(`Deposit is not PENDING (status: ${deposit.status})`, 'INVALID_STATUS', 400);

  const amountUsd = decimalToNumber(deposit.amountUsd);
  const userId = deposit.userId;

  const priorConfirmedDeposits = await prisma.deposit.count({
    where: { userId, status: 'CONFIRMED' },
  });
  const isFirstWalletTopup = priorConfirmedDeposits === 0;

  const result = await prisma.$transaction(async (tx) => {
    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId },
      create: { userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    const nextBalance = current + amountUsd;

    await tx.deposit.update({
      where: { id: depositId },
      data: { status: 'CONFIRMED' },
    });
    await tx.userCreditBalance.update({
      where: { userId },
      data: { balanceUsd: new Prisma.Decimal(nextBalance.toFixed(6)) },
    });
    await tx.creditLedger.create({
      data: {
        userId,
        entryType: CreditLedgerEntryType.CREDIT,
        actionType: CreditActionType.TOPUP,
        amountUsd: new Prisma.Decimal(amountUsd.toFixed(6)),
        balanceAfterUsd: new Prisma.Decimal(nextBalance.toFixed(6)),
        reference: 'admin-credit',
        metadata: { depositId, source: 'admin.credit-order' },
      },
    });
    if (isFirstWalletTopup) {
      await applyReferrerFirstTopupBonusInTx(tx, userId, amountUsd);
    }
    return { deposit_id: depositId, amount_usd: amountUsd, balance_usd: nextBalance, userEmail: deposit.user.email };
  });
  return result;
}

/** Admin: verify a tx hash and credit the matching PENDING deposit (any user). */
export async function verifyDepositByTxHashAdmin(txHash: string): Promise<{
  deposit_id: string;
  amount_usd: number;
  balance_usd: number;
  userEmail: string;
}> {
  const depositWallet = await getDepositWallet();
  if (!depositWallet) throw new DepositError('Deposit wallet not configured', 'CONFIG', 500);
  const hash = (txHash || '').trim();
  if (!hash || !hash.startsWith('0x')) throw new DepositError('Valid tx hash (0x...) is required', 'INVALID_TX_HASH', 400);

  const existing = await prisma.deposit.findUnique({ where: { txHash: hash }, include: { user: true } });
  if (existing) {
    if (existing.status === 'CONFIRMED') {
      const balance = await prisma.userCreditBalance.findUnique({ where: { userId: existing.userId } });
      return {
        deposit_id: existing.id,
        amount_usd: decimalToNumber(existing.amountUsd),
        balance_usd: decimalToNumber(balance?.balanceUsd ?? 0),
        userEmail: existing.user.email,
      };
    }
    throw new DepositError('This transaction is already linked to a deposit.', 'TX_ALREADY_USED', 400);
  }

  const transfer = await getUsdtTransferToWallet(hash, depositWallet);
  if (!transfer) throw new DepositError('No USDT transfer to our deposit wallet found for this transaction.', 'NO_TRANSFER', 400);

  const amountRounded = Math.round(transfer.amountUsd * 1e6) / 1e6;
  const tolerance = 0.000001;
  const pending = await prisma.deposit.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: { user: true },
  });
  const match = pending.find((d) => Math.abs(decimalToNumber(d.amountUsd) - amountRounded) <= tolerance);
  if (!match) throw new DepositError(`No pending deposit for $${amountRounded.toFixed(6)}.`, 'NO_MATCHING_DEPOSIT', 400);

  const priorConfirmedDeposits = await prisma.deposit.count({
    where: { userId: match.userId, status: 'CONFIRMED' },
  });
  const isFirstWalletTopup = priorConfirmedDeposits === 0;

  const result = await prisma.$transaction(async (tx) => {
    const balanceRow = await tx.userCreditBalance.upsert({
      where: { userId: match.userId },
      create: { userId: match.userId, balanceUsd: new Prisma.Decimal(0) },
      update: {},
    });
    const current = decimalToNumber(balanceRow.balanceUsd);
    const creditAmount = decimalToNumber(match.amountUsd);
    const nextBalance = current + creditAmount;

    await tx.deposit.update({
      where: { id: match.id },
      data: { txHash: hash, status: 'CONFIRMED' },
    });
    await tx.userCreditBalance.update({
      where: { userId: match.userId },
      data: { balanceUsd: new Prisma.Decimal(nextBalance.toFixed(6)) },
    });
    await tx.creditLedger.create({
      data: {
        userId: match.userId,
        entryType: CreditLedgerEntryType.CREDIT,
        actionType: CreditActionType.TOPUP,
        amountUsd: new Prisma.Decimal(creditAmount.toFixed(6)),
        balanceAfterUsd: new Prisma.Decimal(nextBalance.toFixed(6)),
        reference: hash,
        metadata: { depositId: match.id, source: 'admin.confirm-payment' },
      },
    });
    if (isFirstWalletTopup) {
      await applyReferrerFirstTopupBonusInTx(tx, match.userId, creditAmount);
    }
    return { deposit_id: match.id, amount_usd: creditAmount, balance_usd: nextBalance, userEmail: match.user.email };
  });
  return result;
}
