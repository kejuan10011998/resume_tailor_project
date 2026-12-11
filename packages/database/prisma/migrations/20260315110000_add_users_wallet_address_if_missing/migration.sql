-- Add wallet_address to users if missing (repair migration)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "wallet_address" TEXT;
