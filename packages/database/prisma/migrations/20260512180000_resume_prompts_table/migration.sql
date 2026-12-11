-- Per-resume tailoring prompt in a dedicated table (1:1 with resumes).

CREATE TABLE "resume_prompts" (
    "id" TEXT NOT NULL,
    "resume_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resume_prompts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "resume_prompts_resume_id_key" ON "resume_prompts"("resume_id");

ALTER TABLE "resume_prompts" ADD CONSTRAINT "resume_prompts_resume_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "resumes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'resumes'
      AND column_name = 'tailor_user_prompt'
  ) THEN
    INSERT INTO "resume_prompts" ("id", "resume_id", "content", "created_at", "updated_at")
    SELECT
        md5(r."id" || ':resume_prompt') AS "id",
        r."id" AS "resume_id",
        r."tailor_user_prompt" AS "content",
        r."created_at" AS "created_at",
        CURRENT_TIMESTAMP(3) AS "updated_at"
    FROM "resumes" r
    WHERE r."tailor_user_prompt" IS NOT NULL
      AND btrim(r."tailor_user_prompt") <> '';

    ALTER TABLE "resumes" DROP COLUMN IF EXISTS "tailor_user_prompt";
  END IF;
END $$;
