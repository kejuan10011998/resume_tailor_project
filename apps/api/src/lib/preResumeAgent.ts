import { randomUUID } from 'node:crypto';

export type PreResumeDocument = {
  header: {
    fullName: string;
    headline: string;
    email: string;
    phone?: string;
    location?: string;
    links?: string[];
  };
  summary?: string;
  experience: Array<{
    id: string;
    role: string;
    company: string;
    location?: string;
    start?: string;
    end?: string;
    descriptionHtml?: string;
  }>;
  education: Array<{
    id: string;
    school: string;
    degree?: string;
    start?: string;
    end?: string;
    location?: string;
  }>;
  customSections?: Array<{
    id: string;
    sectionId: string;
    kind: 'normal' | 'skill';
    title: string;
    subtitle?: string;
    start?: string;
    end?: string;
    location?: string;
    descriptionHtml?: string;
    skillLevel?: string;
  }>;
  skillEntries?: Array<{
    id: string;
    skill: string;
    descriptionHtml?: string;
    level?: string;
  }>;
};

export type PreResumeHumanizationOptions = {
  /** Experimental local detector target (0–100). Default 20 when enabled. */
  targetAiScore?: number;
  /** Max detect→rewrite loops. Default 3 when enabled. */
  maxRevisions?: number;
};

export type PreResumeSubmitRequest = {
  profileText: string;
  links?: string[];
  targetRole?: {
    company?: string;
    title?: string;
    jobDescription?: string;
  };
  /** When set, AfterQuery runs detector-driven rewrites after drafting. */
  humanization?: PreResumeHumanizationOptions | false;
};

export type AfterQueryJobStatus = 'queued' | 'running' | 'completed' | 'failed';

/** Editorial workflow stages reported while status is queued/running. */
export type AfterQueryProgressStage =
  | 'researching'
  | 'reviewing'
  | 'revising'
  | 'approved';

export type AfterQueryProgress = {
  stage?: AfterQueryProgressStage | string;
  draftAttempt?: number;
  reviewAttempt?: number;
};

export type AfterQueryErrorIssue = {
  path?: string;
  reason?: string;
  instruction?: string;
};

export type AfterQuerySource = {
  url: string;
  claims: string[];
};

export type AfterQueryHumanizationAttempt = {
  revision?: number;
  aiScore?: number;
  note?: string;
  [key: string]: unknown;
};

/** Local Desklib detector + rewrite summary on completed jobs. */
export type AfterQueryHumanization = {
  detector?: string;
  version?: string;
  originalAiScore?: number;
  finalAiScore?: number;
  targetAiScore?: number;
  targetMet?: boolean;
  calibratedForResumes?: boolean;
  scoreMeaning?: string;
  attempts?: AfterQueryHumanizationAttempt[];
};

export type AfterQueryResult = {
  /** Preferred: structured editor document (new AfterQuery jobs). */
  document?: PreResumeDocument;
  /** Legacy: markdown resume (older completed jobs only). New jobs do not include this. */
  resumeMarkdown?: string;
  researchNotesMarkdown?: string;
  sources?: AfterQuerySource[];
  /** Present when the job ran detector-driven humanization. */
  humanization?: AfterQueryHumanization;
};

export type AfterQueryDetectResult = {
  detector?: string;
  version?: string;
  aiScore?: number;
  chunks?: unknown[];
  tokenCount?: number;
  durationMs?: number;
  aggregation?: string;
  calibratedForResumes?: boolean;
  warning?: string;
  [key: string]: unknown;
};

export type AfterQueryJobError = {
  code?: string;
  message?: string;
  /** Remaining review issues when code is HUMAN_REVIEW_FAILED (or similar). */
  issues?: AfterQueryErrorIssue[];
};

export type AfterQueryJob = {
  id: string;
  status: AfterQueryJobStatus;
  createdAt?: string;
  updatedAt?: string;
  pollUrl?: string;
  progress?: AfterQueryProgress;
  result?: AfterQueryResult;
  error?: AfterQueryJobError;
};

