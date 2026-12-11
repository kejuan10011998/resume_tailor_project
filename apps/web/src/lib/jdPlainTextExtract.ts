/**
 * Best-effort extraction of structured job fields from pasted plain-text JDs.
 * Heuristics are tuned for common shapes: ATS exports (Greenhouse, Lever, Workday),
 * LinkedIn/Indeed-style posts, recruiter emails, and free-form copies.
 *
 * To improve coverage over time, extend the pattern constants below (no ML required).
 */

export type ExtractedJdFromPlainText = {
  title?: string;
  company?: string;
  location?: string;
  /** Select value: full_time | part_time | contract | internship | temporary */
  jobType?: string;
  /** Select value: onsite | hybrid | remote */
  workModel?: string;
  salaryText?: string;
};

// ---------------------------------------------------------------------------
// Label synonyms (pipe-separated for regex alternation). Add variants as you see real pastes.
// ---------------------------------------------------------------------------

const TITLE_LABELS =
  [
    'job title',
    'position title',
    'role title',
    'opening title',
    'posting title',
    'position( name)?',
    'job position',
    'role( name)?',
    'job name',
    'vacancy',
    'opening',
    'requisition title',
    'req( id)? title',
    'opportunity',
    'career opportunity',
    'the role',
    'about the role',
    '\\btitle\\b',
  ].join('|');

const COMPANY_LABELS =
  [
    'company',
    'employer',
    'hiring company',
    'hiring organization',
    'organization',
    'organisation',
    'client',
    'brand',
    'company name',
    'employer name',
    'who we are',
    'about the company',
  ].join('|');

const LOCATION_LABELS =
  [
    'location',
    'work location',
    'job location',
    'office location',
    'job site',
    'work site',
    'workplace',
    'based in',
    'based out of',
    'where',
    'geographic location',
    'region',
    'country',
    'city',
    'office(s)?',
    'site location',
  ].join('|');

const JOB_TYPE_LABELS =
  [
    'employment type',
    'job type',
    'position type',
    'type of employment',
    'work type',
    'contract type',
    'engagement type',
  ].join('|');

const WORK_MODEL_LABELS =
  [
    'work model',
    'work arrangement',
    'work setup',
    'workplace type',
    'remote status',
    'work location type',
    'on[- ]?site/remote',
    'location type',
    'hybrid',
    'remote policy',
  ].join('|');

const SALARY_LABELS =
  [
    'salary',
    'compensation',
    'pay range',
    'pay( scale)?',
    'wage',
    'rate',
    'hourly rate',
    'annual salary',
    'base salary',
    'starting salary',
    'remuneration',
    'package',
  ].join('|');

// ---------------------------------------------------------------------------
// Preprocess: email forwards, markdown noise, normalize unicode punctuation
// ---------------------------------------------------------------------------

function preprocessPastedJd(raw: string): string {
  let t = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

  // Strip common leading email headers (keep body after first blank line block)
  const subjectMatch = t.match(/^subject\s*[:：]\s*(.+)$/im);
  if (/^from\s*:/im.test(t) && subjectMatch) {
    const subj = String(subjectMatch[1] ?? '').trim();
    const bodyStart = t.search(/\n\s*\n/);
    if (bodyStart !== -1) {
      t = t.slice(bodyStart).trim();
    }
    // Prepend synthetic line so Subject can inform title/company heuristics
    if (subj.length > 3 && subj.length < 200) {
      t = `Subject: ${subj}\n\n${t}`;
    }
  }

  t = t.replace(/^[-_=]{3,}\s*forwarded message\s*[-_=]{3,}\s*$/gim, '\n');
  t = t.replace(/^[*_]{2,}[^*_]+[*_]{2}\s*$/gm, '\n');

  return t.trim();
}

