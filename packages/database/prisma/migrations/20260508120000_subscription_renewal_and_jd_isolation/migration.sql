-- CreateEnum
CREATE TYPE "SubscriptionBillingCycle" AS ENUM ('MONTHLY', 'YEARLY');

-- AlterEnum
ALTER TYPE "CreditActionType" ADD VALUE 'SUBSCRIPTION_RENEWAL';

-- AlterEnum
ALTER TYPE "UserActionType" ADD VALUE 'SUBSCRIPTION_RENEWED';
ALTER TYPE "UserActionType" ADD VALUE 'SUBSCRIPTION_RENEWAL_FAILED';

-- AlterTable
ALTER TABLE "users" ADD COLUMN "subscription_billing_cycle" "SubscriptionBillingCycle",
ADD COLUMN "subscription_period_end_at" TIMESTAMP(3);

-- Backfill: paid subscribers get a monthly window from migration time (avoids immediate mass downgrade)
UPDATE "users"
SET
  "subscription_billing_cycle" = 'MONTHLY',
  "subscription_period_end_at" = NOW() + INTERVAL '1 month'
WHERE "subscription_plan" IN ('BASIC', 'PRO')
  AND "subscription_period_end_at" IS NULL;

-- CreateIndex
CREATE INDEX "users_subscription_plan_subscription_period_end_at_idx" ON "users"("subscription_plan", "subscription_period_end_at");