export class PreResumeAgentError extends Error {
  code: string;
  status?: number;
  constructor(message: string, code = 'PRE_RESUME_AGENT_ERROR', status?: number) {
    super(message);
    this.name = 'PreResumeAgentError';
    this.code = code;
    this.status = status;
  }
}

function envTrim(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v || undefined;
}

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function agentBaseUrl(): string {
  const raw =
    envTrim('PRE_RESUME_AGENT_BASE_URL') ||
    envTrim('PRE_RESUME_AGENT_HTTP_URL') ||
    '';
  return raw.replace(/\/$/, '');
}

function agentToken(): string | undefined {
  return envTrim('PRE_RESUME_AGENT_TOKEN') || envTrim('RESUME_API_TOKEN');
}

function authHeaders(token: string | undefined): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function errorFromBody(body: any, fallback: string, status: number): PreResumeAgentError {
  const code = body?.error?.code || body?.code || `PRE_RESUME_HTTP_${status}`;
  let message =
    body?.error?.message || body?.error || body?.message || fallback;
  if (typeof message !== 'string') message = fallback;
  if (status === 429) {
    message = String(message) || 'Too many active research jobs; retry later';
  }
  return new PreResumeAgentError(String(message), String(code), status);
}

function parseProgress(raw: unknown): AfterQueryProgress | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  const progress: AfterQueryProgress = {};
  if (typeof p.stage === 'string' && p.stage.trim()) progress.stage = p.stage.trim();
  if (typeof p.draftAttempt === 'number' && Number.isFinite(p.draftAttempt)) {
    progress.draftAttempt = p.draftAttempt;
  }
  if (typeof p.reviewAttempt === 'number' && Number.isFinite(p.reviewAttempt)) {
    progress.reviewAttempt = p.reviewAttempt;
  }
  return Object.keys(progress).length ? progress : undefined;
}

function parseJobError(raw: unknown): AfterQueryJobError | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Record<string, unknown>;
  const issuesRaw = Array.isArray(e.issues) ? e.issues : [];
  const issues: AfterQueryErrorIssue[] = issuesRaw
    .filter((i) => i && typeof i === 'object')
    .map((i) => {
      const row = i as Record<string, unknown>;
      return {
        ...(typeof row.path === 'string' ? { path: row.path } : {}),
        ...(typeof row.reason === 'string' ? { reason: row.reason } : {}),
        ...(typeof row.instruction === 'string' ? { instruction: row.instruction } : {}),
      };
    })
    .filter((i) => i.path || i.reason || i.instruction);
  return {
    ...(typeof e.code === 'string' ? { code: e.code } : {}),
    ...(typeof e.message === 'string' ? { message: e.message } : {}),
    ...(issues.length ? { issues } : {}),
  };
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function parseHumanization(raw: unknown): AfterQueryHumanization | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const h = raw as Record<string, unknown>;
  const attempts = Array.isArray(h.attempts)
    ? h.attempts.filter((a) => a && typeof a === 'object').map((a) => a as AfterQueryHumanizationAttempt)
    : undefined;
  return {
    ...(typeof h.detector === 'string' ? { detector: h.detector } : {}),
    ...(typeof h.version === 'string' ? { version: h.version } : {}),
    ...(asFiniteNumber(h.originalAiScore) !== undefined
      ? { originalAiScore: asFiniteNumber(h.originalAiScore) }
      : {}),
    ...(asFiniteNumber(h.finalAiScore) !== undefined
      ? { finalAiScore: asFiniteNumber(h.finalAiScore) }
      : {}),
    ...(asFiniteNumber(h.targetAiScore) !== undefined
      ? { targetAiScore: asFiniteNumber(h.targetAiScore) }
      : {}),
    ...(typeof h.targetMet === 'boolean' ? { targetMet: h.targetMet } : {}),
    ...(typeof h.calibratedForResumes === 'boolean'
      ? { calibratedForResumes: h.calibratedForResumes }
      : {}),
    ...(typeof h.scoreMeaning === 'string' ? { scoreMeaning: h.scoreMeaning } : {}),
    ...(attempts?.length ? { attempts } : {}),
  };
}

