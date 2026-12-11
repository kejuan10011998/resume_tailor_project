-- AlterTable
ALTER TABLE "parsed_job_caches" ADD COLUMN IF NOT EXISTS "last_parse_cost_usd" DECIMAL(12,6);
