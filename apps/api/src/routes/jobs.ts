import type { FastifyInstance } from 'fastify';
import { load, type CheerioAPI } from 'cheerio';
import fetch from 'node-fetch';
import RedisModule from 'ioredis';
import {
  prisma,
  Prisma,
  UserActionType,
  CreditActionType,
  TailorHistoryStatus,
} from 'database';
import {
  extractJobWithAiDetailed,
  hasAiClientForProvider,
  normalizeProvider,
  type AiProvider,
} from '../lib/aiClient.js';
import { userHasPremiumGenerateFeatures } from '../lib/importantClient.js';
import { requireAuth } from '../middleware/requireAuth.js';
import type { AuthenticatedRequest } from '../middleware/requireAuth.js';
import { isAdminEmail } from '../middleware/requireAdmin.js';
import unfluff from 'unfluff';
import { logAiUsage, logUserAction, type AiUsageCost } from '../services/telemetry.js';
import { BillingError, debitUserCredits, getBillingConfigDto, getUserBalance } from '../services/billing.js';
/** Minimum balance required per JD parse (USD). User must have at least n * this before parsing n URLs. */
const MIN_BALANCE_PER_PARSE_USD = 0.02;
/** Maximum job links or tailor jobs per batch (enforced in API and frontend). */
const MAX_BATCH_SIZE = 200;
const PARSED_JD_CACHE_RETENTION_DAYS = Math.max(
  1,
  Number(process.env.PARSED_JD_CACHE_RETENTION_DAYS ?? 60) || 60,
);
const PARSED_JD_CACHE_MAX_PER_USER = Math.max(
  100,
  Number(process.env.PARSED_JD_CACHE_MAX_PER_USER ?? 3000) || 3000,
);
const REDIS_PARSE_LOCK_TTL_MS = Math.max(
  5_000,
  Number(process.env.JD_PARSE_LOCK_TTL_MS ?? 30_000) || 30_000,
);
const REDIS_PARSE_WAIT_MS = Math.max(
  1_000,
  Number(process.env.JD_PARSE_WAIT_MS ?? 8_000) || 8_000,
);
const REDIS_PARSE_POLL_MS = Math.max(
  100,
  Number(process.env.JD_PARSE_POLL_MS ?? 250) || 250,
);
/** Number of JD parse workers running in parallel in stream endpoint (queue → workers → OpenAI → stream result). */
const PARSE_STREAM_CONCURRENCY = Math.max(
  1,
  Math.min(10, Number(process.env.PARSE_STREAM_CONCURRENCY ?? 4) || 4),
);

type ParsedJob = {
  url: string;
  title?: string;
  company?: string;
  location?: string;
  descriptionText?: string;
  requirementsText?: string;
  responsibilitiesText?: string;
  skillsText?: string;
  benefitsText?: string;
  salaryText?: string;
  jobType?: 'full_time' | 'part_time' | 'contract' | 'internship' | 'temporary';
  workModel?: 'onsite' | 'hybrid' | 'remote';
  closed?: boolean;
  confidence?: number;
  rawHtmlExcerpt?: string;
};

type HistoryItem = ParsedJob & {
  id?: string;
  updatedAt: string;
};

type ParsedJobWithUsage = {
  result: ParsedJob;
  usage: AiUsageCost[];
  parsedFresh: boolean;
  reusedFromOtherUser: boolean;
  /** When reused from another user (e.g. waitForGlobalParsed), the saved API cost for RATE charging. */
  reusedCostUsd?: number;
};

const inFlightParses = new Map<string, Promise<ParsedJobWithUsage>>();

function inflightParseKey(userId: string, url: string): string {
  return `${userId}::${url}`;
}
type RedisLike = {
  status?: string;
  connect: () => Promise<unknown>;
  set: (
    key: string,
    value: string,
    mode: 'PX',
    ttlMs: number,
    nx: 'NX',
  ) => Promise<string | null>;
  eval: (
    script: string,
    numKeys: number,
    ...args: string[]
  ) => Promise<unknown>;
  on: (event: 'error', cb: () => void) => void;
};

let redisClient: RedisLike | null = null;
let redisDisabled = false;

type ParseRedisLock = {
  key: string;
  token: string;
};

async function fetchHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      // Phenom People / many ATS sites serve a minimal "job closed" shell to plain
      // fetchers but embed full job JSON in phApp.ddo for real browsers.
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1',
      },
      redirect: 'follow',
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/**
 * Parse first top-level JSON object after `needle` (e.g. `phApp.ddo = `).
 * Handles strings and escapes so nested `{` inside strings do not break depth.
 */
