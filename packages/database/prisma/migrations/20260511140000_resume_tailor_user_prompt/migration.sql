-- Column may already exist from `db push`; keep migration idempotent for CI and local DBs.
ALTER TABLE "resumes" ADD COLUMN IF NOT EXISTS "tailor_user_prompt" TEXT;
