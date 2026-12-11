-- AlterTable
ALTER TABLE "users" ADD COLUMN "important_client" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "users_important_client_idx" ON "users"("important_client");
