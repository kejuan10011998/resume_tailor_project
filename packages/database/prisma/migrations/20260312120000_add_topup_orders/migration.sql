-- CreateEnum
CREATE TYPE "TopupOrderStatus" AS ENUM ('PENDING', 'COMPLETED', 'EXPIRED');

-- CreateTable
CREATE TABLE "topup_orders" (
    "id" TEXT NOT NULL,
    "order_id" INTEGER NOT NULL,
    "user_id" TEXT NOT NULL,
    "amount_usd" DECIMAL(12,6) NOT NULL,
    "fee_usd" DECIMAL(12,6) NOT NULL,
    "encoded_amount_usdc" DECIMAL(18,10) NOT NULL,
    "payment_address" TEXT NOT NULL,
    "chain_id" INTEGER NOT NULL,
    "status" "TopupOrderStatus" NOT NULL DEFAULT 'PENDING',
    "expiry_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topup_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "topup_orders_order_id_key" ON "topup_orders"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "topup_orders_encoded_amount_usdc_key" ON "topup_orders"("encoded_amount_usdc");

-- CreateIndex
CREATE INDEX "topup_orders_status_expiry_at_idx" ON "topup_orders"("status", "expiry_at");
