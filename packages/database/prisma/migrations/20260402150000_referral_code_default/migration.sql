-- Match Prisma @default(uuid()): DB-level default so existing rows and `prisma db push` can add the column safely.
-- Registration still sets a short alphanumeric code in application code.
ALTER TABLE "users" ALTER COLUMN "referral_code" SET DEFAULT gen_random_uuid()::text;
