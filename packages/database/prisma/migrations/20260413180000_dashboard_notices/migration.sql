-- CreateTable
CREATE TABLE "dashboard_notices" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dashboard_notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "dashboard_notices_published_sort_order_idx" ON "dashboard_notices"("published", "sort_order");