function normalizeHumanizationPayload(
  raw: PreResumeHumanizationOptions | false | undefined,
): Record<string, number> | undefined {
  if (raw === false || raw === undefined) return undefined;
  const target =
    asFiniteNumber(raw.targetAiScore) !== undefined
      ? Math.max(0, Math.min(100, Math.round(raw.targetAiScore!)))
      : 20;
  const maxRevisions =
    asFiniteNumber(raw.maxRevisions) !== undefined
      ? Math.max(0, Math.min(10, Math.round(raw.maxRevisions!)))
      : 3;
  return { targetAiScore: target, maxRevisions };
}

/** Format humanization scores for admin notes / UI. */
export function formatHumanizationSummary(h: AfterQueryHumanization | undefined): string {
  if (!h) return '';
  const lines = [
    '## Local AI detector (experimental)',
    h.detector ? `- Detector: ${h.detector}` : null,
    h.version ? `- Version: ${h.version}` : null,
    typeof h.originalAiScore === 'number' ? `- Original AI score: ${h.originalAiScore}` : null,
    typeof h.finalAiScore === 'number' ? `- Final AI score: ${h.finalAiScore}` : null,
    typeof h.targetAiScore === 'number' ? `- Target: ${h.targetAiScore}` : null,
    typeof h.targetMet === 'boolean' ? `- Target met: ${h.targetMet ? 'yes' : 'no'}` : null,
    h.scoreMeaning ? `- Meaning: ${h.scoreMeaning}` : null,
    '- Note: local Desklib signal, not ZeroGPT/Solvely and not calibrated authorship probability.',
  ].filter(Boolean);
  return lines.join('\n');
}

