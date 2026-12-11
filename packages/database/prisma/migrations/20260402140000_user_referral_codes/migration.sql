-- Referral: unique code per user + optional referrer at signup; referrer gets 10% of first top-up (handled in app).

ALTER TYPE "CreditActionType" ADD VALUE IF NOT EXISTS 'REFERRAL_BONUS';

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "referral_code" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "referred_by_user_id" TEXT;

UPDATE "users" SET "referral_code" = 'U' || substr(replace(id::text, '-', ''), 1, 12)
WHERE "referral_code" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "users_referral_code_key" ON "users"("referral_code");

ALTER TABLE "users" ALTER COLUMN "referral_code" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_referred_by_user_id_fkey'
  ) THEN
    ALTER TABLE "users" ADD CONSTRAINT "users_referred_by_user_id_fkey"
      FOREIGN KEY ("referred_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "users_referred_by_user_id_idx" ON "users"("referred_by_user_id");
