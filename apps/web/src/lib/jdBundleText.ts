/**
 * Single-textarea JD editor: structured fields use @key on its own line.
 * The full job description is one block: @jdText (no split sections).
 */

export const JD_BUNDLE_KEYS = [
  'title',
  'company',
  'location',
  'source',
  'jobType',
  'workModel',
  'salaryText',
  'closed',
  'jdText',
] as const;

export type JdBundleKey = (typeof JD_BUNDLE_KEYS)[number];

export type JdBundleParseResult = Partial<Record<JdBundleKey, string>>;

const KEY_SET = new Set<string>(JD_BUNDLE_KEYS);

/** Merge legacy split fields into one blob for the JD body textarea (e.g. after API parse). */
export function mergeJdBodyParts(fields: {
  descriptionText?: string;
  requirementsText?: string;
  responsibilitiesText?: string;
  skillsText?: string;
  benefitsText?: string;
}): string {
  const parts = [
    fields.descriptionText,
    fields.requirementsText,
    fields.responsibilitiesText,
    fields.skillsText,
    fields.benefitsText,
  ].filter((s): s is string => Boolean(s?.trim()));
  return parts.join('\n\n');
}

/** Human-readable labels for the template comment at top of the bundle. */
export const JD_BUNDLE_TEMPLATE_COMMENT = `Paste or edit the job below.
Structured fields use @key on its own line. The entire posting body goes under @jdText.

@title
@company
@location
@source
@jobType          (full_time | part_time | contract | internship | temporary)
@workModel        (onsite | hybrid | remote)
@salaryText
@closed           (yes or no)
@jdText
(paste full description, requirements, etc. here — one block)

--- Example (delete this block and replace with your JD) ---
`;

export function serializeJdBundle(fields: {
  title?: string;
  company?: string;
  location?: string;
  source?: string;
  jobType?: string;
  workModel?: string;
  salaryText?: string;
  closed?: boolean;
  descriptionText?: string;
  requirementsText?: string;
  responsibilitiesText?: string;
  skillsText?: string;
  benefitsText?: string;
}): string {
  const lines: string[] = [];
  const push = (key: JdBundleKey, value: string | number | boolean | undefined) => {
    lines.push(`@${key}`);
    if (value === undefined || value === null) {
      lines.push('');
    } else if (typeof value === 'boolean') {
      lines.push(value ? 'yes' : 'no');
      lines.push('');
    } else {
      const s = String(value).trimEnd();
      lines.push(s);
      lines.push('');
    }
  };

  push('title', fields.title);
  push('company', fields.company);
  push('location', fields.location);
  push('source', fields.source);
  push('jobType', fields.jobType);
  push('workModel', fields.workModel);
  push('salaryText', fields.salaryText);
  push('closed', fields.closed ?? false);
  push('jdText', mergeJdBodyParts(fields));

  return lines.join('\n').replace(/\n+$/, '') + '\n';
}

export function parseJdBundleText(text: string): JdBundleParseResult {
  const raw = text.replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);
  const out: JdBundleParseResult = {};
  let currentKey: JdBundleKey | null = null;
  const buf: string[] = [];

  const flush = () => {
    if (!currentKey) return;
    const body = buf.join('\n').replace(/\n+$/, '');
    out[currentKey] = body;
    buf.length = 0;
  };

  for (const line of lines) {
    const m = line.match(/^@([a-zA-Z]+)\s*$/);
    if (m && KEY_SET.has(m[1])) {
      flush();
      currentKey = m[1] as JdBundleKey;
    } else if (currentKey) {
      buf.push(line);
    }
  }
  flush();
  return out;
}

const JOB_TYPES = new Set(['full_time', 'part_time', 'contract', 'internship', 'temporary']);
const WORK_MODELS = new Set(['onsite', 'hybrid', 'remote']);

export type NormalizedJobPicklists = {
  jobType?: 'full_time' | 'part_time' | 'contract' | 'internship' | 'temporary';
  workModel?: 'onsite' | 'hybrid' | 'remote';
};