/** Match "Label: value" with optional markdown ** around label, EN/CN colon variants */
function labeledValue(text: string, labelPattern: string): string | undefined {
  const inner = `(?:\\*{0,2})?(?:${labelPattern})(?:\\*{0,2})?`;
  const re = new RegExp(
    `^\\s*${inner}\\s*[:：…\\.\\-–—]\\s*(.+?)(?:\\s*)$`,
    'gim',
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    let v = String(m[1] ?? '')
      .trim()
      .replace(/^["'「『]|["'」』]$/g, '');
    v = v.replace(/\s*#+$/, '').trim();
    if (v.length > 0 && v.length < 600) return v;
  }
  return undefined;
}

/** First line(s) only — header area before long JD body */
function headerSlice(text: string, maxLines = 45): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let count = 0;
  for (const line of lines) {
    out.push(line);
    if (line.trim()) count += 1;
    if (count >= maxLines) break;
  }
  return out.join('\n');
}

/** "Senior X | Acme | Remote" style */
function splitPipeHeader(line: string): { a?: string; b?: string; c?: string } {
  const parts = line.split(/\s*[|•·‧｜]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { a: parts[0], b: parts[1], c: parts[2] };
  }
  return {};
}

const ROLEISH =
  /\b(engineer|developer|devops|sre|manager|director|analyst|designer|scientist|specialist|lead|architect|consultant|intern|coordinator|executive|officer|head|vp|vice president|associate|representative|technician|administrator|writer|editor|researcher|nurse|therapist|attorney|counsel|recruiter|sales|marketing|product|data|cloud|security|software|frontend|backend|full[\s-]?stack|ai|ml|machine learning|ux|ui|dba|qa|support|success|operations|finance|accountant|hr|people|talent|nurse|physician|therapist)\b/i;

const LEGAL_SUFFIX = /\b(inc\.?|llc|ltd\.?|limited|corp\.?|corporation|plc|gmbh|ag|s\.?a\.?|pty|pvt|co\.?|company|group|holdings|partners|technologies|solutions|consulting|services)\b/i;

function looksLikeJobTitleLine(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 130) return false;
  if (/^[#*_\-–—\d.\s]+$/.test(t)) return false;
  if (
    /^(we |the |our |this |join |about |overview|description|responsibilities|requirements|qualifications|summary|details)\b/i.test(
      t,
    )
  ) {
    return false;
  }
  if (t.endsWith('.') && t.length > 65) return false;
  return ROLEISH.test(t) || /^[A-Z][^.]{2,88}$/.test(t);
}

function titleFromSubjectLine(line: string): string | undefined {
  const m = line.match(/^subject\s*:\s*(.+)$/i);
  if (!m) return undefined;
  let s = String(m[1] ?? '').trim();
  const hired = s.match(/^(.+?)\s*[-–—|]\s*(.+)$/);
  if (hired?.[1] != null && hired[1].length < 90) s = String(hired[1]).trim();
  const at = s.match(/^(.+?)\s*[@＠]\s*(.+)$/);
  if (at?.[1] != null && at[2] != null) {
    const left = String(at[1]).trim();
    const right = String(at[2]).trim();
    if (looksLikeJobTitleLine(left)) return left;
    if (left.length < 90) return left;
    return right.length < 90 ? right : left;
  }
  return s.length < 120 ? s : undefined;
}

function firstLineTitle(text: string): string | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return undefined;
  if (/^subject\s*:/i.test(lines[0])) {
    const subj = titleFromSubjectLine(lines[0]);
    if (subj) return subj;
  }
  const first = lines[0];
  const pipe = splitPipeHeader(first);
  if (pipe.a && looksLikeJobTitleLine(pipe.a)) return pipe.a;
  if (looksLikeJobTitleLine(first)) return first;
  if (lines.length > 1 && looksLikeJobTitleLine(lines[1])) return lines[1];
  return undefined;
}

function companyFromAtLine(line: string): string | undefined {
  const m = line.match(/\bat\s+([^|•·,]+?)(?:\s*[|•·,]|\s+—|\s+–|\s+-|$)/i);
  if (m?.[1]) {
    const c = String(m[1] ?? '')
      .trim()
      .replace(/^["']|["']$/g, '');
    if (c.length > 1 && c.length < 120) return c;
  }
  return undefined;
}

function companyFromSubjectLine(text: string): string | undefined {
  const m = text.match(/^subject\s*:\s*(.+)$/im);
  if (!m) return undefined;
  const s = String(m[1] ?? '');
  const at = s.match(/^.+?[@＠]\s*(.+)$/);
  if (at?.[1]) {
    const c = String(at[1] ?? '')
      .trim()
      .split(/\s*[-–—|]/)[0]
      .trim();
    if (c.length > 1 && c.length < 120) return c;
  }
  return undefined;
}

function lineAsLocationCandidate(line: string): string | undefined {
  if (line.length < 3 || line.length > 240) return undefined;
  if (
    /remote|hybrid|onsite|on[- ]?site|in[- ]?office|distributed|telecommut|wfh|work\s+from\s+home|united states|u\.s\.a?\.|USA|\bUS\b|worldwide|global|anywhere|multiple\s+locations|^\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*,\s*[A-Z]{2}\b|emea|apac|latam|must\s+be\s+based|eligible\s+to\s+work/i.test(
      line,
    )
  ) {
    return line;
  }
  return undefined;
}

function secondLineCompany(text: string, titleLine?: string): string | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return undefined;
  const L2 = lines[1];
  if (titleLine && L2 === titleLine) return undefined;
  if (L2.length < 2 || L2.length > 100) return undefined;
  if (lineAsLocationCandidate(L2)) return undefined;
  if (ROLEISH.test(L2)) return undefined;
  if (
    /^(requirements|responsibilities|description|overview|about|benefits|qualifications|skills|what\s+you)/i.test(
      L2,
    )
  ) {
    return undefined;
  }
  if (LEGAL_SUFFIX.test(L2) || /^[A-Z][a-zA-Z0-9&\s,'.-]{1,80}$/.test(L2)) {
    return L2;
  }
  return undefined;
}

function mapLabeledJobType(value: string): string | undefined {
  if (value == null || value === '') return undefined;
  const v = value.toLowerCase().replace(/[_\s]+/g, ' ').trim();
  if (/\bintern(ship)?\b/.test(v)) return 'internship';
  if (/\bcontract|1099|w[\s/-]?2|corp[\s-]?to[\s-]?corp|c2c|freelance|consulting engagement\b/.test(v)) {
    return 'contract';
  }
  if (/\btemp(?:orary)?|fixed[\s-]?term|seasonal|short[\s-]?term\b/.test(v)) return 'temporary';
  if (/\bpart[\s-]?time|p\.?t\.?\b/.test(v)) return 'part_time';
  if (/\bfull[\s-]?time|f\.?t\.?e\.?\b|permanent\b/.test(v)) return 'full_time';
  return undefined;
}

function mapLabeledWorkModel(value: string): string | undefined {
  if (value == null || value === '') return undefined;
  const v = value.toLowerCase();
  if (/\bhybrid\b/.test(v)) return 'hybrid';
  if (
    /\bremote|wfh|work\s+from\s+home|virtual|distributed|anywhere|telecommut|fully\s+remote|100%\s*remote\b/.test(
      v,
    )
  ) {
    return 'remote';
  }
  if (/\bon[- ]?site|in[- ]?person|in[- ]?office|office[\s-]?(based|first)|on[- ]?premises\b/.test(v)) {
    return 'onsite';
  }
  return undefined;
}

function extractJobTypeFromLabeled(header: string, fullLower: string): string | undefined {
  const labeled = labeledValue(header, JOB_TYPE_LABELS);
  const fromLabel = labeled ? mapLabeledJobType(labeled) : undefined;
  if (fromLabel) return fromLabel;
  return extractJobTypeFromBody(fullLower);
}

function extractJobTypeFromBody(lower: string): string | undefined {
  if (/\binternship\b|\bintern(?!ational)\b/.test(lower)) return 'internship';
  if (/\bcontract\s+to\s+hire\b|\bcth\b/.test(lower)) return 'contract';
  if (/\b1099\b|\bc2c\b|\bcorp[\s-]to[\s-]corp\b|\bw[\s/-]?2\b/.test(lower)) return 'contract';
  if (/\bcontract(?:or)?\b/.test(lower)) return 'contract';
  if (/\btemporary\b|\btemp\s+(position|role|assignment)\b|\bseasonal\b/.test(lower)) {
    return 'temporary';
  }
  if (/\bpart[\s-]?time\b|\bp\.?t\.?\s+(role|position)\b/.test(lower)) return 'part_time';
  if (/\bfull[\s-]?time\b|\bfte\b|\bpermanent\s+(role|position|employee)\b/.test(lower)) {
    return 'full_time';
  }
  return undefined;
}

function extractWorkModelFromLabeled(header: string, fullLower: string): string | undefined {
  const labeled = labeledValue(header, WORK_MODEL_LABELS);
  const fromLabel = labeled ? mapLabeledWorkModel(labeled) : undefined;
  if (fromLabel) return fromLabel;
  return extractWorkModelFromBody(fullLower);
}

function extractWorkModelFromBody(lower: string): string | undefined {
  if (/\bhybrid\b/.test(lower)) return 'hybrid';
  if (
    /\b(fully\s+remote|100%\s*remote|remote[\s-]?first|work\s+from\s+home|wfh|remote\s*\(|remote\s*only|virtual|distributed\s+team)\b/.test(
      lower,
    ) ||
    /\bremote\b/.test(lower)
  ) {
    return 'remote';
  }
  if (
    /\b(on[\s-]?site|in[\s-]?office|in[\s-]?person|office[\s-]?based|office[\s-]?first|on[\s-]?prem)\b/.test(
      lower,
    )
  ) {
    return 'onsite';
  }
  if (/\b\d+\s*days?\s*(?:a\s*)?(?:week|wk)\s*(?:in\s+(?:the\s+)?office|onsite)\b/.test(lower)) {
    return 'hybrid';
  }
  return undefined;
}

function extractSalary(text: string): string | undefined {
  const patterns: RegExp[] = [
    /\$\s*\d[\d,]*(?:\.\d+)?(?:k|K)?\s*[-–—]\s*\$?\s*\d[\d,]*(?:\.\d+)?(?:k|K)?(?:\s*\/\s*(?:hr|hour|yr|year|annually|annum|mo|month))?/gi,
    /\$\s*\d[\d,]*(?:\.\d+)?(?:k|K)?(?:\s*\/\s*(?:hr|hour|yr|year|mo))?/gi,
    /£\s*\d[\d,]*(?:\.\d+)?(?:k|K)?(?:\s*[-–—]\s*£?\s*\d[\d,]*(?:\.\d+)?(?:k|K)?)?/gi,
    /€\s*\d[\d,]*(?:\.\d+)?(?:k|K)?(?:\s*[-–—]\s*€?\s*\d[\d,]*(?:\.\d+)?(?:k|K)?)?/gi,
    /₹\s*[\d,]+(?:\s*[-–—]\s*₹?\s*[\d,]+)?/gi,
    /(?:USD|EUR|GBP)\s*[\d,]+(?:\s*[-–—]\s*[\d,]+)?/gi,
    /\d{2,3}\s*[-–—]\s*\d{2,3}\s*(?:USD|EUR|GBP)?\s*\/\s*(?:hr|hour)/gi,
    /\d{2,4}\s*[-–—]\s*\d{2,4}\s*k\b/gi,
    /(?:starting|from|up to)\s*(?:at\s*)?\$?\s*[\d,]+(?:k|K|\.\d+)?/gi,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m?.[0]) {
      const s = m[0].replace(/\s+/g, ' ').trim();
      if (s.length >= 3 && s.length < 90) return s;
    }
  }
  const comp = labeledValue(text, SALARY_LABELS);
  if (comp && comp.length < 140) return comp;
  return undefined;
}

function locationFromLabeledOrRemote(text: string, lower: string): string | undefined {
  const loc = labeledValue(text, LOCATION_LABELS);
  if (loc) return loc;
  const pipeFirst = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0];
  if (pipeFirst) {
    const { b, c } = splitPipeHeader(pipeFirst);
    if (c && /remote|hybrid|onsite|on-site|united states|usa|\bUS\b|based|must be|eligible/i.test(c)) {
      return c;
    }
    if (
      b &&
      /remote|hybrid|onsite|on-site|united states|usa|\bUS\b|based|^[A-Z][a-z]+,\s*[A-Z]{2}\b|must be|eligible/i.test(
        b,
      )
    ) {
      return b;
    }
  }
  if (/\bfully\s+remote\b/i.test(text)) return 'Fully remote';
  if (/\b100%\s*remote\b/i.test(text)) return '100% remote';
  if (/\bremote\s*\(/i.test(text)) {
    const m = text.match(/\bremote\s*\(([^)]+)\)/i);
    if (m?.[1]) return `Remote (${m[1].trim()})`;
  }
  return undefined;
}

/**
 * Parse pasted JD plain text. Fields are best-effort; callers should merge into empty form fields only.
 * Never throws — malformed ATS dumps / regex edge cases should not break Save.
 */
export function extractStructuredFieldsFromJdPlainText(text: string): ExtractedJdFromPlainText {
  try {
    const raw = preprocessPastedJd(String(text ?? ''));
    if (raw.length < 20) return {};

    const header = headerSlice(raw, 50);
    const lower = raw.toLowerCase();
    const out: ExtractedJdFromPlainText = {};

    const subjectLine = raw.split(/\r?\n/).find((l) => /^subject\s*:\s*/i.test(l.trim()));
    const titleFromEmail = subjectLine ? titleFromSubjectLine(subjectLine) : undefined;

    out.title =
      labeledValue(raw, TITLE_LABELS) ?? titleFromEmail ?? firstLineTitle(raw);

    const firstLine = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] ?? '';
    out.company =
      labeledValue(raw, COMPANY_LABELS) ??
      companyFromSubjectLine(raw) ??
      companyFromAtLine(firstLine) ??
      secondLineCompany(raw, out.title) ??
      companyFromAtLine(raw.slice(0, 800));

    out.location = locationFromLabeledOrRemote(raw, lower);
    if (!out.location) {
      const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (let i = 1; i < Math.min(lines.length, 14); i++) {
        if (lines[i] === out.company || lines[i] === out.title) continue;
        const hit = lineAsLocationCandidate(lines[i]);
        if (hit) {
          out.location = hit;
          break;
        }
      }
    }

    out.salaryText = extractSalary(raw);

    const jt = extractJobTypeFromLabeled(header, lower);
    if (jt) out.jobType = jt;

    const wm = extractWorkModelFromLabeled(header, lower);
    if (wm) out.workModel = wm;

    return out;
  } catch {
    return {};
  }
}

/**
 * Merge extraction into modal state: only fills empty string fields (and unset selects).
 * Does not change jdBodyText or closed.
 */
export function mergeExtractedIntoJdForm<
  T extends {
    title: string;
    company: string;
    location: string;
    source: string;
    jobType: string;
    workModel: string;
    salaryText: string;
    closed: boolean;
    jdBodyText: string;
  },
>(prev: T, extracted: ExtractedJdFromPlainText): T {
  const empty = (s: string | undefined) => !String(s ?? '').trim();
  return {
    ...prev,
    title:
      empty(prev.title) && extracted.title ? extracted.title : String(prev.title ?? ''),
    company:
      empty(prev.company) && extracted.company ? extracted.company : String(prev.company ?? ''),
    location:
      empty(prev.location) && extracted.location
        ? extracted.location
        : String(prev.location ?? ''),
    salaryText:
      empty(prev.salaryText) && extracted.salaryText
        ? extracted.salaryText
        : String(prev.salaryText ?? ''),
    jobType:
      empty(prev.jobType) && extracted.jobType ? extracted.jobType : String(prev.jobType ?? ''),
    workModel:
      empty(prev.workModel) && extracted.workModel
        ? extracted.workModel
        : String(prev.workModel ?? ''),
  };
}
