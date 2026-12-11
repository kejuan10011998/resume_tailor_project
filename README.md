# AICraftRP · Resume (production app)

SaaS platform for **[AICraftRP](https://www.aicraftrp.com/)** — custom resume templates and **AI-tailored resumes and cover letters** for multiple job postings in one click (95+ ATS targeting). **Contact:** [contact@aicraftrp.com](mailto:contact@aicraftrp.com).

## Quick start (Windows, no Docker)

```bash
npm install
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env

# 1) Ensure PostgreSQL is running locally (see below)
# 2) Create DB tables (run once)
npm run db:push:retry --workspace=api

# Start apps
npm run dev        # Next.js frontend (http://localhost:3000)
npm run dev:api    # API (http://localhost:4000) - separate terminal
```

Then open `http://localhost:3000` and sign up.

### Access from another device (same Wi‑Fi / LAN)

1. Start the app as above (`npm run dev` and `npm run dev:api` in two terminals). Both servers already listen on all interfaces (`0.0.0.0`).
2. Find your computer’s local IP (e.g. **Windows**: `ipconfig` → IPv4 address; **Mac/Linux**: `ifconfig` or `ip addr`).
3. In `apps/web/.env.local` set (replace `YOUR_IP` with that IP, e.g. `192.168.1.100`):
   - `NEXT_PUBLIC_APP_URL=http://YOUR_IP:3000`
   - `NEXT_PUBLIC_API_URL=http://YOUR_IP:4000`
   - `NEXTAUTH_URL=http://YOUR_IP:3000`
4. Restart the web app (`npm run dev`), then on the other device open **http://YOUR_IP:3000**.

## MVP flow (user perspective)

1. Sign up / log in
2. Create/select a template (FlowCV-style)
3. Upload original resume(s)
4. Paste JD links (1–100)
5. Click **Generate Resumes**
6. System fetches JD text → tailors resume + cover letter per JD → renders PDF/DOCX
7. Download outputs (ZIP) and view history/usage

## MVP scope

- [x] User registration & login (NextAuth + API JWT)
- [x] Database schema (PostgreSQL + Prisma)
- [x] Protected API routes (templates/usage/generate-resume)
- [ ] Resume template CRUD UI (FlowCV-style editor)
- [ ] Upload original resume(s)
- [ ] Multi-JD input + batch generation orchestration
- [ ] PDF/DOCX rendering + downloads
- [ ] Stripe subscription + credits + webhooks

## Local PostgreSQL setup (no Docker)

1. Install PostgreSQL 16+ (Windows installer) and ensure the **PostgreSQL service** is running.
2. Create the DB + user (in pgAdmin or `psql`), matching `apps/api/.env`:

```sql
CREATE USER "user" WITH PASSWORD 'password';
CREATE DATABASE "resumetailor" OWNER "user";
GRANT ALL PRIVILEGES ON DATABASE "resumetailor" TO "user";
```

3. Confirm `apps/api/.env` has:

```txt
DATABASE_URL=postgresql://user:password@localhost:5432/resumetailor
```

If Prisma shows **P1001**, Postgres is not reachable at `localhost:5432` (service not running, port mismatch, or `DATABASE_URL` incorrect).

## Prisma on Windows (EBUSY)

If you see Prisma engine download errors like **EBUSY**:
- Close all terminals (and stop dev servers)
- Close Cursor (optional but helps)
- Add `F:\tailored` to **Windows Defender** exclusions
- Delete `node_modules\@prisma\engines`
- Re-run:

```bash
npm run db:push:retry --workspace=api
```

## Monorepo layout

| Path | Purpose |
|------|--------|
| `apps/web` | Next.js app — template editor UI, NextAuth, dashboard |
| `apps/api` | Node/Fastify API — auth (JWT), templates, usage, generate-resume |
| `packages/shared` | Shared types, template schema |
| `packages/database` | Prisma schema + client (users, templates, resumes, usage_logs) |

## Environment variables

**`apps/web/.env.local`**
- `NEXT_PUBLIC_API_URL` (recommend `http://127.0.0.1:4000` on Windows to avoid IPv6 `::1` issues)
- `NEXTAUTH_SECRET`
- `NEXTAUTH_URL` (default `http://localhost:3000`)

**`apps/api/.env`**
- `DATABASE_URL`
- `JWT_SECRET`
- `REDIS_URL`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- `OPENAI_API_KEY` (optional fallback; an OpenAI key saved in Admin overrides this)
- `DEEPSEEK_API_KEY` (optional fallback; a DeepSeek key saved in Admin overrides this)
- `JD_AI_PRIMARY_MODEL` (optional, default `gpt-4.1-mini` – small/cheap)
- `JD_AI_FALLBACK_MODEL` (optional, default `gpt-4.1` – only used on low-confidence results)

## Available API endpoints (current)

- `GET /health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET/POST/PATCH/DELETE /api/templates` (JWT required)
- `GET /api/usage` (JWT required)
- `POST /api/generate-resume` (JWT required; currently queued placeholder)

## Resume style sync (Editor ↔ Preview ↔ PDF/DOCX)

**Any style you add in the resume design editor must be implemented in all three places:** (1) resume preview in the editor, (2) PDF download, (3) DOCX download. Otherwise the preview and downloaded files will not match.

- **Rule**: `.cursor/rules/resume-style-sync.mdc` — enforced when editing the listed files.
- **Reference**: `docs/RESUME-STYLE-SYNC.md` — list of current styles and exact files to update when adding or changing a style.

## Notes

See `docs/PROJECT_SPEC.md` for the full product and architecture spec.
