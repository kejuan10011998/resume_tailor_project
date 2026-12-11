-- Sign-up email verification (token + expiry); existing users treated as already verified.
ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMP(3),
ADD COLUMN "email_verify_token" TEXT,
ADD COLUMN "email_verify_expires" TIMESTAMP(3);

CREATE UNIQUE INDEX "users_email_verify_token_key" ON "users"("email_verify_token");

UPDATE "users" SET "email_verified_at" = "created_at" WHERE "email_verified_at" IS NULL;
