-- Speed up POST /tailor/history/latest-for-urls when filtering by job_url IN (...)
CREATE INDEX IF NOT EXISTS "tailor_histories_user_id_base_resume_id_job_url_idx" ON "tailor_histories"("user_id", "base_resume_id", "job_url");
