-- CreateEnum
CREATE TYPE "BillingPricingMode" AS ENUM ('FIXED', 'RATE');

-- CreateEnum
CREATE TYPE "CreditLedgerEntryType" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "CreditActionType" AS ENUM ('JD_PARSE', 'RESUME_TAILOR', 'TOPUP', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PaymentTxStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "wallet_address" TEXT;

-- CreateTable
CREATE TABLE "billing_configs" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "chain_id" INTEGER NOT NULL DEFAULT 8453,
    "usdc_token_address" TEXT NOT NULL,
    "payment_contract_address" TEXT NOT NULL,
    "pricing_mode" "BillingPricingMode" NOT NULL DEFAULT 'FIXED',
    "fixed_jd_parse_usd" DECIMAL(12,6) NOT NULL DEFAULT 0.007,
    "fixed_resume_tailor_usd" DECIMAL(12,6) NOT NULL DEFAULT 0.0028,
    "rate_multiplier" DECIMAL(10,4) NOT NULL DEFAULT 2,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_credit_balances" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "balance_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_credit_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_ledgers" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "entry_type" "CreditLedgerEntryType" NOT NULL,
    "action_type" "CreditActionType",
    "amount_usd" DECIMAL(12,6) NOT NULL,
    "balance_after_usd" DECIMAL(12,6),
    "reference" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_txs" (
    "id" TEXT NOT NULL,
    "tx_hash" TEXT NOT NULL,
    "chain_id" INTEGER NOT NULL,
    "from_address" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "token_address" TEXT NOT NULL,
    "amount_token" DECIMAL(36,18) NOT NULL,
    "amount_usd" DECIMAL(12,6) NOT NULL,
    "status" "PaymentTxStatus" NOT NULL DEFAULT 'PENDING',
    "confirmations" INTEGER NOT NULL DEFAULT 0,
    "user_id" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_txs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_wallet_address_idx" ON "users"("wallet_address");

-- CreateIndex
CREATE UNIQUE INDEX "user_credit_balances_user_id_key" ON "user_credit_balances"("user_id");

-- CreateIndex
CREATE INDEX "user_credit_balances_updated_at_idx" ON "user_credit_balances"("updated_at");

-- CreateIndex
CREATE INDEX "credit_ledgers_user_id_created_at_idx" ON "credit_ledgers"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "credit_ledgers_action_type_created_at_idx" ON "credit_ledgers"("action_type", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_txs_tx_hash_key" ON "payment_txs"("tx_hash");

-- CreateIndex
CREATE INDEX "payment_txs_user_id_created_at_idx" ON "payment_txs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_txs_status_created_at_idx" ON "payment_txs"("status", "created_at");

-- AddForeignKey
ALTER TABLE "user_credit_balances" ADD CONSTRAINT "user_credit_balances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledgers" ADD CONSTRAINT "credit_ledgers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_txs" ADD CONSTRAINT "payment_txs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
