
-- Create enum
DO $$
BEGIN
    CREATE TYPE "TailorHistoryStatus" AS ENUM ('SUCCESS', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Create table
CREATE TABLE "tailor_histories" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "base_resume_id" TEXT,
    "job_id" TEXT,
    "job_url" TEXT,
    "export_folder_name" TEXT,
    "status" "TailorHistoryStatus" NOT NULL,
    "ats_score" INTEGER,
    "has_resume" BOOLEAN NOT NULL DEFAULT false,
    "has_cover_letter" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tailor_histories_pkey" PRIMARY KEY ("id")
);

-- Create indexes
CREATE INDEX "tailor_histories_user_id_created_at_idx"
ON "tailor_histories"("user_id", "created_at");

CREATE INDEX "tailor_histories_status_created_at_idx"
ON "tailor_histories"("status", "created_at");

CREATE INDEX "tailor_histories_user_id_base_resume_id_job_url_idx"
ON "tailor_histories"("user_id", "base_resume_id", "job_url");

-- Create foreign keys
ALTER TABLE "tailor_histories"
ADD CONSTRAINT "tailor_histories_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tailor_histories"
ADD CONSTRAINT "tailor_histories_base_resume_id_fkey"
FOREIGN KEY ("base_resume_id") REFERENCES "resumes"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
