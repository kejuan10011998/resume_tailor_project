-- AlterTable
ALTER TABLE "billing_configs" ADD COLUMN "deepseek_rate_multiplier" DECIMAL(10,4) NOT NULL DEFAULT 2;
