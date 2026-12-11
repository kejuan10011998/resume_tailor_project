-- CreateTable
CREATE TABLE "dashboard_notice_reads" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "notice_id" TEXT NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dashboard_notice_reads_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "dashboard_notice_reads_user_id_notice_id_key" ON "dashboard_notice_reads"("user_id", "notice_id");

CREATE INDEX "dashboard_notice_reads_user_id_idx" ON "dashboard_notice_reads"("user_id");

ALTER TABLE "dashboard_notice_reads" ADD CONSTRAINT "dashboard_notice_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "dashboard_notice_reads" ADD CONSTRAINT "dashboard_notice_reads_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "dashboard_notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
