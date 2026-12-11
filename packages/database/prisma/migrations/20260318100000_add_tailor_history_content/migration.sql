-- Persist tailored resume, cover letter, and JD text in tailor_histories for recovery and download from history
ALTER TABLE "tailor_histories" ADD COLUMN IF NOT EXISTS "tailored_resume_json" TEXT;
ALTER TABLE "tailor_histories" ADD COLUMN IF NOT EXISTS "cover_letter" TEXT;
ALTER TABLE "tailor_histories" ADD COLUMN IF NOT EXISTS "jd_text" TEXT;
