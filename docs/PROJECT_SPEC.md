# AICraftRP · Resume — Project Specification

## 1. Project Overview

**Company / product:** [AICraftRP](https://www.aicraftrp.com/) — AI software products for real business impact. **Contact:** [contact@aicraftrp.com](mailto:contact@aicraftrp.com).

**Project name:** AICraftRP Resume (this repository: resume tailoring SaaS).

**Goal:** Provide a SaaS platform where users can create custom resume templates and generate AI-tailored resumes and cover letters for multiple job postings (JD links) in one click, achieving **95+ ATS score**, while maintaining user-specific visual style.

**Target Users:**
- Professionals applying for multiple jobs daily
- Users needing ATS-compliant resumes
- Users who want custom visual style resumes beyond standard templates

**Scale Estimate:**
- ~1,000 active users
- Each user generates 100–200 resumes/day → **100k–200k resumes/day** total
- Needs high response speed, cost-efficient OpenAI API usage, and scalable architecture

---

## 2. Core Features

### A. Resume Template Management (FlowCV-style)

- Users can create custom templates:
  - Header, sections (experience, education, skills, etc.)
  - Fonts, colors, spacing, layout, section order
- Templates saved per user
- Users can edit existing templates
- Templates stored in **JSON / structured format** for AI population

### B. AI Tailored Resume Creation

**Input:**
- User selects template
- Uploads original resume(s)
- Provides job descriptions (JD links)

**Output:**
- ATS-optimized resume per JD
- Cover letter per JD
- Optional: highlight relevant skills / keywords automatically

**Requirements:**
- Tailor content while maintaining template style
- Support multi-JD in batch processing
- Target ATS score ≥ 95%
- Ensure conciseness and readability

**OpenAI cost optimization:**
- Store parsed JD text and resume text to preprocess locally
- Use structured prompts to reduce token usage
- Possibly fine-tune GPT on user resume templates (if cost-effective)

### C. Multi-JD Processing

- Users can input multiple JD links
- System fetches job description text automatically
- AI generates resumes & cover letters for all JD links in one request
- Output downloadable in **PDF / DOCX**

### D. Payment & Subscription (Stripe)

- Subscription plans (e.g., Free / Pro / Enterprise)
- Credits for number of resumes per month
- Usage-based billing optional (e.g., pay per resume generated)

---

## 3. System Architecture

| Layer | Choice | Notes |
|-------|--------|------|
| **Frontend** | React / Next.js | SPA + SSR; template editor, WYSIWYG preview, multi-job input, dashboard |
| **Backend** | Node.js (Fastify) | Auth, template CRUD, resume generation orchestration, JD fetch, OpenAI, PDF/DOCX |
| **Database** | PostgreSQL | Users, templates (JSON), usage logs, Stripe webhooks |
| **Queue** | Redis (Bull/BullMQ) | Batch AI requests, async resume generation |
| **AI** | OpenAI GPT API | Tailoring pipeline with token optimization |
| **PDF/DOCX** | PDFKit / Puppeteer, docx.js | Template JSON → render → PDF/DOCX |

---

## 4. Performance Considerations

| Aspect | Approach |
|--------|----------|
| High resume volume | Queue (Redis/Bull) to batch AI requests |
| Response speed | Async processing + progress indicator |
| OpenAI cost | Preprocess text, reduce tokens, structured prompts, cache JD parsing |
| Scalability | Separate services: API, workers, optional PDF service |
| Multi-Job | Parallel async tasks per JD to reduce wait time |

---

## 5. Example User Flow

1. User uploads original resume(s)
2. User creates/selects template
3. User pastes JD links (1–100)
4. User clicks **“Generate Resumes”**
5. System: fetches JD content → preprocesses → AI per JD (batched) → populate template → PDF/DOCX
6. User downloads all resumes & cover letters in one ZIP
7. Stripe logs usage and updates subscription balance

---

## 6. Key Technical Challenges

- **Template fidelity:** JSON-driven templates; spacing, fonts, alignment, bullets
- **ATS optimization:** Keywords + formatting best practices; prompt engineering
- **High concurrency:** Queues + worker nodes + caching for ~200k requests/day
- **Multi-JD efficiency:** Batch processing; cache repeated JDs when possible

---

## 7. MVP Scope

- User registration & login
- Resume template CRUD (FlowCV-style)
- Upload original resume(s)
- Input JD links (multi)
- AI-tailored resume + cover letter generation
- PDF/DOCX output
- Stripe payment integration

---

## 8. Optional Premium Features

- Collaborative template sharing
- Analytics: track which resumes scored better on ATS
- AI suggestions to improve resumes for each job
- Export history / API integration for recruiters