/** Submit a research job. Returns immediately (HTTP 202). */
export async function submitPreResumeJob(req: PreResumeSubmitRequest): Promise<AfterQueryJob> {
  const base = agentBaseUrl();
  const token = agentToken();
  if (!base) {
    throw new PreResumeAgentError(
      'PRE_RESUME_AGENT_BASE_URL is not configured',
      'PRE_RESUME_NOT_CONFIGURED',
      503,
    );
  }
  const profileText = String(req.profileText ?? '').trim();
  if (!profileText) {
    throw new PreResumeAgentError('profileText is required', 'PRE_RESUME_NO_PROFILE', 400);
  }

  const links = (req.links ?? [])
    .map((l) => String(l ?? '').trim())
    .filter((l) => /^https?:\/\//i.test(l));

  const payload: Record<string, unknown> = { profileText };
  if (links.length) payload.links = links;
  if (req.targetRole && typeof req.targetRole === 'object') {
    const tr = req.targetRole;
    payload.targetRole = {
      ...(tr.company ? { company: String(tr.company) } : {}),
      ...(tr.title ? { title: String(tr.title) } : {}),
      ...(tr.jobDescription ? { jobDescription: String(tr.jobDescription) } : {}),
    };
  }
  const humanization = normalizeHumanizationPayload(req.humanization);
  if (humanization) payload.humanization = humanization;

  let res: Response;
  try {
    res = await fetch(`${base}/v1/resumes`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new PreResumeAgentError(`Pre-resume submit failed: ${message}`, 'PRE_RESUME_HTTP_ERROR', 502);
  }

  const body = await readJson(res);
  if (res.status !== 202 && !res.ok) {
    throw errorFromBody(body, `Submit failed (${res.status})`, res.status);
  }
  if (!body?.id) {
    throw new PreResumeAgentError('Submit response missing job id', 'PRE_RESUME_BAD_RESPONSE', 502);
  }
  return {
    id: String(body.id),
    status: (body.status as AfterQueryJobStatus) || 'queued',
    pollUrl: body.pollUrl ? String(body.pollUrl) : `/v1/resumes/${body.id}`,
    createdAt: body.createdAt,
  };
}

/** Poll job status (short request). */
export async function getPreResumeJob(jobId: string): Promise<AfterQueryJob> {
  const base = agentBaseUrl();
  const token = agentToken();
  if (!base) {
    throw new PreResumeAgentError(
      'PRE_RESUME_AGENT_BASE_URL is not configured',
      'PRE_RESUME_NOT_CONFIGURED',
      503,
    );
  }
  const id = String(jobId || '').trim();
  if (!id) {
    throw new PreResumeAgentError('job id is required', 'PRE_RESUME_NO_JOB', 400);
  }

  let res: Response;
  try {
    res = await fetch(`${base}/v1/resumes/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: authHeaders(token),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new PreResumeAgentError(`Pre-resume poll failed: ${message}`, 'PRE_RESUME_HTTP_ERROR', 502);
  }

  const body = await readJson(res);
  if (!res.ok) {
    throw errorFromBody(body, `Poll failed (${res.status})`, res.status);
  }

  const resultRaw = body.result;
  let result: AfterQueryResult | undefined;
  if (resultRaw && typeof resultRaw === 'object') {
    const r = resultRaw as Record<string, unknown>;
    result = {
      ...(r.document ? { document: r.document as PreResumeDocument } : {}),
      ...(typeof r.resumeMarkdown === 'string' ? { resumeMarkdown: r.resumeMarkdown } : {}),
      ...(typeof r.researchNotesMarkdown === 'string'
        ? { researchNotesMarkdown: r.researchNotesMarkdown }
        : {}),
      ...(Array.isArray(r.sources) ? { sources: r.sources as AfterQuerySource[] } : {}),
      ...(r.humanization ? { humanization: parseHumanization(r.humanization) } : {}),
    };
  }

  return {
    id: String(body.id || id),
    status: body.status as AfterQueryJobStatus,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
    progress: parseProgress(body.progress),
    result,
    error: parseJobError(body.error),
  };
}

/**
 * Score text with the self-hosted Desklib detector (POST /v1/detect).
 * Experimental local signal — not ZeroGPT/Solvely and not calibrated authorship probability.
 */
export async function detectAiText(text: string): Promise<AfterQueryDetectResult> {
  const base = agentBaseUrl();
  const token = agentToken();
  if (!base) {
    throw new PreResumeAgentError(
      'PRE_RESUME_AGENT_BASE_URL is not configured',
      'PRE_RESUME_NOT_CONFIGURED',
      503,
    );
  }
  const trimmed = String(text ?? '').trim();
  if (!trimmed) {
    throw new PreResumeAgentError('text is required for detection', 'PRE_RESUME_NO_TEXT', 400);
  }

  let res: Response;
  try {
    res = await fetch(`${base}/v1/detect`, {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ text: trimmed }),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new PreResumeAgentError(`Detect request failed: ${message}`, 'PRE_RESUME_HTTP_ERROR', 502);
  }

  const body = await readJson(res);
  if (!res.ok) {
    throw errorFromBody(body, `Detect failed (${res.status})`, res.status);
  }
  return body as AfterQueryDetectResult;
}

function mdInlineToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function paragraphsToHtml(lines: string[]): string | undefined {
  const chunks: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (!buf.length) return;
    const joined = buf.join(' ').trim();
    if (joined) chunks.push(`<p>${mdInlineToHtml(joined)}</p>`);
    buf = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      flush();
      chunks.push(`<p>${mdInlineToHtml(line.replace(/^[-*•]\s+/, '• '))}</p>`);
      continue;
    }
    buf.push(line);
  }
  flush();
  return chunks.length ? chunks.join('') : undefined;
}

function splitSections(markdown: string): { title: string; body: string[] }[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: { title: string; body: string[] }[] = [];
  let current = { title: '__preamble__', body: [] as string[] };
  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)\s*$/);
    const h1 = line.match(/^#\s+(.+)\s*$/);
    if (h2) {
      sections.push(current);
      current = { title: h2[1].trim(), body: [] };
      continue;
    }
    if (h1 && current.title === '__preamble__' && current.body.length === 0) {
      current = { title: '__name__', body: [h1[1].trim()] };
      continue;
    }
    if (h1) {
      sections.push(current);
      current = { title: '__name__', body: [h1[1].trim()] };
      continue;
    }
    current.body.push(line);
  }
  sections.push(current);
  return sections.filter((s) => s.title === '__name__' || s.body.some((l) => l.trim()));
}

function parseExperienceBlock(block: string[]): PreResumeDocument['experience'][number] | null {
  const nonEmpty = block.map((l) => l.trim()).filter(Boolean);
  if (!nonEmpty.length) return null;
  const header = nonEmpty[0].replace(/^[-*•]\s+/, '');
  // Patterns: "Role — Company (2020–Present)" / "Role at Company | 2020-2022" / "**Role**, Company"
  let role = header;
  let company = '';
  let start: string | undefined;
  let end: string | undefined;
  let location: string | undefined;

  const dateMatch = header.match(/\(([^)]*?\d{4}[^)]*)\)\s*$/) || header.match(/\|\s*([^|]*\d{4}[^|]*)$/);
  if (dateMatch) {
    const range = dateMatch[1].replace(/[–—]/g, '-');
    const parts = range.split(/\s*-\s*/).map((p) => p.trim());
    start = parts[0] || undefined;
    end = parts[1] || undefined;
    role = header.slice(0, dateMatch.index).trim();
  }

  const sep = role.split(/\s+[—–\-]\s+|\s+at\s+|\s+\|\s+/i);
  if (sep.length >= 2) {
    role = sep[0].replace(/\*+/g, '').trim();
    company = sep.slice(1).join(' - ').replace(/\*+/g, '').trim();
  } else {
    role = role.replace(/\*+/g, '').trim();
  }

  // Second line sometimes company / location
  let descStart = 1;
  if (nonEmpty[1] && !/^[-*•]/.test(nonEmpty[1]) && nonEmpty[1].length < 120 && !company) {
    company = nonEmpty[1].replace(/\*+/g, '').trim();
    descStart = 2;
  }

  const descriptionHtml = paragraphsToHtml(nonEmpty.slice(descStart));
  return {
    id: newId('exp'),
    role: role || 'Role',
    company: company || '',
    location,
    start,
    end,
    descriptionHtml,
  };
}

function parseEducationBlock(block: string[]): PreResumeDocument['education'][number] | null {
  const nonEmpty = block.map((l) => l.trim()).filter(Boolean);
  if (!nonEmpty.length) return null;
  const header = nonEmpty[0].replace(/^[-*•]\s+/, '').replace(/\*+/g, '').trim();
  let school = header;
  let degree: string | undefined;
  let start: string | undefined;
  let end: string | undefined;

  const dateMatch = header.match(/\(([^)]*?\d{4}[^)]*)\)\s*$/);
  if (dateMatch) {
    const range = dateMatch[1].replace(/[–—]/g, '-');
    const parts = range.split(/\s*-\s*/).map((p) => p.trim());
    start = parts[0] || undefined;
    end = parts[1] || undefined;
    school = header.slice(0, dateMatch.index).trim();
  }
  const parts = school.split(/\s+[—–\-]\s+|\s+\|\s+/);
  if (parts.length >= 2) {
    degree = parts[0].trim();
    school = parts.slice(1).join(' - ').trim();
  }

  return {
    id: newId('edu'),
    school: school || header,
    degree,
    start,
    end,
  };
}

function splitBlocks(body: string[]): string[][] {
  const blocks: string[][] = [];
  let cur: string[] = [];
  for (const line of body) {
    if (!line.trim()) {
      if (cur.length) {
        blocks.push(cur);
        cur = [];
      }
      continue;
    }
    // New entry often starts with bold/heading-ish or bullet
    if (cur.length && (/^\*\*/.test(line.trim()) || /^###\s/.test(line.trim()))) {
      blocks.push(cur);
      cur = [line];
      continue;
    }
    cur.push(line);
  }
  if (cur.length) blocks.push(cur);
  return blocks;
}

/**
 * Convert AfterQuery resumeMarkdown into our ResumeDocument shape for the editor.
 */
export function resumeMarkdownToDocument(
  markdown: string,
  fallbackLinks: string[] = [],
): PreResumeDocument {
  const sections = splitSections(markdown || '');
  const nameSec = sections.find((s) => s.title === '__name__');
  const fullName = (nameSec?.body[0] || 'Untitled').trim();

  const byTitle = (re: RegExp) =>
    sections.find((s) => re.test(s.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()));

  const summarySec = byTitle(/^(professional )?summary|profile|about/);
  const expSec = byTitle(/^experience|work|employment|professional experience/);
  const eduSec = byTitle(/^education/);
  const skillsSec = byTitle(/^skills|technical skills|technologies/);
  const contactSec = byTitle(/^contact|details/);

  let email = '';
  let phone: string | undefined;
  let location: string | undefined;
  let headline = '';
  const links = [...fallbackLinks];

  const contactLines = [
    ...(nameSec?.body.slice(1) || []),
    ...(contactSec?.body || []),
    ...(sections.find((s) => s.title === '__preamble__')?.body || []),
  ];
  for (const line of contactLines) {
    const t = line.trim();
    if (!t) continue;
    const em = t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (em) email = em[0];
    const ph = t.match(/(\+?\d[\d\s().-]{7,}\d)/);
    if (ph) phone = ph[1].trim();
    const url = t.match(/https?:\/\/\S+/i);
    if (url && !links.includes(url[0])) links.push(url[0].replace(/[),.;]+$/, ''));
    if (!headline && t.length < 100 && !em && !url && !/^#/.test(t) && !/@/.test(t)) {
      headline = t.replace(/^[-*|]\s*/, '');
    }
    if (/,\s*[A-Z]{2}\b|Remote|United States|USA|UK|Canada/i.test(t) && t.length < 80) {
      location = t;
    }
  }

  const experience = expSec
    ? splitBlocks(expSec.body)
        .map(parseExperienceBlock)
        .filter((x): x is NonNullable<typeof x> => !!x)
    : [];

  const education = eduSec
    ? splitBlocks(eduSec.body)
        .map(parseEducationBlock)
        .filter((x): x is NonNullable<typeof x> => !!x)
    : [];

  let skillEntries: PreResumeDocument['skillEntries'];
  if (skillsSec) {
    const items: string[] = [];
    for (const line of skillsSec.body) {
      const t = line.trim();
      if (!t) continue;
      if (/^[-*•]/.test(t)) items.push(t.replace(/^[-*•]\s+/, '').replace(/\*+/g, '').trim());
      else {
        for (const part of t.split(/[,|;]+/)) {
          const p = part.replace(/\*+/g, '').trim();
          if (p) items.push(p);
        }
      }
    }
    if (items.length) {
      skillEntries = items.slice(0, 40).map((skill) => ({ id: newId('skill'), skill }));
    }
  }

  const summary = summarySec ? summarySec.body.map((l) => l.trim()).filter(Boolean).join(' ') : undefined;

  // Extra markdown sections → customSections
  const known = new Set(
    [nameSec, summarySec, expSec, eduSec, skillsSec, contactSec, sections.find((s) => s.title === '__preamble__')]
      .filter(Boolean)
      .map((s) => s!.title),
  );
  const customSections: NonNullable<PreResumeDocument['customSections']> = [];
  for (const sec of sections) {
    if (known.has(sec.title) || sec.title.startsWith('__')) continue;
    const html = paragraphsToHtml(sec.body);
    if (!html) continue;
    customSections.push({
      id: newId('custom'),
      sectionId: sec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom',
      kind: 'normal',
      title: sec.title,
      descriptionHtml: html,
    });
  }

  return {
    header: {
      fullName: fullName || 'Untitled',
      headline,
      email,
      phone,
      location,
      links: links.length ? links : undefined,
    },
    summary,
    experience,
    education,
    skillEntries,
    customSections: customSections.length ? customSections : undefined,
  };
}

const ALLOWED_HTML_TAGS = new Set(['p', 'ul', 'li', 'strong', 'em']);

/** Strip attributes and disallowed tags from description HTML. */
export function sanitizeResumeHtml(html: string | undefined): string | undefined {
  if (!html || typeof html !== 'string') return undefined;
  const trimmed = html.trim();
  if (!trimmed) return undefined;
  // Remove attributes on any tag.
  let out = trimmed.replace(/<\/?([a-zA-Z0-9]+)(\s[^>]*)?>/g, (full, tag: string, attrs?: string) => {
    const name = tag.toLowerCase();
    const closing = full.startsWith('</');
    if (!ALLOWED_HTML_TAGS.has(name)) return '';
    return closing ? `</${name}>` : `<${name}>`;
  });
  out = out.replace(/&nbsp;/g, ' ').trim();
  return out || undefined;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
}

function asOptionalString(v: unknown): string | undefined {
  const s = asString(v);
  return s ? s : undefined;
}

/** Normalize agent/API JSON into a safe ResumeDocument for the editor. */
export function normalizePreResumeDocument(
  raw: unknown,
  fallbackLinks: string[] = [],
): PreResumeDocument {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PreResumeAgentError('Resume document was missing or invalid', 'PRE_RESUME_BAD_DOCUMENT');
  }
  const src = raw as Record<string, unknown>;
  const headerIn =
    src.header && typeof src.header === 'object' && !Array.isArray(src.header)
      ? (src.header as Record<string, unknown>)
      : {};

  const linksFromHeader = Array.isArray(headerIn.links)
    ? headerIn.links.map(asString).filter(Boolean)
    : [];
  const links = linksFromHeader.length
    ? linksFromHeader
    : fallbackLinks.filter((l) => /^https?:\/\//i.test(l));

  const experienceIn = Array.isArray(src.experience) ? src.experience : [];
  const educationIn = Array.isArray(src.education) ? src.education : [];
  const skillsIn = Array.isArray(src.skillEntries) ? src.skillEntries : [];
  const customIn = Array.isArray(src.customSections) ? src.customSections : [];

  return {
    header: {
      fullName: asString(headerIn.fullName) || 'Untitled',
      headline: asString(headerIn.headline),
      email: asString(headerIn.email),
      phone: asOptionalString(headerIn.phone),
      location: asOptionalString(headerIn.location),
      links: links.length ? links : undefined,
    },
    summary: asOptionalString(src.summary),
    experience: experienceIn.map((row: any) => ({
      id: asString(row?.id) || newId('exp'),
      role: asString(row?.role),
      company: asString(row?.company),
      location: asOptionalString(row?.location),
      start: asOptionalString(row?.start),
      end: asOptionalString(row?.end),
      descriptionHtml: sanitizeResumeHtml(asOptionalString(row?.descriptionHtml)),
    })),
    education: educationIn.map((row: any) => ({
      id: asString(row?.id) || newId('edu'),
      school: asString(row?.school),
      degree: asOptionalString(row?.degree),
      start: asOptionalString(row?.start),
      end: asOptionalString(row?.end),
      location: asOptionalString(row?.location),
    })),
    skillEntries: skillsIn.length
      ? skillsIn.map((row: any) => ({
          id: asString(row?.id) || newId('skill'),
          skill: asString(row?.skill ?? row?.title),
          descriptionHtml: sanitizeResumeHtml(asOptionalString(row?.descriptionHtml)),
          level: asOptionalString(row?.level ?? row?.skillLevel),
        }))
      : undefined,
    customSections: customIn.length
      ? customIn.map((row: any) => ({
          id: asString(row?.id) || newId('custom'),
          sectionId:
            asString(row?.sectionId)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '') || 'custom',
          kind: row?.kind === 'skill' ? ('skill' as const) : ('normal' as const),
          title: asString(row?.title),
          subtitle: asOptionalString(row?.subtitle),
          start: asOptionalString(row?.start),
          end: asOptionalString(row?.end),
          location: asOptionalString(row?.location),
          descriptionHtml: sanitizeResumeHtml(asOptionalString(row?.descriptionHtml)),
          skillLevel: asOptionalString(row?.skillLevel),
        }))
      : undefined,
  };
}

/** Prefer result.document; fall back to legacy resumeMarkdown conversion. */
export function documentFromAfterQueryResult(
  result: AfterQueryResult | undefined,
  fallbackLinks: string[] = [],
): PreResumeDocument {
  if (!result) {
    throw new PreResumeAgentError('Job result was empty', 'PRE_RESUME_BAD_RESPONSE');
  }
  if (result.document) {
    return normalizePreResumeDocument(result.document, fallbackLinks);
  }
  if (result.resumeMarkdown?.trim()) {
    return resumeMarkdownToDocument(result.resumeMarkdown, fallbackLinks);
  }
  throw new PreResumeAgentError(
    'Completed job has no result.document (legacy resumeMarkdown is no longer returned for new jobs)',
    'PRE_RESUME_BAD_RESPONSE',
  );
}

const CUSTOM_SECTION_LABELS: Record<string, string> = {
  projects: 'Projects',
  certifications: 'Certifications',
  awards: 'Awards',
  publications: 'Publications',
  languages: 'Languages',
};

/**
 * Ensure template snapshot sections include visible custom sections for any
 * customSections.sectionId present in the document (e.g. projects, awards).
 */
export function ensureTemplateSectionsForDocument(
  schema: Record<string, any>,
  document: PreResumeDocument,
): Record<string, any> {
  const sections: Array<Record<string, any>> = Array.isArray(schema?.sections)
    ? schema.sections.map((s: any) => ({ ...s }))
    : [
        { id: 'header', type: 'header', label: 'Personal Details', order: 0, visible: true },
        { id: 'summary', type: 'summary', label: 'Profile', order: 1, visible: true },
        { id: 'experience', type: 'experience', label: 'Professional Experience', order: 2, visible: true },
        { id: 'education', type: 'education', label: 'Education', order: 3, visible: true },
        { id: 'skills', type: 'skills', label: 'Skills', order: 4, visible: true },
      ];

  const byId = new Set(sections.map((s) => String(s.id)));
  let maxOrder = sections.reduce((m, s) => Math.max(m, Number(s.order) || 0), 0);

  // Ensure skills section exists when skillEntries are present.
  if (document.skillEntries?.length && !byId.has('skills')) {
    maxOrder += 1;
    sections.push({ id: 'skills', type: 'skills', label: 'Skills', order: maxOrder, visible: true });
    byId.add('skills');
  }

  const needed = new Set(
    (document.customSections ?? [])
      .map((c) => c.sectionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  for (const sectionId of needed) {
    if (byId.has(sectionId)) continue;
    maxOrder += 1;
    const label =
      CUSTOM_SECTION_LABELS[sectionId] ||
      sectionId.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    sections.push({
      id: sectionId,
      type: 'custom',
      label,
      order: maxOrder,
      visible: true,
      fieldKey: sectionId,
    });
    byId.add(sectionId);
  }

  return { ...schema, sections };
}