/** Normalize free-text or select values to API enums. */
export function normalizeJobPicklists(
  jobTypeRaw?: string,
  workModelRaw?: string,
): NormalizedJobPicklists {
  let jobType: NormalizedJobPicklists['jobType'];
  const jt = String(jobTypeRaw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]/g, '_');
  if (jt && JOB_TYPES.has(jt)) jobType = jt as NormalizedJobPicklists['jobType'];

  let workModel: NormalizedJobPicklists['workModel'];
  const wm = String(workModelRaw ?? '').trim().toLowerCase();
  if (wm && WORK_MODELS.has(wm)) workModel = wm as NormalizedJobPicklists['workModel'];

  return { jobType, workModel };
}

/**
 * Map bundle → row/API fields. Full body → descriptionText only; split fields cleared.
 * Confidence is not read from the bundle (keep from parse / row).
 */
export function bundleToJobFields(bundle: JdBundleParseResult): {
  title?: string;
  company?: string;
  location?: string;
  source?: string;
  salaryText?: string;
  jobType?: NormalizedJobPicklists['jobType'];
  workModel?: NormalizedJobPicklists['workModel'];
  closed?: boolean;
  descriptionText?: string;
  requirementsText?: undefined;
  responsibilitiesText?: undefined;
  skillsText?: undefined;
  benefitsText?: undefined;
} {
  const t = (v: string | undefined) => (v?.trim() ? v.trim() : undefined);
  const title = t(bundle.title);
  const company = t(bundle.company);
  const location = t(bundle.location);
  const source = t(bundle.source);
  const salaryText = t(bundle.salaryText);
  const descriptionText = t(bundle.jdText);

  const { jobType, workModel } = normalizeJobPicklists(bundle.jobType, bundle.workModel);

  let closed: boolean | undefined;
  if (bundle.closed !== undefined) {
    const closedRaw = bundle.closed.trim().toLowerCase();
    if (closedRaw === '') closed = false;
    else
      closed =
        closedRaw === 'yes' ||
        closedRaw === 'true' ||
        closedRaw === '1' ||
        closedRaw === 'y';
  }

  return {
    title,
    company,
    location,
    source,
    salaryText,
    jobType,
    workModel,
    closed,
    descriptionText,
    requirementsText: undefined,
    responsibilitiesText: undefined,
    skillsText: undefined,
    benefitsText: undefined,
  };
}

export type JdQualityRow = {
  title?: string;
  company?: string;
  location?: string;
  source?: string;
  jobType?: string;
  workModel?: string;
  salaryText?: string;
  confidence?: number;
  descriptionText?: string;
  requirementsText?: string;
  responsibilitiesText?: string;
  skillsText?: string;
  benefitsText?: string;
  jdStatus?: string;
};

/**
 * 0–100: half from filled structured fields + one body field, half from JD text length (capped).
 */
export function computeJdQualityPercent(row: JdQualityRow): number | null {
  if (row.jdStatus === 'idle' || row.jdStatus === 'parsing') return null;

  const bodyLen =
    (row.descriptionText?.length ?? 0) +
    (row.requirementsText?.length ?? 0) +
    (row.responsibilitiesText?.length ?? 0) +
    (row.skillsText?.length ?? 0) +
    (row.benefitsText?.length ?? 0);
  const hasBody = bodyLen > 0;

  const filledChecks = [
    !!row.title?.trim(),
    !!row.company?.trim(),
    !!row.location?.trim(),
    !!row.source?.trim(),
    !!row.jobType,
    !!row.workModel,
    !!row.salaryText?.trim(),
    hasBody,
  ];
  const fillRatio = filledChecks.filter(Boolean).length / filledChecks.length;

  const lenRatio = Math.min(1, bodyLen / 3500);

  const score = Math.round(100 * (fillRatio * 0.5 + lenRatio * 0.5));
  return Math.max(0, Math.min(100, score));
}