function extractJsonObjectAfter(html: string, needle: string): Record<string, unknown> | null {
  const idx = html.indexOf(needle);
  if (idx === -1) return null;
  let i = idx + needle.length;
  while (i < html.length && /\s/.test(html[i]!)) i += 1;
  if (html[i] !== '{') return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  const start = i;
  for (; i < html.length; i += 1) {
    const c = html[i]!;
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (c === '\\') {
        esc = true;
        continue;
      }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) {
        const slice = html.slice(start, i + 1);
        try {
          return JSON.parse(slice) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** Phenom People (careers.nba.com, many enterprise sites): full job lives in phApp.ddo.jobDetail. */
function parsePhenomPeopleJob(html: string, url: string): ParsedJob | null {
  const ddo =
    extractJsonObjectAfter(html, 'phApp.ddo = ') ?? extractJsonObjectAfter(html, 'phApp.ddo=');
  if (!ddo) return null;
  const jobDetail = ddo.jobDetail as Record<string, unknown> | undefined;
  if (!jobDetail || Number(jobDetail.status) !== 200) return null;
  const data = jobDetail.data as Record<string, unknown> | undefined;
  const job = data?.job as Record<string, unknown> | undefined;
  if (!job || typeof job !== 'object') return null;

  const posting =
    (job.postingStatus as string) ||
    (job.deltaPostingStatus as string) ||
    (job.posting_status as string) ||
    '';
  const postingLower = posting.toLowerCase();
  const looksOpen =
    !posting ||
    postingLower.includes('open') ||
    postingLower === 'active' ||
    postingLower === 'published';
  const looksClosed =
    postingLower.includes('closed') ||
    postingLower.includes('filled') ||
    postingLower.includes('expired') ||
    postingLower.includes('inactive');
  // jobDetail status 200 + full description: trust API unless posting clearly closed
  const closed = looksClosed && !looksOpen;

  const structureData = job.structureData as { description?: string } | undefined;
  const descHtml =
    (typeof job.description === 'string' && job.description) ||
    (structureData && typeof structureData.description === 'string' && structureData.description) ||
    '';
  if (!descHtml.trim()) return null;
  const $desc = load(`<div id="ph-desc">${descHtml}</div>`);
  const descriptionText = sanitizeJobDescriptionText(
    $desc('#ph-desc').text().replace(/\s+/g, ' ').trim(),
  );
  if (descriptionText.length < 400) return null;

  const title = typeof job.title === 'string' ? job.title.trim() : '';
  const company =
    (typeof job.company === 'string' && job.company.trim()) ||
    (typeof job.companyName === 'string' && job.companyName.trim()) ||
    undefined;
  const location =
    (typeof job.location === 'string' && job.location.trim()) ||
    (typeof job.cityStateCountry === 'string' && job.cityStateCountry.trim()) ||
    (typeof job.mapQueryLocation === 'string' && job.mapQueryLocation.trim()) ||
    undefined;

  let jobType: ParsedJob['jobType'];
  const typeStr = String(job.type || job.jobType || '').toLowerCase();
  if (typeStr.includes('full')) jobType = 'full_time';
  else if (typeStr.includes('part')) jobType = 'part_time';
  else if (typeStr.includes('contract')) jobType = 'contract';
  else if (typeStr.includes('intern')) jobType = 'internship';
  else if (typeStr.includes('temp')) jobType = 'temporary';

  let workModel: ParsedJob['workModel'];
  const workerType = String(job.workerType || '').toLowerCase();
  const remoteFlag = String(job.remote || '').toLowerCase();
  if (workerType.includes('remote') || remoteFlag === 'yes' || remoteFlag === 'true') {
    workModel = 'remote';
  } else if (workerType.includes('hybrid')) workModel = 'hybrid';
  else if (workerType.includes('on-site') || workerType.includes('onsite')) workModel = 'onsite';

  let skillsText: string | undefined;
  if (Array.isArray(job.ml_skills) && job.ml_skills.length) {
    skillsText = job.ml_skills.map((s) => String(s).trim()).filter(Boolean).join('\n');
  }

  return {
    url,
    title: title || undefined,
    company,
    location,
    descriptionText,
    skillsText,
    jobType,
    workModel,
    closed: closed ? true : undefined,
    rawHtmlExcerpt: descHtml.slice(0, 4000),
  };
}

function firstNonEmpty(selectors: string[], $: CheerioAPI): string {
  for (const sel of selectors) {
    const node = $(sel).first();
    if (!node || node.length === 0) continue;
    const text =
      node.attr('content')?.trim() ??
      node.text().trim();
    if (text) return text;
  }
  return '';
}

/** Strip script/style/json noise and keep readable JD text. */
function sanitizeJobDescriptionText(input: string): string {
  if (!input) return '';
  let text = input;

  // Remove script/style-ish payloads and giant JSON blobs.
  text = text.replace(/var\s+\w+\s*=\s*\{[\s\S]{0,200000}?\};/gi, ' ');
  text = text.replace(/\$\(function\s*\(\)\s*\{[\s\S]{0,100000}?\}\);/gi, ' ');
  text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/\{\s*"@context"\s*:\s*"http:\/\/schema\.org\/"[\s\S]{0,200000}?\}\s*/gi, ' ');

  // Remove obviously non-JD UI/legal fragments.
  const junkPhrases = [
    'view video transcript',
    'please review and accept cookies',
    'close×',
    'stay connected',
    'search for your next role',
    'online assessment',
    'shareexplore',
    'twitter-share-button',
    'modal fade',
    'permission denied',
    'trackpageview',
    'opportunitydetailviewmodel',
    'opportunityrenderviewmodel',
    'sessionstorage.setitem',
    'twitter-wjs',
    'modal-dialog',
    'ko.applybindings',
    'jQuery(document).ready',
    'window.snowplow',
    'featureconfigurationgroups',
    'applicantsourceid',
    'candidatepresencestate',
    'opportunityapplyredirecturl',
  ];
  let lower = text.toLowerCase();
  for (const p of junkPhrases) {
    const idx = lower.indexOf(p);
    if (idx !== -1) {
      text = text.slice(0, idx);
      lower = text.toLowerCase();
      break;
    }
  }

  // Remove long JS-ish lines and serialized object/config lines.
  const lines = text.split(/\r?\n/);
  const filteredLines: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.length > 900) continue;
    if (
      /^(var|const|let)\s+[a-zA-Z_$][\w$]*\s*=/.test(line) ||
      /^!?\s*function\s*\(/.test(line) ||
      /=>\s*\{/.test(line) ||
      /getElementById|createElement|insertBefore|sessionStorage|localStorage|applyBindings|snowplow|twitter-wjs/i.test(line) ||
      /\b(currentJobBoardId|featureConfigurationGroups|opportunityApplyRedirectUrl|candidatePresenceState|linkedInRedirectUrl)\b/.test(line) ||
      /<div\s+class=|<\/div>|<script|<\/script>|<style|<\/style>/i.test(line)
    ) {
      continue;
    }
    // Very punctuation-dense lines are usually config/markup noise, not human JD prose.
    const punctuationCount = (line.match(/[{}[\]<>;=]/g) ?? []).length;
    if (line.length > 120 && punctuationCount > 18) continue;
    filteredLines.push(line);
  }
  text = filteredLines.join('\n');

  // Keep content after meaningful JD headers when present.
  const headerAnchors = [
    /\b(job description|position purpose|summary|role overview|about the role)\b/i,
    /\b(key responsibilities|responsibilities|what you'll do|minimum qualifications|required education)\b/i,
  ];
  for (const anchor of headerAnchors) {
    const m = text.match(anchor);
    if (m && m.index != null && m.index > 0 && m.index < 6000) {
      text = text.slice(m.index);
      break;
    }
  }

  text = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*([:;,.!?])\s*/g, '$1 ')
    .trim();

  // Deduplicate repeated "JOB DESCRIPTION ... BENEFITS" loops often rendered multiple times.
  if (text.length > 1200) {
    const chunks = text.split(/(?=JOB DESCRIPTION|Position Purpose:|Summary )/i);
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const c of chunks) {
      const sig = c.toLowerCase().replace(/\s+/g, ' ').slice(0, 220);
      if (!sig || seen.has(sig)) continue;
      seen.add(sig);
      deduped.push(c);
    }
    if (deduped.length) text = deduped.join(' ').replace(/\s+/g, ' ').trim();
  }

  // Final pass: trim anything after known script/config markers if still present.
  const finalCutMarkers = [
    'var ',
    'function(',
    ' opportunitydetailviewmodel',
    ' applywithlinkedin',
    ' featureconfigurationgroups',
    ' modal fade',
  ];
  const tLower = text.toLowerCase();
  for (const marker of finalCutMarkers) {
    const idx = tLower.indexOf(marker);
    if (idx > 200) {
      text = text.slice(0, idx).trim();
      break;
    }
  }

  return text;
}

function extractJobFromJsonLd($: CheerioAPI): Partial<ParsedJob> {
  const scripts = $('script[type="application/ld+json"]');
  const result: Partial<ParsedJob> = {};

  scripts.each((_, el) => {
    const raw = $(el).contents().text();
    if (!raw) return;
    try {
      const data = JSON.parse(raw) as any;
      const candidates = Array.isArray(data) ? data : [data];
      for (const node of candidates) {
        if (!node) continue;
        const types = node['@type'];
        const typeArr = Array.isArray(types) ? types : [types];
        if (!typeArr.includes('JobPosting')) continue;

        if (typeof node.title === 'string' && !result.title) {
          result.title = node.title.trim();
        }
        const org =
          node.hiringOrganization && typeof node.hiringOrganization === 'object'
            ? node.hiringOrganization
            : null;
        if (org?.name && !result.company) {
          result.company = String(org.name).trim();
        }

        // Location: support both structured and simple cases
        if (!result.location) {
          const loc = node.jobLocation ?? node.jobLocationType ?? node.applicantLocationRequirements;
          if (typeof loc === 'string') {
            result.location = loc.trim();
          } else if (Array.isArray(loc) && loc.length) {
            const first = loc[0];
            if (typeof first === 'string') {
              result.location = first.trim();
            } else if (first?.address?.addressLocality || first?.address?.addressRegion) {
              const city = first.address.addressLocality ?? '';
              const region = first.address.addressRegion ?? '';
              result.location = `${city}${city && region ? ', ' : ''}${region}`.trim();
            }
          } else if (loc?.address?.addressLocality || loc?.address?.addressRegion) {
            const city = loc.address.addressLocality ?? '';
            const region = loc.address.addressRegion ?? '';
            result.location = `${city}${city && region ? ', ' : ''}${region}`.trim();
          }
        }

        // Employment type
        if (!result.jobType && node.employmentType) {
          const et = Array.isArray(node.employmentType)
            ? node.employmentType.join(' ').toLowerCase()
            : String(node.employmentType).toLowerCase();
          if (et.includes('full')) result.jobType = 'full_time';
          else if (et.includes('part')) result.jobType = 'part_time';
          else if (et.includes('contract')) result.jobType = 'contract';
          else if (et.includes('intern')) result.jobType = 'internship';
          else if (et.includes('temp')) result.jobType = 'temporary';
        }

        // Work model
        if (!result.workModel && node.jobLocationType) {
          const jt = String(node.jobLocationType).toLowerCase();
          if (jt.includes('remote')) result.workModel = 'remote';
          else if (jt.includes('hybrid')) result.workModel = 'hybrid';
          else if (jt.includes('onsite') || jt.includes('on-site')) result.workModel = 'onsite';
        }

        // Salary
        if (!result.salaryText && node.baseSalary) {
          const bs = node.baseSalary;
          if (typeof bs === 'string') {
            result.salaryText = bs.trim();
          } else if (typeof bs === 'object') {
            const value = bs.value;
            if (typeof value === 'string' || typeof value === 'number') {
              result.salaryText = String(value);
            } else if (value?.minValue || value?.maxValue) {
              const min = value.minValue ?? '';
              const max = value.maxValue ?? '';
              const unit = value.unitText ?? bs.unitText ?? '';
              result.salaryText = `${min}${min && max ? ' - ' : ''}${max} ${unit}`.trim();
            }
          }
        }

        // Closed via validThrough
        if (node.validThrough && !result.closed) {
          const dt = new Date(node.validThrough);
          if (!Number.isNaN(dt.getTime()) && dt.getTime() < Date.now()) {
            result.closed = true;
          }
        }

        // Full posting body from schema.org (often HTML) when DOM selectors miss it
        if (!result.descriptionText && node.description) {
          let rawDesc = '';
          if (typeof node.description === 'string') {
            rawDesc = node.description;
          } else if (node.description && typeof node.description === 'object') {
            const d = node.description as { text?: string; '@type'?: string };
            if (typeof d.text === 'string') rawDesc = d.text;
          }
          if (rawDesc.trim()) {
            const $d = load(`<div id="jdld">${rawDesc}</div>`);
            const text = sanitizeJobDescriptionText(
              $d('#jdld').text().replace(/\s+/g, ' ').trim(),
            );
            if (text.length >= 80) result.descriptionText = text;
          }
        }

        // Stop scanning only once we have title, company, and a usable description (if any script provides it).
        if (result.title && result.company && result.descriptionText) {
          return false; // break .each
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  });

  return result;
}
function parseDeterministic(html: string, url: string): ParsedJob {
  const $ = load(html);

  // Stage 1a: JSON-LD / schema.org JobPosting (highest fidelity when present)
  const ld = extractJobFromJsonLd($);

  const ogTitle = firstNonEmpty(
    ['meta[property="og:title"]', 'meta[name="twitter:title"]'],
    $,
  );

  const title =
    ld.title ||
    ogTitle ||
    $('h1').first().text().trim() ||
    $('title').first().text().trim();

  const company =
    ld.company ||
    firstNonEmpty(
      [
        '[data-company]',
        '.company',
        '.job-company',
        '[itemprop="hiringOrganization"]',
        '[data-qa="job-company-name"]',
        'meta[property="og:site_name"]',
      ],
      $,
    ) || undefined;

  const locationRaw = ld.location
    ? ld.location
    : firstNonEmpty(
    [
      '[data-location]',
      '.location',
      '.job-location',
      '[itemprop="jobLocation"]',
      '[data-qa="job-location"]',
      '.job-location__location',
    ],
      $,
    );
  const location = locationRaw || undefined;

  // Try progressively narrower -> broader containers for the JD body.
  const jdSelectors = [
    "[data-test-id='job-description']",
    "[data-qa='job-description']",
    "[data-automation='jobDescription']",
    "[data-testid='job-description']",
    'section.job-description',
    'div.job-description',
    '#job-description',
    '.job-description',
    '.posting-description',
    '.job-details',
    '.description',
    'article',
    'section[role=\"main\"]',
    'main',
  ];

  let mainHtml = '';
  for (const sel of jdSelectors) {
    const node = $(sel).first();
    if (!node || !node.length) continue;
    const html = node.html() ?? '';
    const text = node.text().replace(/\s+/g, ' ').trim();
    if (text.length > 300) {
      mainHtml = html;
      break;
    }
    if (!mainHtml) {
      mainHtml = html;
    }
  }

  let descriptionText = '';
  let requirementsText: string | undefined;
  let responsibilitiesText: string | undefined;
  let skillsText: string | undefined;
  let benefitsText: string | undefined;
  let salaryText: string | undefined;
  let jobType: ParsedJob['jobType'] | undefined = ld.jobType;
  let workModel: ParsedJob['workModel'] | undefined = ld.workModel;
  let closed = !!ld.closed;

  if (mainHtml) {
    const $body = load(`<div id="rt-root">${mainHtml}</div>`);
    const root = $body('#rt-root');

    const fullText = root.text();
    const fullTextNormalized = sanitizeJobDescriptionText(
      fullText.replace(/\s+/g, ' ').trim(),
    );

    descriptionText = fullTextNormalized;

    const headingsSelector = 'h1,h2,h3,h4,strong,b';

    function extractSection(labelPattern: RegExp): string | undefined {
      const heading = root
        .find(headingsSelector)
        .filter((_, el) => {
          const text = $body(el).text().trim().toLowerCase();
          return labelPattern.test(text);
        })
        .first();

      if (!heading.length) return undefined;

      const parts: string[] = [];
      let current = heading.next();
      let depth = 0;

      while (current && current.length && depth < 40) {
        if (current.is(headingsSelector)) break;
        const text = current.text().replace(/\s+/g, ' ').trim();
        if (text) parts.push(text);
        current = current.next();
        depth += 1;
      }

      return parts.length ? parts.join('\n') : undefined;
    }

    requirementsText =
      extractSection(/requirement|qualification|what (you|we) (need|look for)/i) ?? undefined;
    responsibilitiesText =
      extractSection(/responsibilit|what (you('|’)ll|you will) do|role/i) ?? undefined;
    skillsText =
      extractSection(/skill|experience|background/i) ?? undefined;
    benefitsText =
      extractSection(/benefit|perks|what we offer/i) ?? undefined;

    // Salary / compensation: prefer explicit salary section or common patterns
    salaryText =
      extractSection(/compensation|salary|pay range/i) ??
      (descriptionText.match(
        /\$?\d[\d,]*(\s*[-–]\s*\$?\d[\d,]*)?\s*(k|K|per year|\/year|a year|hour|\/hour)/,
      )?.[0] ??
        undefined);

    const bodyLower = fullTextNormalized.toLowerCase();
    if (bodyLower.includes('full-time') || bodyLower.includes('full time')) {
      jobType = 'full_time';
    } else if (bodyLower.includes('part-time') || bodyLower.includes('part time')) {
      jobType = 'part_time';
    } else if (
      bodyLower.includes('contract') ||
      bodyLower.includes('contractor') ||
      bodyLower.includes('freelance')
    ) {
      jobType = 'contract';
    } else if (bodyLower.includes('intern') || bodyLower.includes('internship')) {
      jobType = 'internship';
    } else if (bodyLower.includes('temporary') || bodyLower.includes('temp ')) {
      jobType = 'temporary';
    }

    if (bodyLower.includes('remote') || bodyLower.includes('work from home')) {
      workModel = 'remote';
    } else if (bodyLower.includes('hybrid')) {
      workModel = 'hybrid';
    } else if (bodyLower.includes('on-site') || bodyLower.includes('onsite')) {
      workModel = 'onsite';
    }

    const hasClosedPhrase =
      bodyLower.includes('no longer accepting applications') ||
      bodyLower.includes('position has been filled') ||
      bodyLower.includes('no longer available') ||
      bodyLower.includes('job is closed') ||
      bodyLower.includes('this job posting is no longer') ||
      bodyLower.includes('no longer posted') ||
      bodyLower.includes("the page you are looking for doesn't exist") ||
      bodyLower.includes('the page you are looking for does not exist');

    // Avoid false positives on pages that include archived/notice text but still render
    // a rich job body (seen on some ATS pages with campaign/tracking query params).
    const hasStrongStructuredSignals =
      bodyLower.includes('job id') ||
      bodyLower.includes('date posted') ||
      bodyLower.includes('position role type') ||
      bodyLower.includes('security clearance') ||
      bodyLower.includes('responsibilities');
    const hasRichBody = fullTextNormalized.length >= 1400;
    if (hasClosedPhrase && !(hasStrongStructuredSignals && hasRichBody)) {
      closed = true;
    }
  }

  if (!descriptionText.trim() && ld.descriptionText?.trim()) {
    descriptionText = sanitizeJobDescriptionText(ld.descriptionText.trim());
  }

  return {
    url,
    title: title || undefined,
    company,
    location,
    descriptionText: descriptionText || undefined,
    requirementsText,
    responsibilitiesText,
    skillsText,
    benefitsText,
    salaryText,
    jobType,
    workModel,
    closed: closed || undefined,
    rawHtmlExcerpt: mainHtml ? mainHtml.slice(0, 4000) : undefined,
  };
}

function normalizeUrl(url: string): string {
  const raw = url.trim();
  if (!raw) return raw;
  try {
    const u = new URL(raw);
    // Drop common tracking params (especially rx_* from RTX/Indeed links)
    // so we fetch the canonical job page and cache effectively.
    for (const key of [...u.searchParams.keys()]) {
      const k = key.toLowerCase();
      if (
        k.startsWith('rx_') ||
        k.startsWith('utm_') ||
        k === 'codes' ||
        k === 'source' ||
        k === 'src' ||
        k === 'ref' ||
        k === 'referer'
      ) {
        u.searchParams.delete(key);
      }
    }
    u.hash = '';
    return u.toString();
  } catch {
    return raw;
  }
}

function hasStrongJobSignals(job: ParsedJob): boolean {
  const text = (job.descriptionText ?? '').toLowerCase();
  const richDescription = (job.descriptionText?.length ?? 0) >= 1000;
  const hasSections =
    Boolean(job.requirementsText?.trim()) ||
    Boolean(job.responsibilitiesText?.trim()) ||
    Boolean(job.skillsText?.trim());
  const hasMeta = Boolean(job.title?.trim()) && (Boolean(job.company?.trim()) || Boolean(job.location?.trim()));
  const hasStructuredKeywords =
    text.includes('date posted') ||
    text.includes('job id') ||
    text.includes('position role type') ||
    text.includes('security clearance');
  return (richDescription && hasMeta) || (hasSections && hasMeta) || (richDescription && hasStructuredKeywords);
}

/** Minimum quality to reuse a stored parse (cache or tailor history) instead of calling AI again. */
const MIN_PARSE_REUSE_SCORE = 12;

/**
 * Higher = richer JD payload. Used to pick the best row among all users' `parsed_job_caches` (and tailor JD text).
 */
function parsedJobParseQualityScore(job: ParsedJob): number {
  const descLen = (job.descriptionText ?? '').trim().length;
  if (job.closed && descLen < 40) return -10_000;
  let s = Math.min(descLen, 14_000) / 12;
  s += job.title?.trim() ? 45 : 0;
  s += job.company?.trim() ? 35 : 0;
  s += job.location?.trim() ? 12 : 0;
  s += Math.min(400, ((job.requirementsText ?? '').length + (job.responsibilitiesText ?? '').length) / 6);
  s += Math.min(200, ((job.skillsText ?? '').length + (job.benefitsText ?? '').length) / 10);
  if (job.closed) s -= 120;
  if (hasStrongJobSignals(job)) s += 160;
  if (typeof job.confidence === 'number' && Number.isFinite(job.confidence)) {
    s += Math.max(0, Math.min(100, job.confidence)) * 0.35;
  }
  return s;
}

type ParsedJobCachePickRow = {
  url: string;
  userId: string;
  payload: unknown;
  lastParseCostUsd: { toString(): string } | null;
  updatedAt: Date;
};

const BEST_PARSE_SAMPLE_PER_URL = 380;
const BEST_PARSE_SAMPLE_TOTAL_CAP = 14_000;

/** Best-scoring recent `parsed_job_caches` row per URL across all users. */
async function findBestParsedJobCachesForUrls(
  urls: string[],
): Promise<Map<string, ParsedJobCachePickRow>> {
  const unique = [...new Set(urls)].filter(Boolean);
  const out = new Map<string, ParsedJobCachePickRow>();
  if (!unique.length) return out;
  try {
    const take = Math.min(BEST_PARSE_SAMPLE_TOTAL_CAP, unique.length * BEST_PARSE_SAMPLE_PER_URL);
    const rows = await prisma.parsedJobCache.findMany({
      where: { url: { in: unique } },
      orderBy: { updatedAt: 'desc' },
      take,
      select: {
        url: true,
        userId: true,
        payload: true,
        lastParseCostUsd: true,
        updatedAt: true,
      },
    });
    const buckets = new Map<string, ParsedJobCachePickRow[]>();
    for (const r of rows) {
      let b = buckets.get(r.url);
      if (!b) {
        b = [];
        buckets.set(r.url, b);
      }
      if (b.length < BEST_PARSE_SAMPLE_PER_URL) b.push(r as ParsedJobCachePickRow);
    }
    for (const url of unique) {
      const list = buckets.get(url) ?? [];
      let best: ParsedJobCachePickRow | null = null;
      let bestScore = -Infinity;
      for (const row of list) {
        const job = { ...(row.payload as ParsedJob), url: (row.payload as ParsedJob).url || row.url };
        const sc = parsedJobParseQualityScore(job);
        if (sc > bestScore) {
          bestScore = sc;
          best = row as ParsedJobCachePickRow;
        }
      }
      if (best != null && bestScore >= MIN_PARSE_REUSE_SCORE) out.set(url, best);
    }
  } catch {
    // ignore
  }
  return out;
}

/** Best JD plain text saved from successful tailoring runs (any user), as a synthetic `ParsedJob`. */
async function findBestTailorHistoryJdForUrls(
  urls: string[],
): Promise<Map<string, { job: ParsedJob; sourceUserId: string }>> {
  const out = new Map<string, { job: ParsedJob; sourceUserId: string }>();
  const unique = [...new Set(urls.map((u) => normalizeUrl(u)).filter(Boolean))];
  if (!unique.length) return out;
  const want = new Set(unique);
  const candidates = [...new Set(urls.flatMap((u) => [normalizeUrl(u), u].filter(Boolean)))];
  try {
    const take = Math.min(10_000, Math.max(800, unique.length * 220));
    const rows = await prisma.tailorHistory.findMany({
      where: {
        status: TailorHistoryStatus.SUCCESS,
        jobUrl: { in: candidates },
        jdText: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      take,
      select: { jobUrl: true, jdText: true, userId: true },
    });
    const buckets = new Map<string, { job: ParsedJob; sourceUserId: string; score: number }>();
    for (const r of rows) {
      const rawUrl = (r.jobUrl ?? '').trim();
      if (!rawUrl) continue;
      const key = normalizeUrl(rawUrl);
      if (!key || !want.has(key)) continue;
      const t = (r.jdText ?? '').trim();
      if (t.length < 120) continue;
      const job: ParsedJob = { url: key, descriptionText: t };
      const score = parsedJobParseQualityScore(job);
      if (score < MIN_PARSE_REUSE_SCORE) continue;
      const prev = buckets.get(key);
      if (!prev || score > prev.score) {
        buckets.set(key, { job, sourceUserId: r.userId, score });
      }
    }
    for (const [key, v] of buckets) {
      out.set(key, { job: v.job, sourceUserId: v.sourceUserId });
    }
  } catch {
    // ignore
  }
  return out;
}

type HistoryFillState = {
  cache: Map<string, ParsedJob>;
  costPerUrl: Map<string, number>;
  reusedFromOtherUserCount: number;
};

/** Fills `cache` from best global parse history (+ optional tailor JD text) when not force-reparsing. */
async function fillParseCacheFromGlobalHistory(args: {
  userId: string;
  urls: string[];
  forceReparse: boolean;
}): Promise<HistoryFillState> {
  const { userId, urls, forceReparse } = args;
  const cache = new Map<string, ParsedJob>();
  const costPerUrl = new Map<string, number>();
  let reusedFromOtherUserCount = 0;
  if (forceReparse || !urls.length) {
    return { cache, costPerUrl, reusedFromOtherUserCount };
  }

  const [userRows, globalBestByUrl] = await Promise.all([
    prisma.parsedJobCache.findMany({
      where: { userId, url: { in: urls } },
    }),
    findBestParsedJobCachesForUrls(urls),
  ]);

  const userByUrl = new Map<string, ParsedJob>();
  for (const row of userRows) {
    const job = { ...(row.payload as ParsedJob), url: (row.payload as ParsedJob).url || row.url };
    userByUrl.set(row.url, job);
  }

  for (const url of urls) {
    const userJob = userByUrl.get(url);
    const globalRow = globalBestByUrl.get(url);
    const globalJob = globalRow
      ? { ...(globalRow.payload as ParsedJob), url: (globalRow.payload as ParsedJob).url || globalRow.url }
      : undefined;
    const su = userJob != null ? parsedJobParseQualityScore(userJob) : -Infinity;
    const sg = globalJob != null ? parsedJobParseQualityScore(globalJob) : -Infinity;

    let pick: ParsedJob | null = null;
    let fromGlobal = false;
    let globalOwner: string | undefined;

    if (su >= MIN_PARSE_REUSE_SCORE && sg >= MIN_PARSE_REUSE_SCORE) {
      if (sg > su) {
        pick = globalJob!;
        fromGlobal = true;
        globalOwner = globalRow?.userId;
      } else {
        pick = userJob!;
      }
    } else if (su >= MIN_PARSE_REUSE_SCORE) {
      pick = userJob!;
    } else if (sg >= MIN_PARSE_REUSE_SCORE) {
      pick = globalJob!;
      fromGlobal = true;
      globalOwner = globalRow?.userId;
    }

    if (pick) {
      cache.set(url, pick);
      costPerUrl.set(url, 0);
      if (fromGlobal && globalOwner != null && globalOwner !== userId) {
        reusedFromOtherUserCount += 1;
      }
      try {
        const lastUsd =
          fromGlobal && globalRow?.lastParseCostUsd != null
            ? (globalRow.lastParseCostUsd as Prisma.Decimal)
            : undefined;
        await prisma.parsedJobCache.upsert({
          where: { userId_url: { userId, url } },
          create: {
            userId,
            url,
            payload: pick,
            ...(lastUsd != null ? { lastParseCostUsd: lastUsd } : {}),
          },
          update: {
            payload: pick,
            ...(lastUsd != null ? { lastParseCostUsd: lastUsd } : {}),
          },
        });
      } catch {
        // ignore cache upsert failures
      }
    }
  }

  const stillMissing = urls.filter((u) => !cache.has(u));
  if (stillMissing.length) {
    const tailorByUrl = await findBestTailorHistoryJdForUrls(stillMissing);
    for (const url of stillMissing) {
      const hit = tailorByUrl.get(normalizeUrl(url));
      if (!hit) continue;
      cache.set(url, hit.job);
      costPerUrl.set(url, 0);
      if (hit.sourceUserId !== userId) reusedFromOtherUserCount += 1;
      try {
        await prisma.parsedJobCache.upsert({
          where: { userId_url: { userId, url } },
          create: { userId, url, payload: hit.job },
          update: { payload: hit.job },
        });
      } catch {
        // ignore
      }
    }
  }

  return { cache, costPerUrl, reusedFromOtherUserCount };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRedisClient(): RedisLike | null {
  if (redisDisabled) return null;
  if (redisClient) return redisClient;
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  try {
    const RedisCtor = (RedisModule as unknown as { new (url: string, opts: Record<string, unknown>): RedisLike });
    redisClient = new RedisCtor(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableReadyCheck: false,
    });
    redisClient.on('error', () => {
      // best-effort lock only; ignore runtime errors and fall back locally
    });
    return redisClient;
  } catch {
    redisDisabled = true;
    redisClient = null;
    return null;
  }
}

async function tryAcquireRedisParseLock(url: string): Promise<ParseRedisLock | null> {
  const client = getRedisClient();
  if (!client) return null;
  const key = `jd:parse:lock:${url}`;
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    if (client.status !== 'ready') {
      await client.connect();
    }
    const ok = await client.set(key, token, 'PX', REDIS_PARSE_LOCK_TTL_MS, 'NX');
    if (ok === 'OK') return { key, token };
    return null;
  } catch {
    return null;
  }
}

async function releaseRedisParseLock(lock: ParseRedisLock): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  try {
    if (client.status !== 'ready') {
      await client.connect();
    }
    await client.eval(
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
      1,
      lock.key,
      lock.token,
    );
  } catch {
    // ignore release errors
  }
}

async function findBestParsedByUrlGlobal(
  url: string,
): Promise<{ result: ParsedJob; costUsd: number; cachedByUserId: string } | null> {
  try {
    const norm = normalizeUrl(url);
    const map = await findBestParsedJobCachesForUrls([norm]);
    const row = map.get(norm);
    if (!row) return null;
    const payload = row.payload as ParsedJob;
    const result: ParsedJob = {
      ...payload,
      url: payload.url || row.url,
    };
    const costUsd =
      row.lastParseCostUsd != null ? Number(row.lastParseCostUsd.toString()) : 0;
    return { result, costUsd, cachedByUserId: row.userId };
  } catch {
    return null;
  }
}

async function findLatestParsedByUrlForUser(
  userId: string,
  url: string,
): Promise<{ result: ParsedJob; costUsd: number; cachedByUserId: string } | null> {
  try {
    const row = await prisma.parsedJobCache.findFirst({
      where: { url, userId },
      orderBy: { updatedAt: 'desc' },
      select: { payload: true, url: true, lastParseCostUsd: true },
    });
    if (!row) return null;
    const payload = row.payload as ParsedJob;
    const result: ParsedJob = {
      ...payload,
      url: payload.url || row.url,
    };
    const costUsd =
      row.lastParseCostUsd != null ? Number(row.lastParseCostUsd.toString()) : 0;
    return { result, costUsd, cachedByUserId: userId };
  } catch {
    return null;
  }
}

async function waitForParsedJob(
  url: string,
  scope: 'global' | { userId: string },
  timeoutMs: number,
): Promise<{ result: ParsedJob; costUsd: number; cachedByUserId: string } | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const parsed =
      scope === 'global'
        ? await findBestParsedByUrlGlobal(url)
        : await findLatestParsedByUrlForUser(scope.userId, url);
    if (parsed) return parsed;
    await sleep(REDIS_PARSE_POLL_MS);
  }
  return null;
}

/**
 * Run a single JD parse (fetch + AI). Used by batch and by stream endpoint.
 * Reuses the best-scoring row from `parsed_job_caches` (all users) or tailor JD history when allowed;
 * otherwise fetches HTML and runs AI extraction.
 */
async function runSingleParse(
  url: string,
  forceReparse: boolean,
  aiProvider: AiProvider,
  userId: string,
  allowCrossUserCacheReuse: boolean,
): Promise<ParsedJobWithUsage> {
  const norm = normalizeUrl(url);
  if (!forceReparse) {
    if (allowCrossUserCacheReuse) {
      const instant = await findBestParsedByUrlGlobal(norm);
      if (instant && parsedJobParseQualityScore(instant.result) >= MIN_PARSE_REUSE_SCORE) {
        return {
          result: instant.result,
          usage: [],
          parsedFresh: false,
          reusedFromOtherUser: instant.cachedByUserId !== userId,
          reusedCostUsd: instant.costUsd,
        };
      }
      const tailorHit = (await findBestTailorHistoryJdForUrls([norm])).get(norm);
      if (tailorHit && parsedJobParseQualityScore(tailorHit.job) >= MIN_PARSE_REUSE_SCORE) {
        return {
          result: tailorHit.job,
          usage: [],
          parsedFresh: false,
          reusedFromOtherUser: tailorHit.sourceUserId !== userId,
        };
      }
    }
  }

  let lock: ParseRedisLock | null = null;
  if (!forceReparse) {
    lock = await tryAcquireRedisParseLock(url);
    if (!lock) {
      const shared = await waitForParsedJob(
        url,
        allowCrossUserCacheReuse ? 'global' : { userId },
        REDIS_PARSE_WAIT_MS,
      );
      if (shared) {
        return {
          result: shared.result,
          usage: [],
          parsedFresh: false,
          reusedFromOtherUser:
            allowCrossUserCacheReuse && shared.cachedByUserId !== userId,
          reusedCostUsd: shared.costUsd,
        };
      }
    }
  } else {
    lock = await tryAcquireRedisParseLock(url);
  }
  try {
    if (!forceReparse && allowCrossUserCacheReuse) {
      const again = await findBestParsedByUrlGlobal(norm);
      if (again && parsedJobParseQualityScore(again.result) >= MIN_PARSE_REUSE_SCORE) {
        return {
          result: again.result,
          usage: [],
          parsedFresh: false,
          reusedFromOtherUser: again.cachedByUserId !== userId,
          reusedCostUsd: again.costUsd,
        };
      }
      const tailorAgain = (await findBestTailorHistoryJdForUrls([norm])).get(norm);
      if (tailorAgain && parsedJobParseQualityScore(tailorAgain.job) >= MIN_PARSE_REUSE_SCORE) {
        return {
          result: tailorAgain.job,
          usage: [],
          parsedFresh: false,
          reusedFromOtherUser: tailorAgain.sourceUserId !== userId,
        };
      }
    }
    const html = await fetchHtml(url);
    if (!html) {
      return {
        result: { url, closed: true },
        usage: [],
        parsedFresh: true,
        reusedFromOtherUser: false,
      };
    }
    const $ = load(html);
    const deterministicBase = parseDeterministic(html, url);
    const phenom = parsePhenomPeopleJob(html, url);
    const deterministic =
      phenom && (phenom.descriptionText?.length ?? 0) >= 400
        ? { ...deterministicBase, ...phenom }
        : deterministicBase;
    const ld = extractJobFromJsonLd($);
    const htmlTitle = $('title').first().text().trim();
    const ogTitle = firstNonEmpty(
      ['meta[property="og:title"]', 'meta[name="twitter:title"]'],
      $,
    );
    const metaDescription = firstNonEmpty(
      ['meta[name="description"]', 'meta[property="og:description"]'],
      $,
    );
    let textForModel = '';
    try {
      const extracted = unfluff(html);
      if (extracted && extracted.text) {
        textForModel = extracted.text.replace(/\s+/g, ' ').trim();
      }
    } catch { 
      // ignore  
    }
    const truncated = textForModel.slice(0, 8000);
    const prompt = JSON.stringify(
      {
        url,
        htmlTitle,
        ogTitle,
        metaDescription,
        jsonLdTitle: ld.title ?? '',
        jsonLdCompany: ld.company ?? '',
        jsonLdLocation: ld.location ?? '',
        description: truncated,
      },
      null,
      2,
    );
    const aiResponse = await extractJobWithAiDetailed(prompt, aiProvider);
    const ai = aiResponse.output;
    const aiClosed = typeof ai?.closed === 'boolean' ? ai.closed : undefined;
    const ldClosed = typeof ld.closed === 'boolean' ? ld.closed : undefined;
    const deterministicClosed = typeof deterministic.closed === 'boolean' ? deterministic.closed : undefined;
    const shouldForceOpen = hasStrongJobSignals(deterministic);
    const mergedClosed = shouldForceOpen
      ? false
      : (aiClosed ?? ldClosed ?? deterministicClosed);

    /** Prefer HTML/JSON-LD body from the job URL (full posting) over AI summaries for storage & tailoring. */
    const descriptionFromPage = sanitizeJobDescriptionText(deterministic.descriptionText?.trim() ?? '');
    const descriptionFromAi = sanitizeJobDescriptionText(ai?.descriptionText?.trim() ?? '');
    const descriptionFromArticle = sanitizeJobDescriptionText(textForModel?.trim() ?? '');

    const finalResult: ParsedJob = {
      url,
      title: ai?.title || deterministic.title || ld.title || ogTitle || htmlTitle || undefined,
      company: ai?.company || deterministic.company || ld.company,
      location: ai?.location || deterministic.location || ld.location,
      descriptionText:
        descriptionFromPage ||
        descriptionFromAi ||
        descriptionFromArticle ||
        undefined,
      requirementsText: ai?.requirementsText || deterministic.requirementsText || undefined,
      responsibilitiesText: ai?.responsibilitiesText || deterministic.responsibilitiesText || undefined,
      skillsText: ai?.skillsText || deterministic.skillsText || undefined,
      benefitsText: ai?.benefitsText || deterministic.benefitsText || undefined,
      salaryText: ai?.salaryText || deterministic.salaryText || undefined,
      jobType: (ai?.jobType as ParsedJob['jobType']) || deterministic.jobType || ld.jobType,
      workModel: (ai?.workModel as ParsedJob['workModel']) || deterministic.workModel || ld.workModel,
      closed: mergedClosed,
      confidence: typeof ai?.confidence === 'number' ? ai.confidence : undefined,
    };
    return {
      result: finalResult,
      usage: aiResponse.usage,
      parsedFresh: true,
      reusedFromOtherUser: false,
    };
  } catch {
    return {
      result: { url },
      usage: [],
      parsedFresh: true,
      reusedFromOtherUser: false,
    };
  } finally {
    if (lock) {
      await releaseRedisParseLock(lock);
    }
  }
}

async function pruneParsedJobCacheForUser(userId: string): Promise<void> {
  const cutoff = new Date(
    Date.now() - PARSED_JD_CACHE_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );

  // 1) Time-based pruning
  await prisma.parsedJobCache.deleteMany({
    where: {
      userId,
      updatedAt: { lt: cutoff },
    },
  });

  // 2) Size-based pruning (keep most recent N entries per user)
  const total = await prisma.parsedJobCache.count({ where: { userId } });
  const overflow = total - PARSED_JD_CACHE_MAX_PER_USER;
  if (overflow <= 0) return;

  const oldest = await prisma.parsedJobCache.findMany({
    where: { userId },
    orderBy: { updatedAt: 'asc' },
    select: { id: true },
    take: overflow,
  });
  if (!oldest.length) return;

  await prisma.parsedJobCache.deleteMany({
    where: {
      id: { in: oldest.map((r) => r.id) },
    },
  });
}

function getOrCreateInFlightParse(
  key: string,
  factory: () => Promise<ParsedJobWithUsage>,
): { promise: Promise<ParsedJobWithUsage>; isOwner: boolean } {
  const existing = inFlightParses.get(key);
  if (existing) {
    return { promise: existing, isOwner: false };
  }
  const created = (async () => {
    try {
      return await factory();
    } finally {
      inFlightParses.delete(key);
    }
  })();
  inFlightParses.set(key, created);
  return { promise: created, isOwner: true };
}

function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function jobsRoutes(app: FastifyInstance) {
  app.get<{
    Querystring: { page?: string; pageSize?: string; windowHours?: string };
  }>('/jobs/history', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const page = Math.max(1, Number(request.query?.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(request.query?.pageSize ?? 20) || 20));
    const windowHoursRaw = Number(request.query?.windowHours ?? 24);
    const windowHours = Number.isFinite(windowHoursRaw) ? windowHoursRaw : 24;
    const updatedAfter =
      windowHours > 0
        ? new Date(Date.now() - windowHours * 60 * 60 * 1000)
        : undefined;

    const where = {
      userId,
      ...(updatedAfter ? { updatedAt: { gte: updatedAfter } } : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.parsedJobCache.count({ where }),
      prisma.parsedJobCache.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const items: HistoryItem[] = rows.map((row: any) => {
      const payload = row.payload as ParsedJob;
      return {
        id: row.id,
        ...payload,
        url: payload.url || row.url,
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return reply.send({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items,
    });
  });

  app.post<{
    Body: { ids: string[] };
  }>('/jobs/history/delete', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) return reply.status(401).send({ error: 'Unauthorized' });
    const ids = Array.isArray(request.body?.ids) ? (request.body.ids as string[]).filter(Boolean) : [];
    if (ids.length === 0) {
      return reply.status(400).send({ error: 'ids array is required' });
    }
    const result = await prisma.parsedJobCache.deleteMany({
      where: { id: { in: ids }, userId },
    });
    return reply.send({ deleted: result.count });
  });

  app.post<{
    Body: { urls: string[] };
  }>('/jobs/history/lookup', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const urls = [
      ...new Set(
        (request.body?.urls ?? [])
          .map((u) => normalizeUrl(String(u)))
          .filter(Boolean),
      ),
    ].slice(0, MAX_BATCH_SIZE);
    if (!urls.length) {
      return reply.send({ jobs: [] as HistoryItem[] });
    }

    const rows = await prisma.parsedJobCache.findMany({
      where: { userId, url: { in: urls } },
      orderBy: { updatedAt: 'desc' },
    });

    const jobs: HistoryItem[] = rows.map((row: any) => {
      const payload = row.payload as ParsedJob;
      return {
        ...payload,
        url: payload.url || row.url,
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return reply.send({ jobs });
  });

  app.post<{
    Body: { job: ParsedJob };
  }>('/jobs/history/save', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
    const job = request.body?.job;
    const url = normalizeUrl(job?.url ?? '');
    if (!url) {
      return reply.status(400).send({ error: 'job.url is required' });
    }

    const payload: ParsedJob = { ...job, url };
    await prisma.parsedJobCache.upsert({
      where: { userId_url: { userId, url } },
      create: { userId, url, payload },
      update: { payload },
    });

    return reply.send({ ok: true });
  });

  /** Pre-check: can the user parse this many URLs? (daily limit + balance). No URLs sent. */
  app.post<{
    Body: { count: number };
  }>('/jobs/parse/check', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    const userEmail = (request as AuthenticatedRequest).user?.email;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
    const count = Math.max(0, Math.floor(Number(request.body?.count ?? 0)) || 0);
    if (count === 0) {
      return reply.status(400).send({ error: 'count must be a positive number' });
    }
    if (count > MAX_BATCH_SIZE) {
      return reply.status(400).send({
        error: `Maximum ${MAX_BATCH_SIZE} job links per batch. Please reduce the number of links to ${MAX_BATCH_SIZE} or fewer.`,
        code: 'BATCH_LIMIT_EXCEEDED',
        maxBatchSize: MAX_BATCH_SIZE,
      });
    }

    const isAdmin = isAdminEmail(userEmail);
    if (!isAdmin) {
      const balance = await getUserBalance(userId);
      const requiredUsd = count * MIN_BALANCE_PER_PARSE_USD;
      if (balance < requiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${requiredUsd.toFixed(2)} (${count} × $${MIN_BALANCE_PER_PARSE_USD.toFixed(2)}-max estimated cost per parse). Current balance: $${balance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd,
          balanceUsd: balance,
          requestedCount: count,
        });
      }
    }
    return reply.send({ ok: true, requestedCount: count });
  });

  /**
   * Apply the best-scoring stored JD for each URL from all users' parse cache + tailor history.
   * No HTML fetch and no AI — does not debit credits. URLs with no qualifying stored parse are listed in `missingUrls`.
   */
  app.post<{
    Body: { urls: string[] };
  }>('/jobs/parse/from-history', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const rawUrls = (request.body?.urls ?? []).filter(Boolean);
    const urls = [...new Set(rawUrls.map((u) => normalizeUrl(String(u))).filter(Boolean))].slice(
      0,
      MAX_BATCH_SIZE,
    );
    if (!urls.length) {
      return reply.status(400).send({ error: 'urls array is required' });
    }

    try {
      const filled = await fillParseCacheFromGlobalHistory({
        userId,
        urls,
        forceReparse: false,
      });
      const jobs = urls.map((u) => filled.cache.get(u)).filter(Boolean) as ParsedJob[];
      const missingUrls = urls.filter((u) => !filled.cache.has(u));
      return reply.send({ jobs, missingUrls });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load from history';
      return reply.status(500).send({ error: msg });
    }
  });

  app.post<{
    Body: { urls: string[]; forceReparse?: boolean; aiProvider?: AiProvider };
  }>('/jobs/parse', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    const userEmail = (request as AuthenticatedRequest).user?.email;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const rawUrls = (request.body?.urls ?? []).filter(Boolean);
    const urls = rawUrls.map(normalizeUrl).filter(Boolean);
    if (!urls.length) {
      return reply.status(400).send({ error: 'urls array is required' });
    }

    const isAdmin = isAdminEmail(userEmail);
    if (!isAdmin) {
      const balance = await getUserBalance(userId);
      const requiredUsd = urls.length * MIN_BALANCE_PER_PARSE_USD;
      if (balance < requiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${requiredUsd.toFixed(2)} (${urls.length} × $${MIN_BALANCE_PER_PARSE_USD.toFixed(2)}-max estimated cost per parse). Current balance: $${balance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd,
          balanceUsd: balance,
          requestedCount: urls.length,
        });
      }
    }

    const billingConfig = await getBillingConfigDto();
    const isRateMode = billingConfig.pricingMode === 'RATE';
    const forceReparse = Boolean(request.body?.forceReparse);
    const canUsePremiumFeatures = await userHasPremiumGenerateFeatures(userId, userEmail);
    const provider = canUsePremiumFeatures
      ? normalizeProvider(request.body?.aiProvider)
      : 'OPENAI';

    if (!isAdmin && !isRateMode) {
      try {
        await debitUserCredits({
          userId,
          action: CreditActionType.JD_PARSE,
          units: urls.length,
          aiProvider: provider,
          reference: `jobs.parse:${Date.now()}`,
          metadata: {
            requestedCount: urls.length,
            reparse: forceReparse,
            aiProvider: provider,
          },
        });
      } catch (err) {
        if (err instanceof BillingError) {
          return reply.status(err.statusCode).send({
            error: err.message,
            code: err.code,
          });
        }
        return reply.status(500).send({
          error: 'Failed to charge JD parse credits',
          code: 'BILLING_DEBIT_FAILED',
        });
      }
    }

    if (!(await hasAiClientForProvider(provider))) {
      return reply.status(500).send({
        error:
          provider === 'DEEPSEEK'
            ? 'DeepSeek API key is not configured for JD parsing'
            : 'OpenAI API key is not configured for JD parsing',
      });
    }

    const cache = new Map<string, ParsedJob>();
    const costPerUrl = new Map<string, number>();
    const aiUsageItems: AiUsageCost[] = [];
    let newParsedCount = 0;
    let failedOrClosedCount = 0;
    let reusedFromOtherUserCount = 0;

    if (!forceReparse && urls.length) {
      try {
        const filled = await fillParseCacheFromGlobalHistory({
          userId,
          urls,
          forceReparse: false,
        });
        filled.cache.forEach((job, u) => cache.set(u, job));
        filled.costPerUrl.forEach((c, u) => costPerUrl.set(u, c));
        reusedFromOtherUserCount += filled.reusedFromOtherUserCount;
      } catch {
        // ignore history fill failures; we'll parse as needed
      }
    }

    for (const url of urls) {
      if (cache.has(url)) continue;
      const { promise, isOwner } = getOrCreateInFlightParse(inflightParseKey(userId, url), () =>
        runSingleParse(url, forceReparse, provider, userId, true),
      );

      const parsed = await promise;
      if (isOwner) {
        aiUsageItems.push(...parsed.usage);
      }
      if (parsed.reusedFromOtherUser) {
        reusedFromOtherUserCount += 1;
      }

      const finalResult = parsed.result;

      if (isOwner && parsed.parsedFresh) newParsedCount += 1;

      if (finalResult.closed || !finalResult.descriptionText?.trim()) {
        failedOrClosedCount += 1;
      }

      cache.set(url, finalResult);

      const usageSumUsd =
        isOwner && parsed.parsedFresh && parsed.usage.length > 0
          ? parsed.usage.reduce((s, u) => s + u.totalCostUsd, 0)
          : undefined;
      if (usageSumUsd !== undefined) {
        costPerUrl.set(url, usageSumUsd);
      } else if (parsed.reusedFromOtherUser && parsed.reusedCostUsd != null && parsed.reusedCostUsd > 0) {
        costPerUrl.set(url, parsed.reusedCostUsd);
      }

      try {
        // Save updated result (re-parse overwrites cache; charge and history are done above/below).
        await prisma.parsedJobCache.upsert({
          where: { userId_url: { userId, url } },
          create: {
            userId,
            url,
            payload: finalResult,
            ...(usageSumUsd !== undefined
              ? { lastParseCostUsd: new Prisma.Decimal(usageSumUsd.toFixed(6)) }
              : {}),
          },
          update: {
            payload: finalResult,
            ...(usageSumUsd !== undefined
              ? { lastParseCostUsd: new Prisma.Decimal(usageSumUsd.toFixed(6)) }
              : {}),
          },
        });
      } catch {
        // ignore
      }
    }

    if (!isAdmin && isRateMode) {
      for (const url of urls) {
        const costUsd = costPerUrl.get(url) ?? 0;
        if (costUsd <= 0) continue;
        try {
          await debitUserCredits({
            userId,
            action: CreditActionType.JD_PARSE,
            units: 1,
            baseAiCostPerUnitUsd: costUsd,
            aiProvider: provider,
            reference: `jobs.parse:${Date.now()}:${url.slice(0, 50)}`,
            metadata: { url, reparse: forceReparse, aiProvider: provider },
          });
        } catch (err) {
          if (err instanceof BillingError) {
            return reply.status(err.statusCode).send({
              error: err.message,
              code: err.code,
            });
          }
          return reply.status(500).send({
            error: 'Failed to charge for JD parse',
            code: 'BILLING_DEBIT_FAILED',
          });
        }
      }
    }

    // Re-parse/re-tailor: we charge user, save updated results (upsert above), and add to parsing count/history here.
    // Count includes all results: parsed, closed, failed, error (so closed/failed/error add to count).
    const totalParseCount = urls.length;
    const successfulParseCount = Math.max(0, urls.length - failedOrClosedCount);
    await Promise.all([
      ...(totalParseCount > 0
        ? [
            logUserAction(userId, UserActionType.JD_PARSED, totalParseCount, {
              requestedCount: urls.length,
              successfulCount: successfulParseCount,
              parsedFreshCount: newParsedCount,
              cacheHitCount: Math.max(0, urls.length - newParsedCount),
              failedOrClosedCount,
              reusedFromOtherUserCount,
              reparse: forceReparse,
            }),
          ]
        : []),
      logAiUsage(userId, 'jobs.parse', aiUsageItems, {
        requestedCount: urls.length,
        failedOrClosedCount,
        reusedFromOtherUserCount,
      }),
    ]);

    // Keep parsed JD cache bounded for long-term performance/cost.
    try {
      await pruneParsedJobCacheForUser(userId);
    } catch {
      // ignore cache maintenance failures
    }

    const results = urls
      .map((u) => cache.get(u))
      .filter(Boolean) as ParsedJob[];
    return reply.send({ jobs: results });
  });

  /** Stream parse: process URLs one-by-one and send progress + each result via SSE (no threads). */
  app.post<{
    Body: { urls: string[]; forceReparse?: boolean; aiProvider?: AiProvider };
  }>('/jobs/parse/stream', { preHandler: requireAuth }, async (request, reply) => {
    const userId = (request as AuthenticatedRequest).user?.sub;
    const userEmail = (request as AuthenticatedRequest).user?.email;
    if (!userId) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }

    const rawUrls = (request.body?.urls ?? []).filter(Boolean);
    const urls = rawUrls.map(normalizeUrl).filter(Boolean);
    if (!urls.length) {
      return reply.status(400).send({ error: 'urls array is required' });
    }
    if (urls.length > MAX_BATCH_SIZE) {
      return reply.status(400).send({
        error: `Maximum ${MAX_BATCH_SIZE} job links per batch. Please reduce the number of links to ${MAX_BATCH_SIZE} or fewer.`,
        code: 'BATCH_LIMIT_EXCEEDED',
        maxBatchSize: MAX_BATCH_SIZE,
      });
    }

    const isAdmin = isAdminEmail(userEmail);
    if (!isAdmin) {
      const balance = await getUserBalance(userId);
      const requiredUsd = urls.length * MIN_BALANCE_PER_PARSE_USD;
      if (balance < requiredUsd) {
        return reply.status(402).send({
          error: `Insufficient balance. You need at least $${requiredUsd.toFixed(2)} (${urls.length} × $${MIN_BALANCE_PER_PARSE_USD.toFixed(2)}-max estimated cost per parse). Current balance: $${balance.toFixed(2)}.`,
          code: 'INSUFFICIENT_CREDITS',
          requiredUsd,
          balanceUsd: balance,
          requestedCount: urls.length,
        });
      }
    }

    const billingConfig = await getBillingConfigDto();
    const isRateMode = billingConfig.pricingMode === 'RATE';
    const forceReparse = Boolean(request.body?.forceReparse);
    const canUsePremiumFeatures = await userHasPremiumGenerateFeatures(userId, userEmail);
    const provider = canUsePremiumFeatures
      ? normalizeProvider(request.body?.aiProvider)
      : 'OPENAI';

    if (!isAdmin && !isRateMode) {
      try {
        await debitUserCredits({
          userId,
          action: CreditActionType.JD_PARSE,
          units: urls.length,
          aiProvider: provider,
          reference: `jobs.parse.stream:${Date.now()}`,
          metadata: { requestedCount: urls.length, reparse: forceReparse, aiProvider: provider },
        });
      } catch (err) {
        if (err instanceof BillingError) {
          return reply.status(err.statusCode).send({ error: err.message, code: err.code });
        }
        return reply.status(500).send({ error: 'Failed to charge JD parse credits', code: 'BILLING_DEBIT_FAILED' });
      }
    }

    if (!(await hasAiClientForProvider(provider))) {
      return reply.status(500).send({
        error:
          provider === 'DEEPSEEK'
            ? 'DeepSeek API key is not configured for JD parsing'
            : 'OpenAI API key is not configured for JD parsing',
      });
    }

    
    const cache = new Map<string, ParsedJob>();
    const costPerUrl = new Map<string, number>();
    const aiUsageItems: AiUsageCost[] = [];
    let newParsedCount = 0;
    let failedOrClosedCount = 0;
    let reusedFromOtherUserCount = 0;

    if (!forceReparse && urls.length) {
      try {
        const filled = await fillParseCacheFromGlobalHistory({
          userId,
          urls,
          forceReparse: false,
        });
        filled.cache.forEach((job, u) => cache.set(u, job));
        filled.costPerUrl.forEach((c, u) => costPerUrl.set(u, c));
        reusedFromOtherUserCount += filled.reusedFromOtherUserCount;
      } catch {
        // ignore
      }
    }

    const raw = reply.raw;
    const origin = request.headers.origin;
    const corsHeaders: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': origin || '*',
    };
    if (origin) {
      corsHeaders['Access-Control-Allow-Credentials'] = 'true';
    }
    raw.writeHead(200, corsHeaders);
    const send = (data: object) => {
      raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    let aborted = false;
    raw.on('close', () => { aborted = true; });

    let completedCount = 0;
    for (const url of urls) {
      if (aborted) break;
      if (cache.has(url)) {
        completedCount += 1;
        send({ type: 'progress', index: completedCount, total: urls.length, url });
        send({ type: 'job', job: cache.get(url) });
      }
    }

    const queue = urls.filter((u) => !cache.has(u));
    const concurrency = Math.min(PARSE_STREAM_CONCURRENCY, queue.length);
    if (queue.length > 0 && concurrency > 0) {
      const runWorker = async () => {
        while (queue.length > 0 && !aborted) {
          const url = queue.shift()!;
        const parsed = await runSingleParse(url, forceReparse, provider, userId, true);
          if (parsed.reusedFromOtherUser) reusedFromOtherUserCount += 1;
          if (parsed.usage.length) aiUsageItems.push(...parsed.usage);

          const finalResult = parsed.result;

          if (parsed.parsedFresh) newParsedCount += 1;

          if (finalResult.closed || !finalResult.descriptionText?.trim()) failedOrClosedCount += 1;
          cache.set(url, finalResult);

          const usageSumUsd =
            parsed.parsedFresh && parsed.usage.length > 0
              ? parsed.usage.reduce((s, u) => s + u.totalCostUsd, 0)
              : undefined;
          if (usageSumUsd !== undefined) {
            costPerUrl.set(url, usageSumUsd);
          } else if (parsed.reusedCostUsd != null && parsed.reusedCostUsd > 0) {
            costPerUrl.set(url, parsed.reusedCostUsd);
          }

          try {
            await prisma.parsedJobCache.upsert({
              where: { userId_url: { userId, url } },
              create: {
                userId,
                url,
                payload: finalResult,
                ...(usageSumUsd !== undefined
                  ? { lastParseCostUsd: new Prisma.Decimal(usageSumUsd.toFixed(6)) }
                  : {}),
              },
              update: {
                payload: finalResult,
                ...(usageSumUsd !== undefined
                  ? { lastParseCostUsd: new Prisma.Decimal(usageSumUsd.toFixed(6)) }
                  : {}),
              },
            });
          } catch {
            // ignore
          }

          completedCount += 1;
          send({ type: 'progress', index: completedCount, total: urls.length, url });
          send({ type: 'job', job: finalResult });
        }
      };
      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
    }

    // Close the stream as soon as parsed jobs are ready. Billing, telemetry, and
    // cache pruning can take noticeable time; delaying `done` made the UI stay
    // in "parsing" after the last `job` event (fetch stream not finished).
    const results = urls.map((u) => cache.get(u)).filter(Boolean) as ParsedJob[];
    send({ type: 'done', jobs: results });
    raw.end();

    if (!aborted && !isAdmin && isRateMode) {
      await Promise.all(
        urls.map(async (url) => {
          const costUsd = costPerUrl.get(url) ?? 0;
          if (costUsd <= 0) return;
          try {
            await debitUserCredits({
              userId,
              action: CreditActionType.JD_PARSE,
              units: 1,
              baseAiCostPerUnitUsd: costUsd,
              aiProvider: provider,
              reference: `jobs.parse.stream:${Date.now()}:${url.slice(0, 50)}`,
              metadata: { url, reparse: forceReparse, aiProvider: provider },
            });
          } catch {
            // skip per-url debit failure
          }
        }),
      );
    }

    const totalParseCount = urls.length;
    const successfulParseCount = Math.max(0, urls.length - failedOrClosedCount);
    if (!aborted && totalParseCount > 0) {
      await Promise.all([
        logUserAction(userId, UserActionType.JD_PARSED, totalParseCount, {
          requestedCount: urls.length,
          successfulCount: successfulParseCount,
          parsedFreshCount: newParsedCount,
          cacheHitCount: Math.max(0, urls.length - newParsedCount),
          failedOrClosedCount,
          reusedFromOtherUserCount,
          reparse: forceReparse,
        }),
        logAiUsage(userId, 'jobs.parse', aiUsageItems, {
          requestedCount: urls.length,
          failedOrClosedCount,
          reusedFromOtherUserCount,
        }),
      ]);
    }

    try {
      await pruneParsedJobCacheForUser(userId);
    } catch {
      // ignore
    }
  });
}

