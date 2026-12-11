'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Filter,
  History,
  LinkIcon,
  ListChecks,
  Loader2,
  Sparkles,
  StopCircle,
  Trash2,
  Eye,
  X,
  RotateCcw,
} from 'lucide-react';
import { pdf } from '@react-pdf/renderer';
import JSZip from 'jszip';
import { ResumePdfDocument } from '@/components/renderer/ResumePdfPreview';
import { NavPageHeader } from '@/components/nav/NavPageHeader';
import { BrandAppIcon } from '@/components/brand/BrandAppIcon';
import { BRAND_COMPANY } from '@/lib/branding';
import { AlertModal } from '@/components/ui/AlertModal';
import { StatCard } from '@/components/ui/StatCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { btnPrimary, btnSecondary, selectBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';
import {
  mergeJdBodyParts,
  normalizeJobPicklists,
  computeJdQualityPercent,
} from '@/lib/jdBundleText';
import {
  type ExtractedJdFromPlainText,
  extractStructuredFieldsFromJdPlainText,
  mergeExtractedIntoJdForm,
} from '@/lib/jdPlainTextExtract';

/** Build a safe folder name: {company}, {job id}, {job title}, {location or work type}, {salary} */
function folderNameForRow(row: JobRow, tableIndex: number, totalRowsForPadding?: number): string {
  const bad = new RegExp('[\\s\\\\/:*?"<>|]+', 'g');
  const sanitize = (s: string, max = 40) =>
    s.replace(bad, '_').replace(/_+/g, '_').slice(0, max).replace(/_$/, '') || '_';
  const pad =
    Math.max(2, String(Math.max(totalRowsForPadding ?? tableIndex, tableIndex, 1)).length);
  const indexPrefix = String(Math.max(1, tableIndex)).padStart(pad, '0');
  const company = sanitize(row.company ?? 'Company');
  const jobId = (row.id ?? '').slice(0, 12);
  const title = sanitize(row.title ?? 'Job', 50);
  const locationOrWork = [row.location, row.workModel, row.jobType].filter(Boolean).join(' ') || '—';
  const loc = sanitize(locationOrWork, 30);
  const salary = sanitize(row.salaryText ?? '—', 25);
  const parts = [company, jobId, title, loc, salary].filter(Boolean);
  const base = parts.join('_').slice(0, 140);
  return `${indexPrefix}_${base}_${(row.id ?? '').slice(0, 8)}`;
}

/** Folder / download base names for Job Links rows — always follows # column (start number + row index). */
function exportFolderNameForWorkspaceRow(
  row: JobRow,
  allRows: JobRow[],
  tableStartNumber = 1,
): string {
  const tableLen = allRows.length;
  const pos = allRows.findIndex((r) => r.id === row.id);
  const tablePosition = pos >= 0 ? tableStartNumber + pos : tableStartNumber;
  const maxIndexForPadding =
    tableLen > 0 ? tableStartNumber + tableLen - 1 : tableStartNumber;
  return folderNameForRow(row, tablePosition, maxIndexForPadding);
}

function folderNameForTailorHistory(
  row: TailorHistoryItem,
  indexInSelection?: number,
  selectionLen?: number,
): string {
  const stored = row.exportFolderName?.trim();
  if (stored) return stored;
  if (
    typeof indexInSelection === 'number' &&
    typeof selectionLen === 'number' &&
    selectionLen > 0
  ) {
    const pad = Math.max(2, String(selectionLen).length);
    return `result-${String(indexInSelection).padStart(pad, '0')}-${row.id.slice(0, 8)}`;
  }
  const label = row.jobUrl
    ? (() => {
        try {
          return new URL(row.jobUrl).pathname.replace(/\//g, '-').slice(1, 30) || 'result';
        } catch {
          return 'result';
        }
      })()
    : 'result';
  return `tailored-${label}-${row.id.slice(0, 8)}`;
}

function safeZipDownloadBaseName(name: string, fallback: string): string {
  const t = name.replace(/\.+$/g, '').trim().slice(0, 180) || fallback;
  return t.replace(/[\s\\/:*?"<>|]+/g, '_').replace(/_+/g, '_') || fallback;
}

/** null = tailored JSON is usable for PDF/DOCX export; otherwise a short reason for the user. */
function tailoredResumeJsonProblem(json: string | null | undefined): string | null {
  const s = json == null ? '' : String(json).trim();
  if (!s) return 'missing or empty';
  try {
    const v = JSON.parse(s);
    if (v === null || typeof v !== 'object' || Array.isArray(v)) {
      return 'must be a JSON object';
    }
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return `invalid JSON (${msg})`;
  }
}

/** Job links “Download selected” ZIP: stop waiting for client PDF and continue with DOCX / next row. */
const JOB_LINKS_ZIP_RESUME_PDF_TIMEOUT_MS = 10_000;

/** Result of one client-side PDF attempt (used for ZIP + error text). */
type TailoredResumePdfZipLoadResult = {
  blob: Blob | null;
  /** When `blob` is null, human-readable reason (schema, parse, render, etc.). */
  errorMessage: string | null;
};

type JobLinksZipPdfRace =
  | { outcome: 'blob'; blob: Blob }
  | { outcome: 'failed'; errorMessage: string }
  | { outcome: 'timeout' };

async function raceResumePdfBlobForJobLinksZip(
  load: () => Promise<TailoredResumePdfZipLoadResult>,
  timeoutMs: number,
): Promise<JobLinksZipPdfRace> {
  /** DOM timers are numeric; avoids NodeJS.Timeout vs number mismatch in client typings. */
  let tid: number | undefined;
  const timeoutP = new Promise<JobLinksZipPdfRace>((resolve) => {
    tid = window.setTimeout(() => resolve({ outcome: 'timeout' }), timeoutMs) as number;
  });
  const loadP = load()
    .then((result) => {
      if (tid !== undefined) window.clearTimeout(tid);
      if (result.blob) return { outcome: 'blob' as const, blob: result.blob };
      return {
        outcome: 'failed' as const,
        errorMessage: result.errorMessage?.trim() || 'PDF export returned no file.',
      };
    })
    .catch((e) => {
      if (tid !== undefined) window.clearTimeout(tid);
      const msg = e instanceof Error ? e.message : String(e);
      return {
        outcome: 'failed' as const,
        errorMessage: msg.trim() || 'Unexpected error during PDF generation.',
      };
    });
  return Promise.race([loadP, timeoutP]);
}

function readmeSkippedInvalidTailoredResume(jobLinkLabel: string): string {
  return [
    'Resume PDF and Word export were skipped because the stored tailored resume data is missing or invalid.',
    '',
    `Job link: ${jobLinkLabel}`,
    '',
    'Regenerate tailored results for this job (Job Links: select the row → Generate), or re-run from Generation history, then download again.',
  ].join('\n');
}

type DownloadIssuesModalState =
  | {
      source: 'job-links';
      rows: Array<{ rowId: string; url: string; details: string[] }>;
    }
  | {
      source: 'history';
      rows: Array<{ historyId: string; jobUrl: string; details: string[] }>;
    };

type JobLinkIssueAccumulator = Map<string, { url: string; details: string[] }>;
type HistoryIssueAccumulator = Map<string, { jobUrl: string; details: string[] }>;

function addJobLinkDownloadIssue(acc: JobLinkIssueAccumulator, row: JobRow, detail: string) {
  let e = acc.get(row.id);
  if (!e) {
    e = { url: row.url, details: [] };
    acc.set(row.id, e);
  }
  e.details.push(detail);
}

function addHistoryDownloadIssue(acc: HistoryIssueAccumulator, row: TailorHistoryItem, detail: string) {
  let e = acc.get(row.id);
  if (!e) {
    e = { jobUrl: row.jobUrl?.trim() || '—', details: [] };
    acc.set(row.id, e);
  }
  e.details.push(detail);
}

function jobLinkIssuesFromAccumulator(acc: JobLinkIssueAccumulator): DownloadIssuesModalState {
  return {
    source: 'job-links',
    rows: Array.from(acc.entries()).map(([rowId, v]) => ({
      rowId,
      url: v.url,
      details: v.details,
    })),
  };
}

function historyIssuesFromAccumulator(acc: HistoryIssueAccumulator): DownloadIssuesModalState {
  return {
    source: 'history',
    rows: Array.from(acc.entries()).map(([historyId, v]) => ({
      historyId,
      jobUrl: v.jobUrl,
      details: v.details,
    })),
  };
}

type JobRowStatus = 'idle' | 'parsing' | 'parsed' | 'error' | 'closed';

type JobRow = {
  id: string;
  url: string;
  title?: string;
  company?: string;
  location?: string;
  source: string;
  jdStatus: JobRowStatus;
  jdError?: string;
  resumeStatus?: 'not_started' | 'in_progress' | 'generated';
  tailorError?: string;
  atsScore?: number;
  originalAtsScore?: number;
  coverLetterStatus?: 'not_started' | 'generated';
  selected: boolean;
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
  tailoredResume?: string;
  coverLetter?: string;
  /** Set after successful tailoring (matches server-stored export folder name). */
  exportFolderName?: string;
  /** Base resume used for the tailored snapshot (multi-resume accounts). */
  tailoredBaseResumeId?: string | null;
};

function normalizeJobLinkTitleCompanyPart(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Same key ⇒ same job for optional “filter duplicate jobs” (company + title); unparsed rows never merge. */
function jobLinkDuplicateGroupKey(row: JobRow): string {
  const company = normalizeJobLinkTitleCompanyPart(row.company ?? '');
  const title = normalizeJobLinkTitleCompanyPart(row.title ?? '');
  if (!company || !title) return `__unique__:${row.id}`;
  return `${company}\u0000${title}`;
}

function extractJobIdFromUrl(url: string): string | null {
  const raw = String(url ?? '').trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    // Common job-id-ish query params across boards.
    const paramKeys = [
      'jobid',
      'job_id',
      'job',
      'jobkey',
      'jk', // Indeed
      'jid',
      'gh_jid', // Greenhouse
      'gh_src',
      'lever-via',
      'reqid',
      'requisitionid',
      'requisition_id',
      'rid',
      'posting',
      'posting_id',
      'id',
    ];
    for (const k of paramKeys) {
      const v = u.searchParams.get(k);
      if (v && v.trim()) return v.trim();
      // Some params appear in different case
      const v2 = u.searchParams.get(k.toUpperCase());
      if (v2 && v2.trim()) return v2.trim();
    }

    // Fall back: last path segment if it looks like an id (not empty, not "jobs", etc.).
    const parts = u.pathname.split('/').filter(Boolean);
    if (!parts.length) return null;
    const last = parts[parts.length - 1];
    const cleaned = last.replace(/\.(html|htm)$/i, '').trim();
    if (!cleaned) return null;
    // Prefer segments that contain digits or are long-ish (avoid "jobs", "view", etc.)
    const hasDigits = /\d/.test(cleaned);
    if (hasDigits) return cleaned;
    if (cleaned.length >= 10 && /^[a-z0-9-_]+$/i.test(cleaned)) return cleaned;
    return null;
  } catch {
    return null;
  }
}

/** Same extracted job id ⇒ same job link (best effort). If no id can be extracted, rows never merge. */
function jobLinkDuplicateIdKey(row: JobRow): string {
  const id = extractJobIdFromUrl(row.url);
  if (!id) return `__unique__:${row.id}`;
  return normalizeJobLinkTitleCompanyPart(id);
}

function buildNewJobLinkRows(urls: string[]): JobRow[] {
  const out: JobRow[] = [];
  const ts = Date.now();
  let i = 0;
  for (const url of urls) {
    const key = url.trim();
    if (!key) continue;
    let hostname = '';
    try {
      hostname = new URL(key).hostname.replace(/^www\./, '');
    } catch {
      hostname = '';
    }
    out.push({
      id: `${ts}-${i}-${Math.random().toString(36).slice(2, 9)}`,
      url: key,
      source: hostname,
      jdStatus: 'idle',
      selected: true,
    });
    i += 1;
  }
  return out;
}

type ParsedJob = {
  url: string;
  title?: string;
  company?: string;
  location?: string;
  /** Optional; stored in parsed cache JSON when user edits JD */
  source?: string;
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
  updatedAt?: string;
};

type ParsedHistoryItem = ParsedJob & { id: string };
type HistoryResponse = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: ParsedHistoryItem[];
};

type TailorHistoryItem = {
  id: string;
  userId: string;
  baseResumeId?: string | null;
  baseResume?: { id: string; name: string } | null;
  jobId?: string | null;
  jobUrl?: string | null;
  status: 'SUCCESS' | 'FAILED';
  atsScore?: number | null;
  hasResume: boolean;
  hasCoverLetter: boolean;
  error?: string | null;
  createdAt: string;
  tailoredResumeJson?: string | null;
  coverLetter?: string | null;
  jdText?: string | null;
  exportFolderName?: string | null;
};

type TailorHistoryResponse = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: TailorHistoryItem[];
};

type AiProvider = 'OPENAI' | 'DEEPSEEK';
type ExperienceUpdateCount = 1 | 2 | 'all';

const AI_PROVIDER_STORAGE_KEY = 'generate.aiProvider';
const EXPERIENCE_UPDATE_STORAGE_KEY = 'generate.experienceUpdateCount';

function normalizeAiProvider(value: unknown): AiProvider {
  return value === 'DEEPSEEK' ? 'DEEPSEEK' : 'OPENAI';
}

function normalizeExperienceUpdateCount(value: unknown): ExperienceUpdateCount {
  if (value === 'all' || value === 'ALL') return 'all';
  if (value === 2 || value === '2') return 2;
  return 1;
}

function loadStoredAiProvider(): AiProvider {
  if (typeof window === 'undefined') return 'OPENAI';
  try {
    return normalizeAiProvider(window.localStorage.getItem(AI_PROVIDER_STORAGE_KEY));
  } catch {
    return 'OPENAI';
  }
}

function loadStoredExperienceUpdateCount(): ExperienceUpdateCount {
  if (typeof window === 'undefined') return 1;
  try {
    return normalizeExperienceUpdateCount(
      window.localStorage.getItem(EXPERIENCE_UPDATE_STORAGE_KEY),
    );
  } catch {
    return 1;
  }
}

type TailorJobPayload = {
  jobId: string;
  url: string;
  jdText: string;
  exportFolderName?: string;
};

type PendingTailorBatch = {
  resumeId: string;
  customPrompt?: string;
  aiProvider?: AiProvider;
  experienceUpdateCount?: ExperienceUpdateCount;
  jobs: TailorJobPayload[];
  createdAt: number;
  /** Original batch size (denominator for progress); kept across retries of the remainder. */
  sessionTotalJobs?: number;
  /** Jobs already completed before the current `jobs` remainder (numerator offset). */
  jobsAlreadyDone?: number;
};

type Props = {
  apiUrl: string;
  accessToken: string | null;
  userName: string;
  isAdmin?: boolean;
  /** Important clients (and admins) can use DeepSeek + multi-experience options. */
  importantClient?: boolean;
};

type UsageSummary = {
  totals: {
    parsedJds: number;
    generatedResumes: number;
    jdParseUsed: number;
    tailorUsed: number;
    spentCostUsd: number;
  };
  today: {
    parsedJds: number;
    generatedResumes: number;
    jdParseUsed: number;
    tailorUsed: number;
    spentCostUsd: number;
  };
  limits: {
    isAdmin: boolean;
  };
  remaining: {
    jdParse: number | null;
    tailor: number | null;
  };
  billing: {
    active: boolean;
    pricingMode: 'FIXED' | 'RATE';
    jdParseCostUsd: number;
    tailorCostUsd: number;
    balanceUsd: number;
    affordableJdParseCount: number | null;
    affordableTailorCount: number | null;
  };
  subscription: {
    plan: 'FREE' | 'BASIC' | 'PRO';
    resumeLimit: number | null;
    resumesUsed: number;
    resumesRemaining: number | null;
    billingCycle?: 'MONTHLY' | 'YEARLY' | null;
    periodEndAt?: string | null;
  };
};

const MAX_BATCH_SIZE = 200;
const TAILOR_CUSTOM_PROMPT_MAX = 5000;

/** Example optional-preferences wording (user-editable); not enforced by the server. */
const TAILOR_SAMPLE_PREFERENCES = `The headline must only have 2 or 3 words.
The most recent role must have 2 project and each project must have 5 sections and each sections must have 2 or 3 rich bullet sentence.
All every bullet must have 20~30 words.`;
const TAILOR_PENDING_BATCH_STORAGE_KEY = 'aicraftrp-tailor-pending-batch-v1';
const JD_LINKS_TABLE_START_KEY = 'aicraftrp-jd-links-table-start-v1';
/** Persisted while a tailor stream/single request is in flight so Stop stays visible after refresh/error. */
const TAILOR_SESSION_ACTIVE_KEY = 'aicraftrp-tailor-session-active-v1';

const JD_PARSE_LEAVE_MESSAGE =
  'Job descriptions are still being parsed. Leave this page? In-progress parses may be interrupted.';

export function GenerateJobLinksWorkspace({
  apiUrl,
  accessToken,
  userName,
  isAdmin = false,
  importantClient = false,
}: Props) {
  const canUsePremiumGenerateFeatures = isAdmin || importantClient;
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'links' | 'history'>('links');
  const [rows, setRows] = useState<JobRow[]>([]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteValue, setPasteValue] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgressCompleted, setParseProgressCompleted] = useState(0);
  const [parseProgressTotal, setParseProgressTotal] = useState(0);
  const [tailorProgressCompleted, setTailorProgressCompleted] = useState(0);
  const [tailorProgressTotal, setTailorProgressTotal] = useState(0);
  const [globalError, setGlobalError] = useState<string | null>(null);
  /** Full list of ZIP download issues (kept after closing modal so user can reopen). */
  const [downloadIssuesDetail, setDownloadIssuesDetail] = useState<DownloadIssuesModalState | null>(null);
  const [downloadIssuesModalOpen, setDownloadIssuesModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const parseSelectedButtonRef = useRef<HTMLButtonElement | null>(null);
  const generateSelectedButtonRef = useRef<HTMLButtonElement | null>(null);
  /** Aborts in-flight `/tailor/stream` or `/tailor/single` (closes SSE / cancels fetch). */
  const tailorAbortRef = useRef<AbortController | null>(null);
  const [previewRow, setPreviewRow] = useState<JobRow | null>(null);
  /** JD edit modal: structured fields + full-body textarea; synced when previewRow opens */
  const [jdEditModal, setJdEditModal] = useState({
    title: '',
    company: '',
    location: '',
    source: '',
    jobType: '' as string,
    workModel: '' as string,
    salaryText: '',
    closed: false,
    jdBodyText: '',
  });
  const [resumeSchemas, setResumeSchemas] = useState<Record<string, any>>({});
  const [resumes, setResumes] = useState<Array<{ id: string; name: string; planLocked?: boolean }>>([]);
  const [selectedResumeId, setSelectedResumeId] = useState<string | null>(null);
  const [isLoadingResumes, setIsLoadingResumes] = useState(false);
  const [historyRows, setHistoryRows] = useState<ParsedHistoryItem[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize] = useState(15);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyWindowHours, setHistoryWindowHours] = useState(0);
  const [tailorHistoryRows, setTailorHistoryRows] = useState<TailorHistoryItem[]>([]);
  const [tailorHistoryPage, setTailorHistoryPage] = useState(1);
  const [tailorHistoryTotalPages, setTailorHistoryTotalPages] = useState(1);
  const [tailorHistoryTotal, setTailorHistoryTotal] = useState(0);
  const [isTailorHistoryLoading, setIsTailorHistoryLoading] = useState(false);
  const [tailorHistoryWindowHours, setTailorHistoryWindowHours] = useState(0);
  const [historySubTab, setHistorySubTab] = useState<'generation' | 'parsed'>('generation');
  const [deletingTailorHistory, setDeletingTailorHistory] = useState(false);
  const [selectedParsedIds, setSelectedParsedIds] = useState<Set<string>>(new Set());
  const [deletingParsedHistory, setDeletingParsedHistory] = useState(false);
  const [usageSummary, setUsageSummary] = useState<UsageSummary | null>(null);
  const [reparseConfirmCount, setReparseConfirmCount] = useState(0);
  /** >0: confirm overwriting existing tailored results for selected links */
  const [tailorRegenerateConfirmCount, setTailorRegenerateConfirmCount] = useState(0);
  const [showTailorLimitAlert, setShowTailorLimitAlert] = useState(false);
  const [tailorCustomPrompt, setTailorCustomPrompt] = useState('');
  const [aiProvider, setAiProvider] = useState<AiProvider>('OPENAI');
  const [experienceUpdateCount, setExperienceUpdateCount] =
    useState<ExperienceUpdateCount>(1);

  useEffect(() => {
    if (!canUsePremiumGenerateFeatures) {
      setAiProvider('OPENAI');
      setExperienceUpdateCount(1);
      return;
    }
    setAiProvider(loadStoredAiProvider());
    setExperienceUpdateCount(loadStoredExperienceUpdateCount());
  }, [canUsePremiumGenerateFeatures]);

  const updateAiProvider = useCallback((next: AiProvider) => {
    if (!canUsePremiumGenerateFeatures) return;
    setAiProvider(next);
    try {
      window.localStorage.setItem(AI_PROVIDER_STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  }, [canUsePremiumGenerateFeatures]);

  const updateExperienceUpdateCount = useCallback((next: ExperienceUpdateCount) => {
    if (!canUsePremiumGenerateFeatures) return;
    setExperienceUpdateCount(next);
    try {
      window.localStorage.setItem(EXPERIENCE_UPDATE_STORAGE_KEY, String(next));
    } catch {
      // ignore storage failures
    }
  }, [canUsePremiumGenerateFeatures]);

  const effectiveAiProvider: AiProvider = canUsePremiumGenerateFeatures ? aiProvider : 'OPENAI';
  const effectiveExperienceUpdateCount: ExperienceUpdateCount = canUsePremiumGenerateFeatures
    ? experienceUpdateCount
    : 1;
  /** Set when `/api/resumes/:id` prompt has been loaded for the current `selectedResumeId` (avoids PATCH before hydrate). */
  const resumePromptHydratedRef = useRef<string | null>(null);
  /** True after the user edits the prompt locally; avoids a slow fetch overwriting in-progress typing. */
  const tailorPromptDirtyRef = useRef(false);
  const [isRetryingTailorBatch, setIsRetryingTailorBatch] = useState(false);
  const [editingUrlRowId, setEditingUrlRowId] = useState<string | null>(null);
  const [editingUrlValue, setEditingUrlValue] = useState('');
  const [copiedJobLinkRowId, setCopiedJobLinkRowId] = useState<string | null>(null);
  type JobLinksSortKey =
    | 'jobLink'
    | 'roleSource'
    | 'company'
    | 'jdParseStatus'
    | 'jdQuality'
    | 'resumeStatus'
    | 'ats'
    | 'coverLetter';
  const [jobLinksSort, setJobLinksSort] = useState<{ key: JobLinksSortKey; dir: 'asc' | 'desc' } | null>(null);
  const [jobLinksTableStartNumber, setJobLinksTableStartNumber] = useState(1);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<Set<string>>(new Set());
  const [downloadingSelectedHistory, setDownloadingSelectedHistory] = useState(false);
  const [isDownloadingJobLinksZip, setIsDownloadingJobLinksZip] = useState(false);
  /** Job Links “Download selected”: which tailored resume files to include in the ZIP */
  const [jobLinksZipIncludePdf, setJobLinksZipIncludePdf] = useState(true);
  const [jobLinksZipIncludeDocx, setJobLinksZipIncludeDocx] = useState(true);
  /** Job Links “Download selected” ZIP: folder progress + final zip step */
  const [jobLinksZipProgress, setJobLinksZipProgress] = useState<{
    current: number;
    total: number;
    phase: 'folders' | 'zip';
  } | null>(null);
  /** History “Download selected” ZIP */
  const [historyZipProgress, setHistoryZipProgress] = useState<{
    current: number;
    total: number;
    phase: 'folders' | 'zip';
  } | null>(null);
  /** Current step inside a folder (PDF vs DOCX vs cover) so the bar does not look stuck. */
  const [historyZipSubStep, setHistoryZipSubStep] = useState<string | null>(null);
  const [jobLinksZipSubStep, setJobLinksZipSubStep] = useState<string | null>(null);
  /** Single history row download: which row and current step */
  const [historyRowDownload, setHistoryRowDownload] = useState<{
    rowId: string;
    step: string;
  } | null>(null);
  /** True when localStorage has a pending tailor retry batch (survives refresh). */
  const [pendingTailorRetry, setPendingTailorRetry] = useState(false);
  /** True when a tailor session marker exists (batch/single in flight or interrupted). */
  const [tailorSessionActive, setTailorSessionActive] = useState(false);
  const historySelectAllRef = useRef<HTMLInputElement>(null);
  const parsedSelectAllRef = useRef<HTMLInputElement>(null);
  const copiedJobLinkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jobLinksToolbarHintTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [jobLinksToolbarHint, setJobLinksToolbarHint] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copiedJobLinkTimeoutRef.current) clearTimeout(copiedJobLinkTimeoutRef.current);
      if (jobLinksToolbarHintTimeoutRef.current) clearTimeout(jobLinksToolbarHintTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(JD_LINKS_TABLE_START_KEY);
      if (raw == null) return;
      const n = parseInt(raw, 10);
      if (Number.isFinite(n) && n >= 1) setJobLinksTableStartNumber(n);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(JD_LINKS_TABLE_START_KEY, String(jobLinksTableStartNumber));
    } catch {
      // ignore
    }
  }, [jobLinksTableStartNumber]);

  const hasSelection = useMemo(() => rows.some((r) => r.selected), [rows]);
  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);
  const unparsedSelectedCount = useMemo(
    () =>
      selectedRows.filter(
        (r) => r.jdStatus !== 'parsed' || !hasUsableJdContent(r),
      ).length,
    [selectedRows],
  );
  const selectedUrls = useMemo(
    () => rows.filter((r) => r.selected).map((r) => r.url),
    [rows],
  );
  const isTailoringInProgress = useMemo(
    () => rows.some((r) => r.resumeStatus === 'in_progress'),
    [rows],
  );

  const showTailorStopBar = useMemo(
    () =>
      isTailoringInProgress ||
      isRetryingTailorBatch ||
      tailorSessionActive ||
      pendingTailorRetry,
    [isTailoringInProgress, isRetryingTailorBatch, tailorSessionActive, pendingTailorRetry],
  );

  const guardNavigationDuringJdParse = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
      if (!isParsing) return;
      e.preventDefault();
      if (typeof window !== 'undefined' && window.confirm(JD_PARSE_LEAVE_MESSAGE)) {
        router.push(href);
      }
    },
    [isParsing, router],
  );

  /** When JD view opens, populate form + merged body textarea */
  useEffect(() => {
    if (previewRow) {
      setJdEditModal({
        title: previewRow.title ?? '',
        company: previewRow.company ?? '',
        location: previewRow.location ?? '',
        source: previewRow.source ?? '',
        jobType: previewRow.jobType ?? '',
        workModel: previewRow.workModel ?? '',
        salaryText: previewRow.salaryText ?? '',
        closed: previewRow.closed ?? false,
        jdBodyText: mergeJdBodyParts({
          descriptionText: previewRow.descriptionText,
          requirementsText: previewRow.requirementsText,
          responsibilitiesText: previewRow.responsibilitiesText,
          skillsText: previewRow.skillsText,
          benefitsText: previewRow.benefitsText,
        }),
      });
    }
  }, [previewRow]);

  const jdBodyTextRef = useRef(jdEditModal.jdBodyText);
  jdBodyTextRef.current = jdEditModal.jdBodyText;

  /** Auto-fill empty structured fields from pasted / edited JD body (client-side heuristics). */
  useEffect(() => {
    if (!previewRow) return;
    const body = String(jdEditModal.jdBodyText ?? '').trim();
    if (body.length < 40) return;
    const t = window.setTimeout(() => {
      const latest = String(jdBodyTextRef.current ?? '').trim();
      if (latest.length < 40) return;
      const extracted = extractStructuredFieldsFromJdPlainText(latest);
      setJdEditModal((prev) => mergeExtractedIntoJdForm(prev, extracted));
    }, 450);
    return () => window.clearTimeout(t);
  }, [previewRow, jdEditModal.jdBodyText]);

  useEffect(() => {
    if (!selectedResumeId || !accessToken) {
      setTailorCustomPrompt('');
      resumePromptHydratedRef.current = null;
      tailorPromptDirtyRef.current = false;
      return;
    }
    resumePromptHydratedRef.current = null;
    tailorPromptDirtyRef.current = false;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`${apiUrl}/api/resumes/${selectedResumeId}`, {
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          schema?: unknown;
          tailorUserPrompt?: string | null;
        };
        if (cancelled) return;
        if (data.schema) {
          setResumeSchemas((prev) => ({ ...prev, [selectedResumeId]: data.schema }));
        }
        const p = (typeof data.tailorUserPrompt === 'string' ? data.tailorUserPrompt : '').slice(
          0,
          TAILOR_CUSTOM_PROMPT_MAX,
        );
        if (!tailorPromptDirtyRef.current) {
          setTailorCustomPrompt(p);
        }
        resumePromptHydratedRef.current = selectedResumeId;
      } catch {
        if (!cancelled) resumePromptHydratedRef.current = selectedResumeId;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedResumeId, accessToken, apiUrl]);

  useEffect(() => {
    if (!selectedResumeId || !accessToken) return;
    if (resumePromptHydratedRef.current !== selectedResumeId) return;
    const id = selectedResumeId;
    const text = tailorCustomPrompt;
    const handle = window.setTimeout(() => {
      if (resumePromptHydratedRef.current !== id) return;
      void (async () => {
        try {
          const trimmed = text.trim().slice(0, TAILOR_CUSTOM_PROMPT_MAX);
          await fetch(`${apiUrl}/api/resumes/${id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: JSON.stringify({
              tailorUserPrompt: trimmed.length ? trimmed : null,
            }),
          });
        } catch {
          // ignore network errors
        }
      })();
    }, 800);
    return () => window.clearTimeout(handle);
  }, [tailorCustomPrompt, selectedResumeId, accessToken, apiUrl]);

  const savePendingTailorBatch = useCallback((batch: PendingTailorBatch) => {
    try {
      localStorage.setItem(TAILOR_PENDING_BATCH_STORAGE_KEY, JSON.stringify(batch));
      setPendingTailorRetry(true);
    } catch {
      // ignore storage failures
    }
  }, []);

  const clearPendingTailorBatch = useCallback(() => {
    try {
      localStorage.removeItem(TAILOR_PENDING_BATCH_STORAGE_KEY);
      setPendingTailorRetry(false);
    } catch {
      // ignore storage failures
    }
  }, []);

  const loadPendingTailorBatch = useCallback((): PendingTailorBatch | null => {
    try {
      const raw = localStorage.getItem(TAILOR_PENDING_BATCH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PendingTailorBatch;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.resumeId !== 'string' ||
        !Array.isArray(parsed.jobs) ||
        !parsed.jobs.length
      ) {
        return null;
      }
      const jobs = parsed.jobs
        .filter((j) => j && typeof j.jobId === 'string' && typeof j.url === 'string' && typeof j.jdText === 'string')
        .map((j) => ({
          jobId: j.jobId,
          url: j.url,
          jdText: j.jdText,
          ...(typeof j.exportFolderName === 'string' && j.exportFolderName.trim()
            ? { exportFolderName: j.exportFolderName.trim() }
            : {}),
        }));
      if (!jobs.length) return null;
      return {
        resumeId: parsed.resumeId,
        customPrompt: typeof parsed.customPrompt === 'string' ? parsed.customPrompt : undefined,
        aiProvider: normalizeAiProvider(parsed.aiProvider),
        experienceUpdateCount: normalizeExperienceUpdateCount(parsed.experienceUpdateCount),
        jobs,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
        sessionTotalJobs:
          typeof parsed.sessionTotalJobs === 'number' && parsed.sessionTotalJobs > 0
            ? parsed.sessionTotalJobs
            : undefined,
        jobsAlreadyDone:
          typeof parsed.jobsAlreadyDone === 'number' && parsed.jobsAlreadyDone >= 0
            ? parsed.jobsAlreadyDone
            : undefined,
      };
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    try {
      setTailorSessionActive(localStorage.getItem(TAILOR_SESSION_ACTIVE_KEY) === '1');
      setPendingTailorRetry(!!loadPendingTailorBatch());
    } catch {
      // ignore
    }
  }, [loadPendingTailorBatch]);

  const markTailorSessionActive = useCallback(() => {
    try {
      localStorage.setItem(TAILOR_SESSION_ACTIVE_KEY, '1');
      setTailorSessionActive(true);
    } catch {
      // ignore
    }
  }, []);

  const clearTailorSessionMarker = useCallback(() => {
    try {
      localStorage.removeItem(TAILOR_SESSION_ACTIVE_KEY);
      setTailorSessionActive(false);
    } catch {
      // ignore
    }
  }, []);

  const removeJobsFromPendingTailorBatch = useCallback(
    (jobIds: string[]) => {
      if (!jobIds.length) return;
      const pending = loadPendingTailorBatch();
      if (!pending) return;
      const idSet = new Set(jobIds);
      const remainingJobs = pending.jobs.filter((j) => !idSet.has(j.jobId));
      if (!remainingJobs.length) {
        clearPendingTailorBatch();
        return;
      }
      savePendingTailorBatch({
        ...pending,
        jobs: remainingJobs,
      });
    },
    [clearPendingTailorBatch, loadPendingTailorBatch, savePendingTailorBatch],
  );

  const isLikelyNetworkTailorError = useCallback((message: string | undefined, status?: number): boolean => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
    if (status === 502 || status === 503 || status === 504) return true;
    const s = String(message ?? '').toLowerCase();
    return (
      s.includes('network') ||
      s.includes('failed to fetch') ||
      s.includes('timeout') ||
      s.includes('timed out') ||
      s.includes('stream not supported') ||
      s.includes('tailoring bundle generation failed')
    );
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    void (async () => {
      try {
        setIsLoadingResumes(true);
        const res = await fetch(`${apiUrl}/api/resumes`, {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          resumes?: Array<{ id: string; name?: string; planLocked?: boolean }>;
        };
        const list =
          data.resumes?.map((r) => ({
            id: r.id,
            name: r.name || `Untitled resume (${r.id.slice(0, 6)})`,
            planLocked: Boolean(r.planLocked),
          })) ?? [];
        setResumes(list);
        if (list.length) {
          const unlocked = list.filter((r) => !r.planLocked);
          const curOk =
            selectedResumeId != null &&
            list.some((r) => r.id === selectedResumeId && !r.planLocked);
          if (!curOk) {
            setSelectedResumeId(unlocked[0]?.id ?? null);
          }
        }
      } catch {
        // ignore; user can still paste links
      } finally {
        setIsLoadingResumes(false);
      }
    })();
  }, [apiUrl, accessToken, selectedResumeId]);

  useEffect(() => {
    if (activeTab !== 'history') return;
    void loadHistoryPage(historyPage);
  }, [activeTab, historyPage, historyPageSize, historyWindowHours, accessToken, apiUrl]);

  useEffect(() => {
    setHistoryPage(1);
  }, [historyWindowHours]);

  useEffect(() => {
    if (activeTab !== 'history') return;
    void loadTailorHistoryPage(tailorHistoryPage);
  }, [activeTab, tailorHistoryPage, tailorHistoryWindowHours, accessToken, apiUrl]);

  useEffect(() => {
    setTailorHistoryPage(1);
  }, [tailorHistoryWindowHours]);

  async function loadUsageSummary() {
    if (!accessToken) return;
    try {
      const res = await fetch(`${apiUrl}/api/usage/summary`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as UsageSummary;
      setUsageSummary(data);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadUsageSummary();
  }, [accessToken, apiUrl, isParsing, isTailoringInProgress]);

  useEffect(() => {
    const blockUnload = (e: BeforeUnloadEvent) => {
      if (isParsing || isTailoringInProgress) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', blockUnload);
    return () => window.removeEventListener('beforeunload', blockUnload);
  }, [isParsing, isTailoringInProgress]);

  useEffect(() => {
    const el = historySelectAllRef.current;
    if (!el) return;
    const some = tailorHistoryRows.some((r) => selectedHistoryIds.has(r.id));
    const all = tailorHistoryRows.length > 0 && tailorHistoryRows.every((r) => selectedHistoryIds.has(r.id));
    el.indeterminate = some && !all;
  }, [tailorHistoryRows, selectedHistoryIds]);

  useEffect(() => {
    const el = parsedSelectAllRef.current;
    if (!el) return;
    const some = historyRows.some((r) => selectedParsedIds.has(r.id));
    const all = historyRows.length > 0 && historyRows.every((r) => selectedParsedIds.has(r.id));
    el.indeterminate = some && !all;
  }, [historyRows, selectedParsedIds]);

  /**
   * Pull job links from pasted/uploaded text by finding each `http://` / `https://` URL.
   * Does not split on commas or whitespace (commas can appear in query strings).
   * Preserves order and duplicate URL strings (dedupe is manual via “Filter duplicate jobs”).
   */
  function extractUrls(text: string): string[] {
    const re = /https?:\/\/[^\s]+/gi;
    const matches = text.match(re);
    if (!matches?.length) return [];
    return matches.map((m) => m.trim()).filter(Boolean);
  }

  /** Match server `normalizeUrl` in jobs.ts — use only when comparing rows to API/stream/history payloads. */
  function normalizeJobParseUrl(url: string | undefined | null): string {
    const raw = String(url ?? '').trim();
    if (!raw) return raw;
    try {
      const u = new URL(raw);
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

  /** Dedupe by trimmed string only; preserves full query/hash the user provided. */
  function buildUniqueUrlOrder(urls: string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const u of urls) {
      const t = u.trim();
      if (!t) continue;
      if (seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
    return out;
  }

  function updateRowUrl(rowId: string, newUrl: string) {
    const trimmed = newUrl.trim();
    if (!trimmed) return;
    let hostname = '';
    try {
      const u = new URL(trimmed);
      hostname = u.hostname.replace(/^www\./, '');
    } catch {
      return; // invalid URL, don't update
    }
    setRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              url: trimmed,
              source: hostname,
              jdStatus: 'idle' as const,
              jdError: undefined,
              title: undefined,
              company: undefined,
              location: undefined,
              descriptionText: undefined,
              requirementsText: undefined,
              responsibilitiesText: undefined,
              skillsText: undefined,
              benefitsText: undefined,
              salaryText: undefined,
              jobType: undefined,
              workModel: undefined,
              closed: undefined,
              confidence: undefined,
            }
          : r,
      ),
    );
    setEditingUrlRowId(null);
  }

  function copyJobLinkToClipboard(rowId: string, url: string) {
    const text = url.trim();
    if (!text || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(() => {
      if (copiedJobLinkTimeoutRef.current) clearTimeout(copiedJobLinkTimeoutRef.current);
      setCopiedJobLinkRowId(rowId);
      copiedJobLinkTimeoutRef.current = setTimeout(() => {
        setCopiedJobLinkRowId(null);
        copiedJobLinkTimeoutRef.current = null;
      }, 2000);
    });
  }

  function toEffectiveJdText(row: {
    title?: string;
    company?: string;
    descriptionText?: string;
    requirementsText?: string;
    responsibilitiesText?: string;
    skillsText?: string;
    benefitsText?: string;
  }): string {
    const chunks: string[] = [];
    if (row.title) chunks.push(`Title: ${row.title}`);
    if (row.company) chunks.push(`Company: ${row.company}`);
    if (row.descriptionText) chunks.push(`Description:\n${row.descriptionText}`);
    if (row.requirementsText) chunks.push(`Requirements:\n${row.requirementsText}`);
    if (row.responsibilitiesText) {
      chunks.push(`Responsibilities:\n${row.responsibilitiesText}`);
    }
    if (row.skillsText) chunks.push(`Skills / Background:\n${row.skillsText}`);
    if (row.benefitsText) chunks.push(`Benefits / Perks:\n${row.benefitsText}`);
    return chunks.join('\n\n').trim();
  }

  function toStructuredParsedJdText(row: {
    title?: string;
    company?: string;
    location?: string;
    descriptionText?: string;
    requirementsText?: string;
    responsibilitiesText?: string;
    skillsText?: string;
    benefitsText?: string;
    salaryText?: string;
    jobType?: string;
    workModel?: string;
    closed?: boolean;
    confidence?: number;
  }): string {
    const structured = {
      title: row.title ?? '',
      company: row.company ?? '',
      location: row.location ?? '',
      descriptionText: row.descriptionText ?? '',
      requirementsText: row.requirementsText ?? '',
      responsibilitiesText: row.responsibilitiesText ?? '',
      skillsText: row.skillsText ?? '',
      benefitsText: row.benefitsText ?? '',
      salaryText: row.salaryText ?? '',
      jobType: row.jobType ?? '',
      workModel: row.workModel ?? '',
      closed: Boolean(row.closed),
      confidence:
        typeof row.confidence === 'number' && Number.isFinite(row.confidence)
          ? Math.max(0, Math.min(1, row.confidence))
          : 0,
    };
    return JSON.stringify(structured, null, 2);
  }

  function hasUsableJdContent(row: {
    descriptionText?: string;
    requirementsText?: string;
    responsibilitiesText?: string;
    skillsText?: string;
    benefitsText?: string;
  }): boolean {
    return !!(
      row.descriptionText?.trim() ||
      row.requirementsText?.trim() ||
      row.responsibilitiesText?.trim() ||
      row.skillsText?.trim() ||
      row.benefitsText?.trim()
    );
  }

  function rowNeedsJdQualityHighlight(row: JobRow): boolean {
    if (row.jdStatus === 'parsed') return false;
    const pct = computeJdQualityPercent(row);
    return pct != null && pct < 60;
  }

  function statusFromParsed(job: ParsedJob): Pick<JobRow, 'jdStatus' | 'jdError'> {
    const hasContent = hasUsableJdContent(job);
    const isClosed = !!job.closed;
    return {
      jdStatus: isClosed ? 'closed' : hasContent ? 'parsed' : 'error',
      jdError: isClosed ? 'Job closed' : hasContent ? undefined : 'No JD found',
    };
  }

  function applyParsedToRows(parsedJobs: ParsedJob[]) {
    if (!parsedJobs.length) return;
    setRows((prev) =>
      prev.map((row) => {
        const match = parsedJobs.find(
          (j) => normalizeJobParseUrl(j.url) === normalizeJobParseUrl(row.url),
        );
        if (!match) return row;
        const status = statusFromParsed(match);
        return {
          ...row,
          title: match.title,
          company: match.company,
          location: match.location,
          source: String(match.source ?? '').trim() || row.source,
          descriptionText: match.descriptionText,
          requirementsText: match.requirementsText,
          responsibilitiesText: match.responsibilitiesText,
          skillsText: match.skillsText,
          benefitsText: match.benefitsText,
          salaryText: match.salaryText,
          jobType: match.jobType,
          workModel: match.workModel,
          closed: !!match.closed,
          confidence: match.confidence,
          ...status,
        };
      }),
    );
  }

  async function hydrateParsedStatusForUrls(urls: string[]) {
    if (!accessToken || !urls.length) return;
    try {
      const uniqueUrls = buildUniqueUrlOrder(urls);
      const res = await fetch(`${apiUrl}/api/jobs/history/lookup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ urls: uniqueUrls }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: ParsedJob[] };
      applyParsedToRows(data.jobs ?? []);
    } catch {
      // ignore lookup failures; user can still parse normally
    }
  }

  /** Merge latest successful tailor snapshots from DB for URLs for the selected base resume only. */
  async function hydrateTailorResultsForUrls(urls: string[], baseResumeId: string | null) {
    if (!accessToken || !urls.length || !baseResumeId) return;
    try {
      const uniqueUrls = buildUniqueUrlOrder(urls);
      const res = await fetch(`${apiUrl}/api/tailor/history/latest-for-urls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ urls: uniqueUrls, baseResumeId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items?: Array<{
          jobUrl: string;
          baseResumeId?: string;
          tailoredResumeJson?: string | null;
          coverLetter?: string | null;
          atsScore?: number | null;
          exportFolderName?: string | null;
          hasCoverLetter?: boolean;
        }>;
      };
      const items = data.items ?? [];
      const urlSet = new Set(uniqueUrls.map((u) => u.trim()));
      setRows((prev) =>
        prev.map((row) => {
          if (!urlSet.has(row.url.trim())) return row;
          const norm = normalizeJobParseUrl(row.url);
          const hit = items.find((it) => normalizeJobParseUrl(it.jobUrl) === norm);
          if (!hit || !(hit.tailoredResumeJson ?? '').trim()) {
            return {
              ...row,
              tailoredResume: undefined,
              coverLetter: undefined,
              resumeStatus: 'not_started',
              coverLetterStatus: 'not_started',
              tailorError: undefined,
              exportFolderName: undefined,
              atsScore: undefined,
              originalAtsScore: undefined,
              tailoredBaseResumeId: undefined,
            };
          }
          return {
            ...row,
            tailoredResume: hit.tailoredResumeJson!,
            coverLetter: hit.coverLetter ?? undefined,
            resumeStatus: 'generated',
            coverLetterStatus:
              hit.coverLetter || hit.hasCoverLetter ? 'generated' : 'not_started',
            atsScore: typeof hit.atsScore === 'number' ? hit.atsScore : row.atsScore,
            exportFolderName: hit.exportFolderName ?? row.exportFolderName,
            tailorError: undefined,
            tailoredBaseResumeId: baseResumeId,
          };
        }),
      );
    } catch {
      // ignore
    }
  }

  /** Parsed JD cache + tailor snapshots in parallel (two round-trips at once). */
  async function hydrateJobLinksCacheForUrls(urls: string[]) {
    if (!accessToken || !urls.length) return;
    await Promise.all([
      hydrateParsedStatusForUrls(urls),
      hydrateTailorResultsForUrls(urls, selectedResumeId),
    ]);
  }

  /** Re-load tailor snapshots from history when the selected base resume changes (multi-resume accounts). */
  useEffect(() => {
    if (!selectedResumeId || !accessToken) return;
    const urls = buildUniqueUrlOrder(rowsRef.current.map((r) => r.url));
    if (!urls.length) return;
    void hydrateTailorResultsForUrls(urls, selectedResumeId);
  }, [selectedResumeId, accessToken]);

  async function loadHistoryPage(page: number) {
    if (!accessToken) return;
    try {
      setIsHistoryLoading(true);
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(historyPageSize),
        windowHours: String(historyWindowHours),
      });
      const res = await fetch(`${apiUrl}/api/jobs/history?${qs.toString()}`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!res.ok) return;
      const data = (await res.json()) as HistoryResponse;
      setHistoryRows(data.items ?? []);
      setHistoryTotalPages(data.totalPages ?? 1);
      setHistoryTotal(data.total ?? 0);
    } finally {
      setIsHistoryLoading(false);
    }
  }

  async function loadTailorHistoryPage(page: number) {
    if (!accessToken) return;
    try {
      setIsTailorHistoryLoading(true);
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '15',
        ...(tailorHistoryWindowHours > 0 ? { windowHours: String(tailorHistoryWindowHours) } : {}),
      });
      const res = await fetch(`${apiUrl}/api/tailor/history?${qs.toString()}`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!res.ok) return;
      const data = (await res.json()) as TailorHistoryResponse;
      setTailorHistoryRows(data.items ?? []);
      setTailorHistoryTotalPages(data.totalPages ?? 1);
      setTailorHistoryTotal(data.total ?? 0);
    } finally {
      setIsTailorHistoryLoading(false);
    }
  }

  async function parseJobs(urls: string[], options?: { forceReparse?: boolean }) {
    if (!urls.length || isParsing) return;
    const urlOrder = buildUniqueUrlOrder(urls);
    if (urlOrder.length > MAX_BATCH_SIZE) {
      setGlobalError(
        `Maximum ${MAX_BATCH_SIZE} job links per batch. Please reduce the number of selected links to ${MAX_BATCH_SIZE} or fewer.`,
      );
      return;
    }
    const batchUrlSet = new Set(urlOrder.map((u) => u.trim()));
    const rowIsInParseBatch = (rowUrl: string) => batchUrlSet.has(rowUrl.trim());

    const forceReparse = Boolean(options?.forceReparse);
    setIsParsing(true);
    setParseProgressTotal(urlOrder.length);
    setParseProgressCompleted(0);
    setGlobalError(null);

    setRows((prev) =>
      prev.map((r) =>
        rowIsInParseBatch(r.url)
          ? {
            ...r,
            jdStatus: 'parsing',
            jdError: undefined,
          }
          : r,
      ),
    );

    try {
      const checkRes = await fetch(`${apiUrl}/api/jobs/parse/check`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ count: urlOrder.length }),
      });
      if (!checkRes.ok) {
        const checkData = (await checkRes.json().catch(() => ({}))) as { error?: string; code?: string };
        setGlobalError(checkData?.error || 'Cannot parse: limit or balance check failed.');
        setRows((prev) =>
          prev.map((row) =>
            rowIsInParseBatch(row.url) ? { ...row, jdStatus: 'idle' as const, jdError: undefined } : row,
          ),
        );
        setParseProgressCompleted(urlOrder.length);
        return;
      }

      const res = await fetch(`${apiUrl}/api/jobs/parse/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ urls: urlOrder, forceReparse, aiProvider: effectiveAiProvider }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
        const isBalanceError =
          res.status === 402 ||
          data?.code === 'INSUFFICIENT_CREDITS' ||
          data?.code === 'BILLING_DEBIT_FAILED';
        setGlobalError(
          data?.error ||
          (isBalanceError ? 'Insufficient balance to parse. Top up your wallet and try again.' : 'Parse request failed.'),
        );
        setRows((prev) =>
          prev.map((row) =>
            rowIsInParseBatch(row.url) ? { ...row, jdStatus: 'idle', jdError: undefined } : row,
          ),
        );
        setParseProgressCompleted(urlOrder.length);
        return;
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) {
        setGlobalError('Stream not supported');
        return;
      }

      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';
        for (const chunk of lines) {
          const dataLine = chunk.split('\n').find((l) => l.startsWith('data: '));
          if (!dataLine) continue;
          try {
            const data = JSON.parse(dataLine.slice(6)) as {
              type: string;
              index?: number;
              total?: number;
              job?: ParsedJob;
              jobs?: ParsedJob[];
            };
            if (data.type === 'progress' && typeof data.index === 'number') {
              setParseProgressCompleted(data.index);
            }
            if (data.type === 'job' && data.job) {
              const match = data.job;
              const matchNorm = normalizeJobParseUrl(match.url);
              const hasContent = hasUsableJdContent(match);
              const isClosed = !!match.closed;
              const isFailed = isClosed || !hasContent;
              setRows((prev) =>
                prev.map((row) =>
                  normalizeJobParseUrl(row.url) === matchNorm
                    ? {
                      ...row,
                      title: match.title,
                      company: match.company,
                      location: match.location,
                      descriptionText: match.descriptionText,
                      requirementsText: match.requirementsText,
                      responsibilitiesText: match.responsibilitiesText,
                      skillsText: match.skillsText,
                      benefitsText: match.benefitsText,
                      salaryText: match.salaryText,
                      jobType: match.jobType,
                      workModel: match.workModel,
                      closed: isClosed,
                      confidence: match.confidence,
                      jdStatus: isClosed ? 'closed' : hasContent ? 'parsed' : 'error',
                      jdError: isClosed ? 'Job closed' : hasContent ? undefined : 'No JD found',
                      selected: isFailed ? false : row.selected,
                    }
                    : row,
                ),
              );
              if (hasContent && !isClosed) {
                setUsageSummary((prev) =>
                  prev
                    ? {
                      ...prev,
                      today: { ...prev.today, jdParseUsed: prev.today.jdParseUsed + 1 },
                      totals: { ...prev.totals, jdParseUsed: prev.totals.jdParseUsed + 1 },
                      remaining: {
                        ...prev.remaining,
                        jdParse: prev.remaining.jdParse != null ? Math.max(0, prev.remaining.jdParse - 1) : null,
                      },
                    }
                    : null,
                );
              }
            }
            if (data.type === 'done' && Array.isArray(data.jobs)) {
              setParseProgressCompleted(urlOrder.length);
              setIsParsing(false);
              setParseProgressTotal(0);
              setParseProgressCompleted(0);
            }
          } catch {
            // skip malformed event
          }
        }
      }
    } catch (err: any) {
      const message = err?.message || 'Failed to parse job links';
      setGlobalError(message);
      setRows((prev) =>
        prev.map((row) =>
          rowIsInParseBatch(row.url)
            ? {
              ...row,
              jdStatus: 'error',
              jdError: message,
              selected: false,
            }
            : row,
        ),
      );
    } finally {
      setIsParsing(false);
      setParseProgressCompleted(0);
      setParseProgressTotal(0);
      void loadUsageSummary();
    }
  }

  /** Best stored JD per URL (all users' parse cache + tailor history). No AI; no credit charge. */
  async function fillJdsFromBestHistory(urls: string[]) {
    if (!urls.length || !accessToken || isParsing) return;
    const urlOrder = buildUniqueUrlOrder(urls);
    if (urlOrder.length > MAX_BATCH_SIZE) {
      setGlobalError(
        `Maximum ${MAX_BATCH_SIZE} job links per batch. Please reduce the number of selected links to ${MAX_BATCH_SIZE} or fewer.`,
      );
      return;
    }
    const batchUrlSet = new Set(urlOrder.map((u) => u.trim()));
    const rowIsInParseBatch = (rowUrl: string) => batchUrlSet.has(rowUrl.trim());

    setIsParsing(true);
    setParseProgressTotal(urlOrder.length);
    setParseProgressCompleted(0);
    setGlobalError(null);

    setRows((prev) =>
      prev.map((r) =>
        rowIsInParseBatch(r.url)
          ? {
              ...r,
              jdStatus: 'parsing',
              jdError: undefined,
            }
          : r,
      ),
    );

    try {
      const res = await fetch(`${apiUrl}/api/jobs/parse/from-history`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ urls: urlOrder }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setGlobalError(data?.error || 'Could not load JDs from history.');
        setRows((prev) =>
          prev.map((row) =>
            rowIsInParseBatch(row.url) ? { ...row, jdStatus: 'idle' as const, jdError: undefined } : row,
          ),
        );
        return;
      }
      const data = (await res.json()) as { jobs?: ParsedJob[]; missingUrls?: string[] };
      const jobs = data.jobs ?? [];

      setRows((prev) =>
        prev.map((row) => {
          if (!rowIsInParseBatch(row.url)) return row;
          const n = normalizeJobParseUrl(row.url);
          const job = jobs.find((j) => normalizeJobParseUrl(j.url) === n);
          if (job) {
            const st = statusFromParsed(job);
            return {
              ...row,
              title: job.title,
              company: job.company,
              location: job.location,
              source: String((job as { source?: string }).source ?? '').trim() || row.source,
              descriptionText: job.descriptionText,
              requirementsText: job.requirementsText,
              responsibilitiesText: job.responsibilitiesText,
              skillsText: job.skillsText,
              benefitsText: job.benefitsText,
              salaryText: job.salaryText,
              jobType: job.jobType,
              workModel: job.workModel,
              closed: !!job.closed,
              confidence: job.confidence,
              ...st,
            };
          }
          if (hasUsableJdContent(row)) {
            return {
              ...row,
              jdStatus: row.closed ? ('closed' as const) : ('parsed' as const),
              jdError: row.closed ? row.jdError : undefined,
            };
          }
          return {
            ...row,
            jdStatus: 'error' as const,
            jdError:
              'No qualifying saved JD in shared history for this link yet. Use "Parse selected JDs" to fetch with AI.',
            selected: false,
          };
        }),
      );

      const missed = data.missingUrls?.length ?? 0;
      if (jobs.length > 0) {
        flashJobLinksToolbarHint(
          missed > 0
            ? `Updated ${jobs.length} row(s) from best history; ${missed} still need an AI parse.`
            : `Updated ${jobs.length} row(s) from best shared history.`,
        );
      } else {
        flashJobLinksToolbarHint(
          'No matching JDs in history for the selected links. Use Parse selected JDs to fetch with AI.',
        );
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to load from history';
      setGlobalError(message);
      setRows((prev) =>
        prev.map((row) =>
          rowIsInParseBatch(row.url) ? { ...row, jdStatus: 'idle' as const, jdError: undefined } : row,
        ),
      );
    } finally {
      setIsParsing(false);
      setParseProgressCompleted(0);
      setParseProgressTotal(0);
    }
  }

  async function handlePasteApply() {
    const urls = extractUrls(pasteValue);
    if (!urls.length) return;
    if (urls.length > MAX_BATCH_SIZE) {
      setGlobalError(
        `Maximum ${MAX_BATCH_SIZE} job links per batch. Only the first ${MAX_BATCH_SIZE} links were added. Please reduce or split your list to parse in batches of ${MAX_BATCH_SIZE}.`,
      );
    }
    const toAdd = urls.slice(0, MAX_BATCH_SIZE);
    setRows((prev) => [...prev, ...buildNewJobLinkRows(toAdd)]);
    void hydrateJobLinksCacheForUrls(toAdd);
    setPasteOpen(false);
    setPasteValue('');
  }

  function handleUploadClick() {
    fileInputRef.current?.click();
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const urls = extractUrls(text);
    if (!urls.length) return;
    if (urls.length > MAX_BATCH_SIZE) {
      setGlobalError(
        `Maximum ${MAX_BATCH_SIZE} job links per batch. Only the first ${MAX_BATCH_SIZE} links were added. Please reduce or split your list to parse in batches of ${MAX_BATCH_SIZE}.`,
      );
    }
    const toAdd = urls.slice(0, MAX_BATCH_SIZE);
    setRows((prev) => [...prev, ...buildNewJobLinkRows(toAdd)]);
    void hydrateJobLinksCacheForUrls(toAdd);
    e.target.value = '';
  }

  function flashJobLinksToolbarHint(message: string) {
    if (jobLinksToolbarHintTimeoutRef.current) clearTimeout(jobLinksToolbarHintTimeoutRef.current);
    setJobLinksToolbarHint(message);
    jobLinksToolbarHintTimeoutRef.current = setTimeout(() => {
      setJobLinksToolbarHint(null);
      jobLinksToolbarHintTimeoutRef.current = null;
    }, 3500);
  }

  function filterDuplicateJobLinkRows() {
    if (isTailoringInProgress || isParsing) return;
    setGlobalError(null);
    const prev = rowsRef.current;
    const seen = new Set<string>();
    const out: JobRow[] = [];
    for (const r of prev) {
      const k = jobLinkDuplicateGroupKey(r);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
    if (out.length === prev.length) {
      flashJobLinksToolbarHint(
        'No rows removed. Duplicates use the same company and job title (trimmed, case-insensitive); parse JDs first, or rows stay unique by URL.',
      );
      return;
    }
    const keptIds = new Set(out.map((r) => r.id));
    removeJobsFromPendingTailorBatch(prev.filter((r) => !keptIds.has(r.id)).map((r) => r.id));
    if (previewRow && !keptIds.has(previewRow.id)) setPreviewRow(null);
    if (editingUrlRowId && !keptIds.has(editingUrlRowId)) {
      setEditingUrlRowId(null);
      setEditingUrlValue('');
    }
    setRows(out);
    flashJobLinksToolbarHint(
      `Removed ${prev.length - out.length} duplicate row(s). Kept the first row for each company + title pair.`,
    );
  }

  function filterDuplicateJobLinkRowsByJobId() {
    if (isTailoringInProgress || isParsing) return;
    setGlobalError(null);
    const prev = rowsRef.current;
    const seen = new Set<string>();
    const out: JobRow[] = [];
    let idHits = 0;
    for (const r of prev) {
      const extracted = extractJobIdFromUrl(r.url);
      if (extracted) idHits += 1;
      const k = jobLinkDuplicateIdKey(r);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
    if (idHits === 0) {
      flashJobLinksToolbarHint(
        'No job IDs could be detected in these URLs. Try filtering duplicates by company + title after parsing, or check if your job board uses a different id format.',
      );
      return;
    }
    if (out.length === prev.length) {
      flashJobLinksToolbarHint(
        `No rows removed. Detected job IDs in ${idHits} row(s), but none were duplicates.`,
      );
      return;
    }
    const keptIds = new Set(out.map((r) => r.id));
    removeJobsFromPendingTailorBatch(prev.filter((r) => !keptIds.has(r.id)).map((r) => r.id));
    if (previewRow && !keptIds.has(previewRow.id)) setPreviewRow(null);
    if (editingUrlRowId && !keptIds.has(editingUrlRowId)) {
      setEditingUrlRowId(null);
      setEditingUrlValue('');
    }
    setRows(out);
    flashJobLinksToolbarHint(
      `Removed ${prev.length - out.length} duplicate row(s) by job id. Kept the first row for each detected id.`,
    );
  }

  async function copyAllJobLinkUrlsFromTable() {
    const list = rowsRef.current.map((r) => r.url.trim()).filter(Boolean);
    if (!list.length) {
      flashJobLinksToolbarHint('No URLs in the table.');
      return;
    }
    try {
      await navigator.clipboard.writeText(list.join('\n'));
      setGlobalError(null);
      flashJobLinksToolbarHint(`Copied ${list.length} URL(s) to clipboard (one per line).`);
    } catch {
      setGlobalError('Could not copy URLs to clipboard.');
    }
  }

  async function copyUnselectedJobLinkUrlsFromTable() {
    const list = rowsRef.current
      .filter((r) => !r.selected)
      .map((r) => r.url.trim())
      .filter(Boolean);
    if (!list.length) {
      flashJobLinksToolbarHint('No unselected URLs in the table.');
      return;
    }
    try {
      await navigator.clipboard.writeText(list.join('\n'));
      setGlobalError(null);
      flashJobLinksToolbarHint(`Copied ${list.length} unselected URL(s) to clipboard (one per line).`);
    } catch {
      setGlobalError('Could not copy URLs to clipboard.');
    }
  }

  function handleClear() {
    removeJobsFromPendingTailorBatch(rows.map((r) => r.id));
    setRows([]);
    setGlobalError(null);
  }

  function handleDeleteLinkRow(rowId: string) {
    removeJobsFromPendingTailorBatch([rowId]);
    setRows((prev) => prev.filter((r) => r.id !== rowId));
    if (previewRow?.id === rowId) setPreviewRow(null);
    if (editingUrlRowId === rowId) {
      setEditingUrlRowId(null);
      setEditingUrlValue('');
    }
  }

  function handleReparseSingle(url: string) {
    void parseJobs([url], { forceReparse: true });
  }

  function handleFillHistorySingle(url: string) {
    void fillJdsFromBestHistory([url]);
  }

  function handleRegenerateSingle(row: JobRow) {
    if (!selectedResumeId || !hasUsableJdContent(row)) return;
    if (
      row.tailoredBaseResumeId === selectedResumeId &&
      (row.tailoredResume || row.resumeStatus === 'generated')
    ) {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(
          'This job already has tailored results. Regenerate and replace them?',
        )
      ) {
        return;
      }
    }
    const jdText = toEffectiveJdText(row);
    void (async () => {
      const ac = new AbortController();
      tailorAbortRef.current = ac;
      try {
        setGlobalError(null);
        const tableLen = rows.length;
        const pos = rows.findIndex((x) => x.id === row.id);
        const tablePosition = pos >= 0 ? jobLinksTableStartNumber + pos : jobLinksTableStartNumber;
        const maxIndexForPadding =
          tableLen > 0 ? jobLinksTableStartNumber + tableLen - 1 : jobLinksTableStartNumber;
        const exportFolderName = folderNameForRow(row, tablePosition, maxIndexForPadding);

        setRows((prev) =>
          prev.map((r) =>
            r.id === row.id
              ? {
                ...r,
                resumeStatus: 'in_progress',
                coverLetterStatus: 'not_started',
                tailorError: undefined,
                exportFolderName: undefined,
              }
              : r,
          ),
        );

        markTailorSessionActive();

        const res = await fetch(`${apiUrl}/api/tailor/single`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          signal: ac.signal,
          body: JSON.stringify({
            resumeId: selectedResumeId,
            customPrompt: tailorCustomPrompt.trim() || undefined,
            aiProvider: effectiveAiProvider,
            experienceUpdateCount: effectiveExperienceUpdateCount,
            job: {
              jobId: row.id,
              url: row.url,
              jdText,
              exportFolderName,
            },
          }),
        });
        const data = (await res.json()) as {
          jobId?: string;
          tailoredResume?: string;
          coverLetter?: string;
          atsScore?: number | null;
          originalAtsScore?: number | null;
          exportFolderName?: string | null;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to re-generate tailored resume');
        }

        setRows((prev) =>
          prev.map((r) =>
            r.id === row.id
                        ? {
                            ...r,
                            tailoredResume: data.tailoredResume,
                            coverLetter: data.coverLetter,
                            resumeStatus: data.tailoredResume ? 'generated' : r.resumeStatus,
                            coverLetterStatus: data.coverLetter ? 'generated' : r.coverLetterStatus,
                            tailorError: undefined,
                            originalAtsScore:
                              typeof data.originalAtsScore === 'number'
                                ? data.originalAtsScore
                                : r.originalAtsScore,
                            atsScore:
                              typeof data.atsScore === 'number' ? data.atsScore : r.atsScore,
                            exportFolderName:
                              (typeof data.exportFolderName === 'string' && data.exportFolderName.trim()
                                ? data.exportFolderName
                                : exportFolderName) || undefined,
                            tailoredBaseResumeId: selectedResumeId ?? undefined,
                          }
              : r,
          ),
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          setRows((prev) =>
            prev.map((r) =>
              r.id === row.id
                ? {
                    ...r,
                    resumeStatus: 'not_started',
                    tailorError: 'Tailoring stopped.',
                  }
                : r,
            ),
          );
          setGlobalError(null);
          return;
        }
        const msg =
          err instanceof Error ? err.message : 'Failed to re-generate tailored resume';
        setGlobalError(msg);
        setRows((prev) =>
          prev.map((r) =>
            r.id === row.id
              ? {
                ...r,
                resumeStatus: 'not_started',
                tailorError: msg || 'Tailoring failed',
              }
              : r,
          ),
        );
      } finally {
        clearTailorSessionMarker();
        if (tailorAbortRef.current === ac) tailorAbortRef.current = null;
      }
    })();
  }

  function toggleSelectAll(checked: boolean) {
    setRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
  }

  function toggleRowSelection(id: string, checked: boolean) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, selected: checked } : r)));
  }

  /** Replace selection with only rows matching the predicate (one-click filters). */
  function selectJobRowsOnly(predicate: (r: JobRow) => boolean) {
    setRows((prev) => prev.map((r) => ({ ...r, selected: predicate(r) })));
  }

  function selectOnlyJobLinkDownloadIssueRows() {
    if (downloadIssuesDetail?.source !== 'job-links') return;
    const ids = new Set(downloadIssuesDetail.rows.map((r) => r.rowId));
    selectJobRowsOnly((r) => ids.has(r.id));
    setDownloadIssuesModalOpen(false);
    setActiveTab('links');
  }

  function selectOnlyHistoryDownloadIssueRows() {
    if (downloadIssuesDetail?.source !== 'history') return;
    setSelectedHistoryIds(new Set(downloadIssuesDetail.rows.map((r) => r.historyId)));
    setDownloadIssuesModalOpen(false);
    setActiveTab('history');
    setHistorySubTab('generation');
  }

  const jobLinksParsingCount = useMemo(
    () => rows.filter((r) => r.jdStatus === 'parsing').length,
    [rows],
  );
  const jobLinksGeneratingCount = useMemo(
    () => rows.filter((r) => r.resumeStatus === 'in_progress').length,
    [rows],
  );
  const jobLinksBusyCount = useMemo(
    () =>
      rows.filter((r) => r.jdStatus === 'parsing' || r.resumeStatus === 'in_progress').length,
    [rows],
  );
  const jobLinksFailedCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.jdStatus === 'error' ||
          (!!r.tailorError?.trim() && r.resumeStatus !== 'in_progress'),
      ).length,
    [rows],
  );

  const allSelected = useMemo(
    () => rows.length > 0 && rows.every((r) => r.selected),
    [rows],
  );

  const runTailorBatch = useCallback(
    async (args: {
      resumeId: string;
      customPrompt?: string;
      aiProvider?: AiProvider;
      experienceUpdateCount?: ExperienceUpdateCount;
      jobs: TailorJobPayload[];
      fromRetry?: boolean;
      skipCheck?: boolean;
      /** When resuming a saved batch, offsets so progress shows e.g. 38/50 instead of 0/12. */
      resumeProgress?: { sessionTotalJobs: number; jobsAlreadyDone: number };
    }) => {
      const {
        resumeId,
        customPrompt,
        aiProvider: batchAiProvider = 'OPENAI',
        experienceUpdateCount: batchExperienceUpdateCount = 1,
        jobs,
        fromRetry = false,
        skipCheck = false,
        resumeProgress,
      } = args;
      if (!jobs.length) return;
      const targetJobIds = new Set(jobs.map((j) => j.jobId));
      /** Declared outside `try` so `catch` can compute remaining jobs after stream errors. */
      let processedJobIds = new Set<string>();
      let batchAbortController: AbortController | undefined;
      const markRowsAsFailed = (message: string) => {
        setRows((prev) =>
          prev.map((r) =>
            targetJobIds.has(r.id)
              ? {
                  ...r,
                  resumeStatus: 'not_started',
                  coverLetterStatus: r.coverLetter ? 'generated' : 'not_started',
                  tailorError: message,
                }
              : r,
          ),
        );
      };
      const persistPendingForJobs = (
        pendingJobs: TailorJobPayload[],
        reason?: string,
        opts?: { processedInThisRun: number },
      ) => {
        if (!pendingJobs.length) {
          clearPendingTailorBatch();
          return;
        }
        const prev = loadPendingTailorBatch();
        const sessionTotalJobs = prev?.sessionTotalJobs ?? jobs.length;
        const jobsAlreadyDone = (prev?.jobsAlreadyDone ?? 0) + (opts?.processedInThisRun ?? 0);
        savePendingTailorBatch({
          resumeId,
          customPrompt,
          aiProvider: batchAiProvider,
          experienceUpdateCount: batchExperienceUpdateCount,
          jobs: pendingJobs,
          createdAt: Date.now(),
          sessionTotalJobs,
          jobsAlreadyDone,
        });
        setRows((prevRows) =>
          prevRows.map((r) => {
            if (!pendingJobs.some((j) => j.jobId === r.id)) return r;
            if (
              (r.tailoredResume ?? '').trim() &&
              r.resumeStatus === 'generated' &&
              r.tailoredBaseResumeId === resumeId
            )
              return r;
            return {
              ...r,
              resumeStatus: 'not_started',
              coverLetterStatus: r.coverLetter ? 'generated' : 'not_started',
              tailorError:
                reason || 'Network issue detected. Saved progress and queued auto-retry when online.',
            };
          }),
        );
      };

      try {
        setGlobalError(null);
        processedJobIds = new Set<string>();

        if (!skipCheck) {
          const checkRes = await fetch(`${apiUrl}/api/tailor/check`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
            body: JSON.stringify({ count: jobs.length }),
          });
          if (!checkRes.ok) {
            const checkData = (await checkRes.json().catch(() => ({}))) as { error?: string };
            const msg = checkData?.error || 'Cannot generate: limit or balance check failed.';
            markRowsAsFailed(msg);
            setGlobalError(msg);
            return;
          }
        }

        const sessionTotal = resumeProgress?.sessionTotalJobs ?? jobs.length;
        const doneBase = resumeProgress?.jobsAlreadyDone ?? 0;
        setTailorProgressTotal(sessionTotal);
        setTailorProgressCompleted(doneBase);
        setRows((prev) =>
          prev.map((r) =>
            targetJobIds.has(r.id)
              ? {
                  ...r,
                  resumeStatus: 'in_progress',
                  coverLetterStatus: 'not_started',
                  tailorError: undefined,
                  exportFolderName: undefined,
                }
              : r,
          ),
        );

        markTailorSessionActive();
        batchAbortController = new AbortController();
        tailorAbortRef.current = batchAbortController;
        const ac = batchAbortController;

        const applyUserAbortCleanup = () => {
          clearPendingTailorBatch();
          setRows((prev) =>
            prev.map((r) =>
              targetJobIds.has(r.id) && r.resumeStatus === 'in_progress'
                ? {
                    ...r,
                    resumeStatus: 'not_started',
                    tailorError: 'Tailoring stopped.',
                  }
                : r,
            ),
          );
          setGlobalError(null);
        };

        const streamRes = await fetch(`${apiUrl}/api/tailor/stream`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          signal: ac.signal,
          body: JSON.stringify({
            resumeId,
            customPrompt: String(customPrompt ?? '').trim() || undefined,
            aiProvider: batchAiProvider,
            experienceUpdateCount: batchExperienceUpdateCount,
            jobs,
          }),
        });

        if (!streamRes.ok) {
          const errData = (await streamRes.json().catch(() => ({}))) as { error?: string };
          const message = errData?.error || 'Tailor stream failed';
          if (isLikelyNetworkTailorError(message, streamRes.status)) {
            persistPendingForJobs(jobs, 'Temporary network issue. Progress saved and queued for auto-retry.', {
              processedInThisRun: 0,
            });
            setGlobalError('Temporary network issue. Tailoring was saved and will auto-retry when online.');
          } else {
            markRowsAsFailed(message);
            setGlobalError(message);
          }
          return;
        }

        const reader = streamRes.body?.getReader();
        const decoder = new TextDecoder();
        if (!reader) {
          const message = 'Stream not supported';
          if (isLikelyNetworkTailorError(message)) {
            persistPendingForJobs(jobs, undefined, { processedInThisRun: 0 });
            setGlobalError('Network interruption. Tailoring was saved and queued for auto-retry.');
          } else {
            markRowsAsFailed(message);
            setGlobalError(message);
          }
          return;
        }
        let buffer = '';
        const errors: string[] = [];
        let streamEndedFromAbort = false;
        while (true) {
          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await reader.read();
          } catch (readErr: unknown) {
            const name = readErr instanceof Error ? readErr.name : '';
            if (name === 'AbortError' || ac.signal.aborted) {
              streamEndedFromAbort = true;
              break;
            }
            throw readErr;
          }
          const { done, value } = readResult;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n\n');
          buffer = lines.pop() ?? '';
          for (const chunk of lines) {
            const dataLine = chunk.split('\n').find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            try {
              const data = JSON.parse(dataLine.slice(6)) as {
                type: string;
                index?: number;
                jobId?: string;
                url?: string;
                tailoredResume?: string;
                coverLetter?: string;
                atsScore?: number | null;
                originalAtsScore?: number | null;
                exportFolderName?: string;
                error?: string;
              };
              if (data.type === 'progress' && typeof data.index === 'number') {
                setTailorProgressCompleted(doneBase + data.index);
              }
              if (data.type === 'job' && data.jobId) {
                processedJobIds.add(data.jobId);
                const jobId = data.jobId;
                const message = data.error;
                const hasAnyOutput = Boolean(data.tailoredResume || data.coverLetter);
                if (message) {
                  setRows((prev) =>
                    prev.map((r) =>
                      r.id === jobId
                        ? {
                            ...r,
                            resumeStatus: 'not_started',
                            coverLetterStatus: 'not_started',
                            tailorError: message,
                            ...(data.exportFolderName
                              ? { exportFolderName: data.exportFolderName }
                              : {}),
                          }
                        : r,
                    ),
                  );
                  errors.push(`${data.url || jobId}: ${message}`);
                } else {
                  setRows((prev) =>
                    prev.map((r) =>
                      r.id === jobId
                        ? {
                            ...r,
                            tailoredResume: data.tailoredResume,
                            coverLetter: data.coverLetter,
                            resumeStatus: data.tailoredResume ? 'generated' : 'not_started',
                            coverLetterStatus: data.coverLetter ? 'generated' : 'not_started',
                            tailorError: hasAnyOutput ? undefined : 'No result returned for this job',
                            originalAtsScore:
                              typeof data.originalAtsScore === 'number'
                                ? data.originalAtsScore
                                : r.originalAtsScore,
                            atsScore: typeof data.atsScore === 'number' ? data.atsScore : r.atsScore,
                            ...(data.exportFolderName
                              ? { exportFolderName: data.exportFolderName }
                              : {}),
                            tailoredBaseResumeId: resumeId,
                          }
                        : r,
                    ),
                  );
                  if (hasAnyOutput) {
                    setUsageSummary((prev) =>
                      prev
                        ? {
                            ...prev,
                            today: { ...prev.today, tailorUsed: prev.today.tailorUsed + 1 },
                            totals: { ...prev.totals, tailorUsed: prev.totals.tailorUsed + 1 },
                            remaining: {
                              ...prev.remaining,
                              tailor: prev.remaining.tailor != null ? Math.max(0, prev.remaining.tailor - 1) : null,
                            },
                          }
                        : null,
                    );
                  }
                }
              }
            } catch {
              // ignore parse errors
            }
          }
        }

        if (streamEndedFromAbort) {
          applyUserAbortCleanup();
          return;
        }

        const pending = jobs.filter((j) => !processedJobIds.has(j.jobId));
        if (pending.length) {
          persistPendingForJobs(pending, undefined, { processedInThisRun: processedJobIds.size });
          setGlobalError(
            'Network interruption detected. Remaining tailoring jobs were saved and will auto-retry when online.',
          );
          return;
        }
        clearPendingTailorBatch();
        if (errors.length) {
          setGlobalError(errors.slice(0, 3).join(' | '));
        } else if (fromRetry) {
          setGlobalError(null);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          clearPendingTailorBatch();
          setRows((prev) =>
            prev.map((r) =>
              targetJobIds.has(r.id) && r.resumeStatus === 'in_progress'
                ? {
                    ...r,
                    resumeStatus: 'not_started',
                    tailorError: 'Tailoring stopped.',
                  }
                : r,
            ),
          );
          setGlobalError(null);
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Failed to generate tailored resumes';
        if (isLikelyNetworkTailorError(message)) {
          const pending = jobs.filter((j) => !processedJobIds.has(j.jobId));
          if (pending.length) {
            persistPendingForJobs(pending, 'Network issue. Tailoring progress was saved and will auto-retry when online.', {
              processedInThisRun: processedJobIds.size,
            });
            setGlobalError('Network issue. Tailoring progress was saved and will auto-retry when online.');
          } else {
            clearPendingTailorBatch();
            setGlobalError(null);
          }
        } else {
          markRowsAsFailed(message);
          setGlobalError(message);
        }
      } finally {
        clearTailorSessionMarker();
        if (batchAbortController && tailorAbortRef.current === batchAbortController) {
          tailorAbortRef.current = null;
        }
        setTailorProgressCompleted(0);
        setTailorProgressTotal(0);
        void loadUsageSummary();
      }
    },
    [
      accessToken,
      apiUrl,
      clearPendingTailorBatch,
      clearTailorSessionMarker,
      isLikelyNetworkTailorError,
      loadPendingTailorBatch,
      loadUsageSummary,
      markTailorSessionActive,
      savePendingTailorBatch,
    ],
  );

  useEffect(() => {
    const maybeRetry = () => {
      if (tailorProgressTotal > 0 || isRetryingTailorBatch) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const pending = loadPendingTailorBatch();
      if (!pending) return;
      setIsRetryingTailorBatch(true);
      setGlobalError('Connection restored. Resuming saved tailoring jobs...');
      void runTailorBatch({
        resumeId: pending.resumeId,
        customPrompt: pending.customPrompt,
        aiProvider: canUsePremiumGenerateFeatures
          ? normalizeAiProvider(pending.aiProvider)
          : 'OPENAI',
        experienceUpdateCount: canUsePremiumGenerateFeatures
          ? normalizeExperienceUpdateCount(pending.experienceUpdateCount)
          : 1,
        jobs: pending.jobs,
        fromRetry: true,
        skipCheck: false,
        resumeProgress: {
          sessionTotalJobs: pending.sessionTotalJobs ?? pending.jobs.length,
          jobsAlreadyDone: pending.jobsAlreadyDone ?? 0,
        },
      }).finally(() => {
        setIsRetryingTailorBatch(false);
      });
    };
    maybeRetry();
    window.addEventListener('online', maybeRetry);
    return () => window.removeEventListener('online', maybeRetry);
  }, [
    canUsePremiumGenerateFeatures,
    isRetryingTailorBatch,
    loadPendingTailorBatch,
    runTailorBatch,
    tailorProgressTotal,
  ]);

  function buildTailorJobsForSelection(): TailorJobPayload[] | null {
    if (!selectedResumeId) return null;
    const tableLen = rows.length;
    const jobs = rows
      .filter((r) => r.selected)
      .map((r) => {
        const pos = rows.findIndex((x) => x.id === r.id);
        const tablePosition = pos >= 0 ? jobLinksTableStartNumber + pos : jobLinksTableStartNumber;
        const maxIndexForPadding =
          tableLen > 0 ? jobLinksTableStartNumber + tableLen - 1 : jobLinksTableStartNumber;
        return {
          jobId: r.id,
          url: r.url,
          jdText: toEffectiveJdText(r),
          exportFolderName: folderNameForRow(r, tablePosition, maxIndexForPadding),
        };
      })
      .filter((j) => !!j.jdText);
    if (!jobs.length) return null;
    if (jobs.length > MAX_BATCH_SIZE) {
      setGlobalError(
        `Maximum ${MAX_BATCH_SIZE} jobs per batch. Please reduce the number of selected jobs to ${MAX_BATCH_SIZE} or fewer.`,
      );
      return null;
    }
    return jobs;
  }

  function handleGenerateSelected() {
    if (!selectedResumeId || !hasSelection) return;
    if (unparsedSelectedCount > 0) {
      setGlobalError(
        `Please parse all selected links first. ${unparsedSelectedCount} selected item(s) are missing parsed JD content.`,
      );
      return;
    }
    if (!isAdmin && usageSummary) {
      const affordableTailor = usageSummary.billing.affordableTailorCount;
      if (affordableTailor !== null && affordableTailor === 0) {
        setShowTailorLimitAlert(true);
        return;
      }
    }
    const jobs = buildTailorJobsForSelection();
    if (!jobs) return;
    const selectedWithTailor = selectedRows.filter(
      (r) =>
        r.tailoredBaseResumeId === selectedResumeId &&
        (r.tailoredResume || r.resumeStatus === 'generated'),
    );
    if (selectedWithTailor.length > 0) {
      setTailorRegenerateConfirmCount(selectedWithTailor.length);
      return;
    }
    void runTailorBatch({
      resumeId: selectedResumeId,
      customPrompt: tailorCustomPrompt.trim() || undefined,
      aiProvider: effectiveAiProvider,
      experienceUpdateCount: effectiveExperienceUpdateCount,
      jobs,
    });
  }

  async function stopTailoring() {
    tailorAbortRef.current?.abort();
    try {
      if (accessToken) {
        await fetch(`${apiUrl}/api/tailor/cancel`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
        });
      }
    } catch {
      // ignore network errors; still clear client state
    }
    clearPendingTailorBatch();
    clearTailorSessionMarker();
    setIsRetryingTailorBatch(false);
    setTailorProgressCompleted(0);
    setTailorProgressTotal(0);
    setRows((prev) =>
      prev.map((r) =>
        r.resumeStatus === 'in_progress'
          ? {
              ...r,
              resumeStatus: 'not_started',
              tailorError: 'Tailoring stopped.',
            }
          : r,
      ),
    );
    setGlobalError(null);
  }

  function handleParseSelected() {
    if (!selectedUrls.length) return;
    const alreadyParsedCount = rows.filter(
      (r) =>
        r.selected &&
        (r.jdStatus === 'parsed' || r.jdStatus === 'closed' || r.jdStatus === 'error'),
    ).length;
    if (alreadyParsedCount > 0) {
      setReparseConfirmCount(alreadyParsedCount);
      return;
    }
    void parseJobs(selectedUrls);
  }

  function handleFillHistorySelected() {
    if (!selectedUrls.length) return;
    void fillJdsFromBestHistory(selectedUrls);
  }

  const visibleRows = useMemo(() => {
    if (!jobLinksSort) return rows;
    const dir = jobLinksSort.dir === 'asc' ? 1 : -1;
    const parseOrder: Record<JobRowStatus, number> = {
      parsed: 1,
      parsing: 2,
      idle: 3,
      error: 4,
      closed: 5,
    };
    const resumeOrder: Record<NonNullable<JobRow['resumeStatus']>, number> = {
      in_progress: 1,
      generated: 2,
      not_started: 3,
    };
    const coverOrder: Record<NonNullable<JobRow['coverLetterStatus']>, number> = {
      generated: 1,
      not_started: 2,
    };
    const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const decorated = rows.map((r, idx) => ({ r, idx }));
    decorated.sort((a, b) => {
      const ra = a.r;
      const rb = b.r;
      let c = 0;
      switch (jobLinksSort.key) {
        case 'jobLink': {
          c = cmpStr(String(ra.url ?? '').trim().toLowerCase(), String(rb.url ?? '').trim().toLowerCase());
          break;
        }
        case 'roleSource': {
          c = cmpStr(
            normalizeJobLinkTitleCompanyPart(ra.title ?? ''),
            normalizeJobLinkTitleCompanyPart(rb.title ?? ''),
          );
          if (c === 0) {
            c = cmpStr(
              normalizeJobLinkTitleCompanyPart(ra.source ?? ''),
              normalizeJobLinkTitleCompanyPart(rb.source ?? ''),
            );
          }
          break;
        }
        case 'company': {
          c = cmpStr(
            normalizeJobLinkTitleCompanyPart(ra.company ?? ''),
            normalizeJobLinkTitleCompanyPart(rb.company ?? ''),
          );
          break;
        }
        case 'jdParseStatus': {
          c = (parseOrder[ra.jdStatus] ?? 99) - (parseOrder[rb.jdStatus] ?? 99);
          break;
        }
        case 'jdQuality': {
          c = (computeJdQualityPercent(ra) ?? 0) - (computeJdQualityPercent(rb) ?? 0);
          break;
        }
        case 'resumeStatus': {
          c =
            (resumeOrder[ra.resumeStatus ?? 'not_started'] ?? 99) -
            (resumeOrder[rb.resumeStatus ?? 'not_started'] ?? 99);
          break;
        }
        case 'ats': {
          const ta = typeof ra.atsScore === 'number' ? ra.atsScore : -1;
          const tb = typeof rb.atsScore === 'number' ? rb.atsScore : -1;
          c = ta - tb;
          if (c === 0) {
            const oa = typeof ra.originalAtsScore === 'number' ? ra.originalAtsScore : -1;
            const ob = typeof rb.originalAtsScore === 'number' ? rb.originalAtsScore : -1;
            c = oa - ob;
          }
          break;
        }
        case 'coverLetter': {
          c =
            (coverOrder[ra.coverLetterStatus ?? 'not_started'] ?? 99) -
            (coverOrder[rb.coverLetterStatus ?? 'not_started'] ?? 99);
          break;
        }
      }
      if (c !== 0) return c * dir;
      return a.idx - b.idx; // stable
    });
    return decorated.map((d) => d.r);
  }, [rows, jobLinksSort]);

  const sortArrowFor = useCallback(
    (key: JobLinksSortKey): string =>
      jobLinksSort?.key === key ? (jobLinksSort.dir === 'asc' ? '↑' : '↓') : '',
    [jobLinksSort],
  );

  const toggleJobLinksSort = useCallback((key: JobLinksSortKey) => {
    setJobLinksSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  }, []);

  function displayUrl(url: string): string {
    try {
      const u = new URL(url);
      const base = u.hostname.replace(/^www\./, '');
      const path = u.pathname === '/' ? '' : u.pathname;
      const full = `${base}${path}`;
      return full.length > 50 ? `${full.slice(0, 47)}…` : full;
    } catch {
      return url.length > 50 ? `${url.slice(0, 47)}…` : url;
    }
  }

  function sourceFromUrl(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '—';
    }
  }

  function formatHistoryTime(value?: string): string {
    if (!value) return '—';
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return '—';
    return dt.toLocaleString();
  }

  function downloadText(filename: string, content: string | undefined) {
    if (!content) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function fetchCoverLetterDocxBuf(
    coverLetter: string | undefined,
    options?: { tailorHistoryId?: string },
  ): Promise<ArrayBuffer | null> {
    if (!accessToken) return null;
    const tid = options?.tailorHistoryId?.trim();
    if (!tid && !coverLetter?.trim()) return null;
    const res = await fetch(`${apiUrl}/api/tailor/cover-letter/docx`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(
        tid ? { tailorHistoryId: tid } : { coverLetter: coverLetter! },
      ),
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await blob.arrayBuffer();
  }

  async function downloadCoverLetterDocx(row: JobRow) {
    if (!row.coverLetter) return;
    try {
      const base = exportFolderNameForWorkspaceRow(row, rows, jobLinksTableStartNumber);
      const buf = await fetchCoverLetterDocxBuf(row.coverLetter);
      if (!buf) {
        downloadText(`${base}-cover-letter.txt`, row.coverLetter);
        return;
      }
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = `${base}-cover-letter.docx`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // fallback to txt
      const base = exportFolderNameForWorkspaceRow(row, rows, jobLinksTableStartNumber);
      downloadText(`${base}-cover-letter.txt`, row.coverLetter);
    }
  }

  /** Lets the browser paint / process events between heavy PDF generations (avoids “page not responding”). */
  function yieldToMain(): Promise<void> {
    return new Promise((resolve) => {
      window.setTimeout(resolve, 0);
    });
  }

  /** Timeout + animation frame so progress bars and the tab stay responsive during ZIP builds. */
  async function yieldForUi(): Promise<void> {
    await yieldToMain();
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }

  async function ensureSchemaForResumeId(resumeId: string): Promise<any | null> {
    if (!resumeId || !accessToken) return null;
    if (resumeSchemas[resumeId]) return resumeSchemas[resumeId];
    try {
      const res = await fetch(`${apiUrl}/api/resumes/${resumeId}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { schema?: any };
      if (!data.schema) return null;
      setResumeSchemas((prev) => ({ ...prev, [resumeId]: data.schema }));
      return data.schema;
    } catch {
      return null;
    }
  }

  /** Same visual style as Job links single-row PDF (React-PDF + template schema); includes failure reason for ZIP / UI. */
  async function blobTailoredResumePdfForResumeWithError(
    tailoredResumeJson: string,
    resumeId: string,
  ): Promise<TailoredResumePdfZipLoadResult> {
    const schema = await ensureSchemaForResumeId(resumeId);
    if (!schema) {
      return {
        blob: null,
        errorMessage:
          'Could not load the resume template (schema) from the server. The page may not have a valid session, the base resume was removed, or the network failed.',
      };
    }
    try {
      const parsedDocument = JSON.parse(tailoredResumeJson);
      const blob = await pdf(
        <ResumePdfDocument schema={schema} document={parsedDocument} />,
      ).toBlob();
      return { blob, errorMessage: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        blob: null,
        errorMessage: msg.trim()
          ? `React-PDF failed while building the resume layout: ${msg}`
          : 'React-PDF failed while building the resume layout (no error message).',
      };
    }
  }

  async function blobTailoredResumePdfForResume(
    tailoredResumeJson: string,
    resumeId: string,
  ): Promise<Blob | null> {
    const { blob } = await blobTailoredResumePdfForResumeWithError(tailoredResumeJson, resumeId);
    return blob;
  }

  async function ensureSchemaForSelectedResume(): Promise<any | null> {
    if (!selectedResumeId) return null;
    return ensureSchemaForResumeId(selectedResumeId);
  }

  async function downloadTailoredPdf(row: JobRow) {
    if (!row.tailoredResume || !selectedResumeId) return;
    const jsonIssue = tailoredResumeJsonProblem(row.tailoredResume);
    if (jsonIssue) {
      setGlobalError(
        `Cannot export PDF: tailored resume data is unusable (${jsonIssue}). Job: ${row.url}. Regenerate tailored results for this row, then try again.`,
      );
      return;
    }
    try {
      const { blob, errorMessage } = await blobTailoredResumePdfForResumeWithError(
        row.tailoredResume,
        selectedResumeId,
      );
      if (!blob) {
        setGlobalError(
          errorMessage
            ? `${errorMessage} Job: ${row.url}`
            : `Failed to generate tailored resume PDF. Job: ${row.url}`,
        );
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = `${exportFolderNameForWorkspaceRow(row, rows, jobLinksTableStartNumber)}.pdf`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setGlobalError(
        msg.trim()
          ? `Failed to generate tailored resume PDF: ${msg}. Job: ${row.url}`
          : `Failed to generate tailored resume PDF. Job: ${row.url}`,
      );
    }
  }

  async function downloadTailoredDocx(row: JobRow) {
    if (!row.tailoredResume || !selectedResumeId) return;
    const jsonIssue = tailoredResumeJsonProblem(row.tailoredResume);
    if (jsonIssue) {
      setGlobalError(
        `Cannot export Word document: tailored resume data is unusable (${jsonIssue}). Job: ${row.url}. Regenerate tailored results for this row, then try again.`,
      );
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/api/tailor/docx`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          resumeId: selectedResumeId,
          tailoredResume: row.tailoredResume,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error || 'Failed to generate tailored resume DOCX.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = `${exportFolderNameForWorkspaceRow(row, rows, jobLinksTableStartNumber)}.docx`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setGlobalError(err?.message || 'Failed to generate tailored resume DOCX.');
    }
  }

  const selectedRowsWithResults = useMemo(
    () => rows.filter((r) => r.selected && r.tailoredResume),
    [rows],
  );
  const canDownloadSelected =
    selectedRowsWithResults.length > 0 &&
    !!selectedResumeId &&
    (jobLinksZipIncludePdf || jobLinksZipIncludeDocx);

  async function downloadSelectedAsZip() {
    if (!canDownloadSelected || !selectedResumeId) return;
    setIsDownloadingJobLinksZip(true);
    const jobLinkIssues: JobLinkIssueAccumulator = new Map();
    const totalFolders = selectedRowsWithResults.length;
    try {
      setGlobalError(null);
      setDownloadIssuesDetail(null);
      setDownloadIssuesModalOpen(false);
      setJobLinksZipProgress({ current: 0, total: totalFolders, phase: 'folders' });
      setJobLinksZipSubStep(null);
      const zip = new JSZip();
      for (let i = 0; i < selectedRowsWithResults.length; i++) {
        if (i > 0) await yieldForUi();
        setJobLinksZipProgress({ current: i + 1, total: totalFolders, phase: 'folders' });
        const row = selectedRowsWithResults[i];
        const folderName = exportFolderNameForWorkspaceRow(row, rows, jobLinksTableStartNumber);
        const folder = zip.folder(folderName);
        if (!folder) continue;

        const jsonIssue = tailoredResumeJsonProblem(row.tailoredResume);
        if (jsonIssue) {
          addJobLinkDownloadIssue(
            jobLinkIssues,
            row,
            `Invalid tailored resume JSON (${jsonIssue}) — resume PDF/DOCX skipped`,
          );
          folder.file(
            'resume-export-skipped.txt',
            readmeSkippedInvalidTailoredResume(row.url),
          );
          try {
            setJobLinksZipSubStep('Cover letter…');
            if (row.coverLetter) {
              const coverBuf = await fetchCoverLetterDocxBuf(row.coverLetter);
              if (coverBuf) folder.file('cover-letter.docx', coverBuf);
              else folder.file('cover-letter.txt', row.coverLetter ?? '');
            }
          } catch {
            addJobLinkDownloadIssue(jobLinkIssues, row, 'Cover letter export failed');
          }
          folder.file('job-description.txt', toStructuredParsedJdText(row));
          continue;
        }

        /* Browser-only PDF (matches preview / single-row download); timeboxed so a hang does not block the ZIP. */
        let resumePdfWritten = false;
        let resumePdfFailureReason: string | null = null;
        if (jobLinksZipIncludePdf) {
          setJobLinksZipSubStep('Resume PDF…');
          await yieldForUi();
          try {
            const raced = await raceResumePdfBlobForJobLinksZip(
              () => blobTailoredResumePdfForResumeWithError(row.tailoredResume!, selectedResumeId!),
              JOB_LINKS_ZIP_RESUME_PDF_TIMEOUT_MS,
            );
            if (raced.outcome === 'blob') {
              folder.file('resume.pdf', await raced.blob.arrayBuffer());
              resumePdfWritten = true;
            } else if (raced.outcome === 'timeout') {
              resumePdfFailureReason = `PDF step exceeded ${JOB_LINKS_ZIP_RESUME_PDF_TIMEOUT_MS / 1000}s (timeout). The browser tab may have been busy or React-PDF did not finish — try DOCX-only or one row at a time.`;
            } else {
              resumePdfFailureReason = raced.errorMessage;
            }
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            resumePdfFailureReason = msg.trim() || 'Unexpected error while starting PDF export.';
          }
        }

        await yieldForUi();
        let resumeDocxWritten = false;
        if (jobLinksZipIncludeDocx) {
          try {
            setJobLinksZipSubStep('Word document…');
            const docxRes = await fetch(`${apiUrl}/api/tailor/docx`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
              },
              body: JSON.stringify({
                resumeId: selectedResumeId,
                tailoredResume: row.tailoredResume,
              }),
            });
            if (docxRes.ok) {
              const docxBlob = await docxRes.blob();
              folder.file('resume.docx', await docxBlob.arrayBuffer());
              resumeDocxWritten = true;
            } else {
              addJobLinkDownloadIssue(jobLinkIssues, row, 'Resume DOCX was not included (server rejected or error)');
            }
          } catch {
            addJobLinkDownloadIssue(jobLinkIssues, row, 'Resume DOCX export failed');
          }
        }

        if (jobLinksZipIncludePdf && !resumePdfWritten) {
          const reason =
            resumePdfFailureReason?.trim() || 'PDF export did not produce a file (reason unknown).';
          const docxNote =
            jobLinksZipIncludeDocx && resumeDocxWritten ? ' resume.docx was still added to this folder.' : '';
          addJobLinkDownloadIssue(
            jobLinkIssues,
            row,
            `Resume PDF was not included: ${reason}${docxNote}`,
          );
          folder.file(
            'resume-pdf-failed.txt',
            [
              'Tailored resume PDF was not added to this ZIP folder.',
              '',
              'Reason:',
              reason,
              '',
              jobLinksZipIncludeDocx && resumeDocxWritten
                ? 'You still have resume.docx in this folder. You can turn off PDF under “Selected ZIP — resume” to avoid browser PDF work.'
                : 'Try turning off PDF under “Selected ZIP — resume” and export DOCX only, or use single-row PDF after refreshing the page.',
            ].join('\n'),
          );
        }

        await yieldForUi();
        if (row.coverLetter) {
          try {
            setJobLinksZipSubStep('Cover letter…');
            const coverBuf = await fetchCoverLetterDocxBuf(row.coverLetter);
            if (coverBuf) folder.file('cover-letter.docx', coverBuf);
            else folder.file('cover-letter.txt', row.coverLetter ?? '');
          } catch {
            addJobLinkDownloadIssue(jobLinkIssues, row, 'Cover letter export failed');
          }
        }
        folder.file('job-description.txt', toStructuredParsedJdText(row));
      }
      setJobLinksZipSubStep('Compressing ZIP…');
      setJobLinksZipProgress({ current: totalFolders, total: totalFolders, phase: 'zip' });
      await yieldForUi();
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = 'tailored-results-selected.zip';
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (jobLinkIssues.size > 0) {
        const detail = jobLinkIssuesFromAccumulator(jobLinkIssues);
        setDownloadIssuesDetail(detail);
        setDownloadIssuesModalOpen(true);
        setGlobalError(
          `ZIP downloaded with issues on ${jobLinkIssues.size} row(s). Open the list to see every problem and select those rows to regenerate.`,
        );
      }
    } catch (err: any) {
      setGlobalError(err?.message ?? 'Failed to create ZIP.');
    } finally {
      setJobLinksZipSubStep(null);
      setJobLinksZipProgress(null);
      setIsDownloadingJobLinksZip(false);
    }
  }

  async function downloadHistoryRow(historyRow: TailorHistoryItem) {
    if (!historyRow.baseResumeId || !accessToken) return;
    const linkLabel = historyRow.jobUrl?.trim() || '—';
    const jsonIssue = tailoredResumeJsonProblem(historyRow.tailoredResumeJson);
    if (jsonIssue) {
      setHistoryRowDownload({ rowId: historyRow.id, step: 'Packaging (invalid resume data)…' });
      try {
        setGlobalError(null);
        const zip = new JSZip();
        const innerFolder = folderNameForTailorHistory(historyRow);
        const folder = zip.folder(innerFolder) ?? zip;
        folder.file(
          'resume-export-skipped.txt',
          readmeSkippedInvalidTailoredResume(linkLabel),
        );
        if (historyRow.hasCoverLetter) {
          setHistoryRowDownload({ rowId: historyRow.id, step: 'Adding cover letter…' });
          const coverBuf = await fetchCoverLetterDocxBuf(undefined, {
            tailorHistoryId: historyRow.id,
          });
          if (coverBuf) folder.file('cover-letter.docx', coverBuf);
          else folder.file('cover-letter.txt', historyRow.coverLetter ?? '');
        }
        folder.file('job-description.txt', historyRow.jdText ?? '');
        setHistoryRowDownload({ rowId: historyRow.id, step: 'Compressing ZIP…' });
        const blob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(blob);
        const a = window.document.createElement('a');
        a.href = url;
        const zipBase = safeZipDownloadBaseName(innerFolder, `tailored-${historyRow.id.slice(0, 8)}`);
        a.download = `${zipBase}.zip`;
        window.document.body.appendChild(a);
        a.click();
        window.document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setGlobalError(
          `Downloaded without resume PDF/DOCX: stored tailored resume is unusable (${jsonIssue}). Job: ${linkLabel}. Regenerate tailored results for this job, then export again.`,
        );
      } catch (err: any) {
        setGlobalError(err?.message ?? 'Failed to download from history.');
      } finally {
        setHistoryRowDownload(null);
      }
      return;
    }

    setHistoryRowDownload({ rowId: historyRow.id, step: 'Building resume PDF…' });
    try {
      setGlobalError(null);
      const zip = new JSZip();
      const innerFolder = folderNameForTailorHistory(historyRow);
      const folder = zip.folder(innerFolder) ?? zip;
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      };
      const historyExportBody = JSON.stringify({ tailorHistoryId: historyRow.id });
      let pdfBuf: ArrayBuffer | null = null;
      try {
        const clientPdf = await blobTailoredResumePdfForResume(
          historyRow.tailoredResumeJson!,
          historyRow.baseResumeId!,
        );
        if (clientPdf) pdfBuf = await clientPdf.arrayBuffer();
      } catch {
        /* browser PDF failed */
      }
      if (pdfBuf) folder.file('resume.pdf', pdfBuf);

      setHistoryRowDownload({ rowId: historyRow.id, step: 'Fetching Word document…' });
      const docxRes = await fetch(`${apiUrl}/api/tailor/docx`, {
        method: 'POST',
        headers,
        body: historyExportBody,
      });
      if (docxRes.ok) {
        const docxBlob = await docxRes.blob();
        folder.file('resume.docx', await docxBlob.arrayBuffer());
      }
      if (historyRow.hasCoverLetter) {
        setHistoryRowDownload({ rowId: historyRow.id, step: 'Adding cover letter…' });
        const coverBuf = await fetchCoverLetterDocxBuf(undefined, {
          tailorHistoryId: historyRow.id,
        });
        if (coverBuf) folder.file('cover-letter.docx', coverBuf);
        else folder.file('cover-letter.txt', historyRow.coverLetter ?? '');
      }
      folder.file('job-description.txt', historyRow.jdText ?? '');
      setHistoryRowDownload({ rowId: historyRow.id, step: 'Compressing ZIP…' });
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      const zipBase = safeZipDownloadBaseName(innerFolder, `tailored-${historyRow.id.slice(0, 8)}`);
      a.download = `${zipBase}.zip`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setGlobalError(err?.message ?? 'Failed to download from history.');
    } finally {
      setHistoryRowDownload(null);
    }
  }

  function toggleHistoryRowSelection(id: string) {
    setSelectedHistoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllHistory(checked: boolean) {
    if (checked) {
      setSelectedHistoryIds(new Set(tailorHistoryRows.map((r) => r.id)));
    } else {
      setSelectedHistoryIds(new Set());
    }
  }

  function toggleParsedHistorySelection(id: string) {
    setSelectedParsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllParsed(checked: boolean) {
    if (checked) {
      setSelectedParsedIds(new Set(historyRows.map((r) => r.id)));
    } else {
      setSelectedParsedIds(new Set());
    }
  }

  function upsertParsedJobsIntoWorkspace(parsedJobs: ParsedJob[]) {
    if (!parsedJobs.length) return;
    setRows((prev) => {
      const existingByNorm = new Map(prev.map((r) => [normalizeJobParseUrl(r.url), r]));
      const next: JobRow[] = [...prev];

      for (const job of parsedJobs) {
        const canonical = normalizeJobParseUrl(job.url);
        if (!canonical) continue;
        if (existingByNorm.has(canonical)) continue;
        let hostname = '';
        try {
          hostname = new URL(canonical).hostname.replace(/^www\./, '');
        } catch {
          hostname = '';
        }
        const newRow: JobRow = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          url: canonical,
          source: hostname,
          jdStatus: 'idle',
          selected: true,
        };
        next.push(newRow);
        existingByNorm.set(canonical, newRow);
      }

      const normalizedJobs = parsedJobs.map((j) => ({ ...j, url: normalizeJobParseUrl(j.url) }));

      return next.map((row) => {
        const match = normalizedJobs.find((j) => j.url === normalizeJobParseUrl(row.url));
        if (!match) return row;
        const status = statusFromParsed(match);
        return {
          ...row,
          selected: true,
          title: match.title,
          company: match.company,
          location: match.location,
          source: String(match.source ?? '').trim() || row.source,
          descriptionText: match.descriptionText,
          requirementsText: match.requirementsText,
          responsibilitiesText: match.responsibilitiesText,
          skillsText: match.skillsText,
          benefitsText: match.benefitsText,
          salaryText: match.salaryText,
          jobType: match.jobType,
          workModel: match.workModel,
          closed: !!match.closed,
          confidence: match.confidence,
          ...status,
        };
      });
    });
  }

  function sendSelectedGenerationHistoryToJobLinks() {
    const selected = tailorHistoryRows.filter(
      (r) => selectedHistoryIds.has(r.id) && r.jobUrl,
    );
    if (!selected.length) return;

    const urls = selected.map((r) => normalizeJobParseUrl(r.jobUrl!)).filter(Boolean);
    const normalizedSet = new Set(urls);
    const histByNorm = new Map(
      selected.map((h) => [normalizeJobParseUrl(h.jobUrl!), h] as const),
    );

    setRows((prev) => {
      const existingByNorm = new Map(prev.map((r) => [normalizeJobParseUrl(r.url), r]));
      const next: JobRow[] = [...prev];

      for (const url of urls) {
        if (existingByNorm.has(url)) continue;
        let hostname = '';
        try {
          hostname = new URL(url).hostname.replace(/^www\./, '');
        } catch {
          hostname = '';
        }
        const newRow: JobRow = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          url,
          source: hostname,
          jdStatus: 'idle',
          selected: true,
        };
        next.push(newRow);
        existingByNorm.set(url, newRow);
      }

      // Keep stored tailor output when generation history has a successful snapshot for that URL.
      return next.map((row) => {
        const norm = normalizeJobParseUrl(row.url);
        if (!normalizedSet.has(norm)) return row;
        const hist = histByNorm.get(norm);
        const hasStoredTailor =
          hist &&
          hist.status === 'SUCCESS' &&
          hist.hasResume &&
          (hist.tailoredResumeJson ?? '').trim().length > 0;
        return {
          ...row,
          selected: true,
          ...(hasStoredTailor && hist
            ? {
                tailoredResume: hist.tailoredResumeJson!,
                coverLetter: hist.coverLetter ?? undefined,
                resumeStatus: 'generated' as const,
                coverLetterStatus: hist.coverLetter ? ('generated' as const) : ('not_started' as const),
                tailorError: undefined,
                atsScore: typeof hist.atsScore === 'number' ? hist.atsScore : undefined,
                originalAtsScore: undefined,
                exportFolderName: hist.exportFolderName ?? undefined,
                tailoredBaseResumeId: hist.baseResumeId ?? undefined,
              }
            : {
                tailoredResume: undefined,
                coverLetter: undefined,
                resumeStatus: 'not_started' as const,
                coverLetterStatus: 'not_started' as const,
                tailorError: undefined,
                atsScore: undefined,
                originalAtsScore: undefined,
                exportFolderName: undefined,
                tailoredBaseResumeId: undefined,
              }),
        };
      });
    });

    // If the history row has stored JD text, hydrate the workspace row immediately.
    const parsedJobs: ParsedJob[] = selected
      .filter((r) => (r.jdText ?? '').trim())
      .map((r) => {
        let source = '';
        try {
          source = new URL(r.jobUrl!).hostname.replace(/^www\./, '');
        } catch {
          source = '';
        }
        return {
          url: r.jobUrl!,
          source,
          descriptionText: r.jdText ?? '',
        };
      });
    if (parsedJobs.length) upsertParsedJobsIntoWorkspace(parsedJobs);

    setSelectedHistoryIds(new Set());
    setActiveTab('links');

    // If the user already parsed these URLs before, hydrate from Parsed JD history
    // so the rows immediately become parsed (same behavior as Parsed JD History reprocess).
    void hydrateJobLinksCacheForUrls(urls);
  }

  function sendSelectedParsedHistoryToJobLinks() {
    const selected = historyRows.filter((r) => selectedParsedIds.has(r.id));
    if (!selected.length) return;
    const urls = selected.map((r) => normalizeJobParseUrl(r.url)).filter(Boolean);
    upsertParsedJobsIntoWorkspace(selected);
    setSelectedParsedIds(new Set());
    setActiveTab('links');
    void hydrateTailorResultsForUrls(urls, selectedResumeId);
  }

  async function deleteSelectedTailorHistory() {
    const ids = Array.from(selectedHistoryIds);
    if (!ids.length || !accessToken) return;
    setDeletingTailorHistory(true);
    try {
      const res = await fetch(`${apiUrl}/api/tailor/history/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setGlobalError(data?.error || 'Failed to delete');
        return;
      }
      setSelectedHistoryIds(new Set());
      void loadTailorHistoryPage(tailorHistoryPage);
    } finally {
      setDeletingTailorHistory(false);
    }
  }

  async function deleteSelectedParsedHistory() {
    const ids = Array.from(selectedParsedIds);
    if (!ids.length || !accessToken) return;
    setDeletingParsedHistory(true);
    try {
      const res = await fetch(`${apiUrl}/api/jobs/history/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setGlobalError(data?.error || 'Failed to delete');
        return;
      }
      setSelectedParsedIds(new Set());
      void loadHistoryPage(historyPage);
    } finally {
      setDeletingParsedHistory(false);
    }
  }

  async function downloadSelectedHistoryAsZip() {
    const selected = tailorHistoryRows.filter((r) => selectedHistoryIds.has(r.id) && r.baseResumeId);
    if (!selected.length || !accessToken) return;
    setDownloadingSelectedHistory(true);
    const totalFolders = selected.length;
    const historyIssues: HistoryIssueAccumulator = new Map();
    try {
      setGlobalError(null);
      setDownloadIssuesDetail(null);
      setDownloadIssuesModalOpen(false);
      setHistoryZipProgress({ current: 0, total: totalFolders, phase: 'folders' });
      setHistoryZipSubStep(null);
      const zip = new JSZip();
      for (let i = 0; i < selected.length; i++) {
        if (i > 0) await yieldForUi();
        setHistoryZipProgress({ current: i + 1, total: totalFolders, phase: 'folders' });
        const row = selected[i];
        const folderName = folderNameForTailorHistory(row, i + 1, selected.length);
        const folder = zip.folder(folderName);
        if (!folder) continue;
        const linkLabel = row.jobUrl?.trim() || '—';
        const jsonIssue = tailoredResumeJsonProblem(row.tailoredResumeJson);
        if (jsonIssue) {
          addHistoryDownloadIssue(
            historyIssues,
            row,
            `Invalid tailored resume JSON (${jsonIssue}) — resume PDF/DOCX skipped`,
          );
          folder.file(
            'resume-export-skipped.txt',
            readmeSkippedInvalidTailoredResume(linkLabel),
          );
          if (row.hasCoverLetter) {
            setHistoryZipSubStep('Cover letter…');
            const coverBuf = await fetchCoverLetterDocxBuf(undefined, { tailorHistoryId: row.id });
            if (coverBuf) folder.file('cover-letter.docx', coverBuf);
            else folder.file('cover-letter.txt', row.coverLetter ?? '');
          }
          folder.file('job-description.txt', row.jdText ?? '');
          continue;
        }

        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        };
        const historyExportBody = JSON.stringify({ tailorHistoryId: row.id });
        let resumePdfWritten = false;
        setHistoryZipSubStep('Resume PDF…');
        await yieldForUi();
        try {
          const clientPdf = await blobTailoredResumePdfForResume(
            row.tailoredResumeJson!,
            row.baseResumeId!,
          );
          if (clientPdf) {
            folder.file('resume.pdf', await clientPdf.arrayBuffer());
            resumePdfWritten = true;
          }
        } catch {
          /* browser PDF failed */
        }
        if (!resumePdfWritten) {
          addHistoryDownloadIssue(historyIssues, row, 'Resume PDF could not be generated (browser export failed)');
        }

        await yieldForUi();
        setHistoryZipSubStep('Word document…');
        const docxRes = await fetch(`${apiUrl}/api/tailor/docx`, {
          method: 'POST',
          headers,
          body: historyExportBody,
        });
        if (docxRes.ok) {
          const docxBlob = await docxRes.blob();
          folder.file('resume.docx', await docxBlob.arrayBuffer());
        } else {
          addHistoryDownloadIssue(historyIssues, row, 'Resume DOCX could not be generated');
        }
        await yieldForUi();
        if (row.hasCoverLetter) {
          setHistoryZipSubStep('Cover letter…');
          const coverBuf = await fetchCoverLetterDocxBuf(undefined, { tailorHistoryId: row.id });
          if (coverBuf) folder.file('cover-letter.docx', coverBuf);
          else folder.file('cover-letter.txt', row.coverLetter ?? '');
        }
        folder.file('job-description.txt', row.jdText ?? '');
      }
      setHistoryZipSubStep('Compressing ZIP…');
      setHistoryZipProgress({ current: totalFolders, total: totalFolders, phase: 'zip' });
      await yieldForUi();
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = 'tailored-results-selected.zip';
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (historyIssues.size > 0) {
        const detail = historyIssuesFromAccumulator(historyIssues);
        setDownloadIssuesDetail(detail);
        setDownloadIssuesModalOpen(true);
        setGlobalError(
          `ZIP downloaded with issues on ${historyIssues.size} row(s). Open the list to see every problem and select those rows to regenerate.`,
        );
      }
    } catch (err: any) {
      setGlobalError(err?.message ?? 'Failed to download selected.');
    } finally {
      setHistoryZipSubStep(null);
      setHistoryZipProgress(null);
      setDownloadingSelectedHistory(false);
    }
  }

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-slate-100/70 via-slate-50 to-slate-50">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8">
        <NavPageHeader
          title="Generate AI‑Tailored Resumes"
          subtitle={`${BRAND_COMPANY} · Add job links, parse postings, tailor against your resume, then export PDF/DOCX. Open History for past generations or saved JDs.`}
          userName={userName}
          isAdmin={isAdmin}
          rightAction={
            <Link
              href="/guide"
              onClick={(e) => {
                if (
                  isParsing &&
                  typeof window !== 'undefined' &&
                  !window.confirm(JD_PARSE_LEAVE_MESSAGE)
                ) {
                  e.preventDefault();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-900"
            >
              <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
              Guide
            </Link>
          }
          navigationGuard={
            isParsing
              ? { active: true, message: JD_PARSE_LEAVE_MESSAGE }
              : undefined
          }
        />

        {showTailorStopBar && (
          <div
            className="fixed bottom-4 left-4 right-4 z-[100] flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200/90 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm sm:left-auto sm:right-6 sm:max-w-lg"
            role="status"
            aria-live="polite"
          >
            <div className="min-w-0 flex-1 text-xs leading-snug text-slate-700">
              {(isTailoringInProgress || tailorProgressTotal > 0) && (
                <span className="font-semibold text-indigo-900">
                  Tailoring in progress
                  {tailorProgressTotal > 0
                    ? ` (${tailorProgressCompleted}/${tailorProgressTotal})`
                    : ''}
                  .{' '}
                </span>
              )}
              {!isTailoringInProgress && pendingTailorRetry && (
                <span className="font-medium text-amber-900">
                  Saved tailoring jobs will retry when you are back online.{' '}
                </span>
              )}
              {!isTailoringInProgress && tailorSessionActive && !pendingTailorRetry && (
                <span className="text-slate-600">
                  A tailoring session may still be running on the server after an error or refresh.{' '}
                </span>
              )}
              <span className="text-slate-600">
                Stop cancels your stream on the server and clears saved retry state. In-flight AI work may still finish.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void stopTailoring()}
              title="Stop tailoring on this device and request cancellation on the server"
              className={cn(
                btnSecondary,
                'h-10 shrink-0 border-red-300 px-4 py-0 text-xs font-semibold text-red-900 hover:bg-red-50',
              )}
            >
              <StopCircle className="mr-1.5 inline h-4 w-4 align-text-bottom" />
              Stop tailoring
            </button>
          </div>
        )}

        {usageSummary && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatCard
              label="JD parse (today)"
              value={usageSummary.today.jdParseUsed}
              hint={`Total used: ${usageSummary.totals.jdParseUsed}`}
            />
            <StatCard
              label="Tailor (today)"
              value={usageSummary.today.tailorUsed}
              hint={`Total used: ${usageSummary.totals.tailorUsed}`}
              tone="success"
            />
            <StatCard
              label="Prepaid balance"
              value={`$${usageSummary.billing.balanceUsd.toFixed(2)}`}
              hint={`Spent (total): $${usageSummary.totals.spentCostUsd.toFixed(2)} · Affordable: JD ${usageSummary.billing.affordableJdParseCount ?? '∞'} / Tailor ${usageSummary.billing.affordableTailorCount ?? '∞'}`}
            >
              <div className="mt-3">
                <Link
                  href="/topup"
                  onClick={(e) => guardNavigationDuringJdParse(e, '/topup')}
                  className={cn(btnSecondary, 'w-full justify-center py-2 text-xs')}
                >
                  Top up wallet
                </Link>
              </div>
            </StatCard>
          </div>
        )}

        {/* Tabs + workspace */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-saas">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-3 sm:px-5">
            <div className="inline-flex rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 shadow-inner">
              <button
                type="button"
                onClick={() => setActiveTab('links')}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all',
                  activeTab === 'links'
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <LinkIcon className="h-3.5 w-3.5" />
                Job links
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all',
                  activeTab === 'history'
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <History className="h-3.5 w-3.5" />
                History
              </button>
            </div>
          </div>

          {/* Tab content */}
          {activeTab === 'links' ? (
            <div className="space-y-4 px-4 pb-5 pt-4 sm:px-5">
              {/* Action bar: toolbar + preferences side-by-side on large screens; status row full width */}
              <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/50 p-4">
                <div className="rounded-lg border border-slate-200/90 bg-white/90 px-3 py-2 text-[11px] leading-snug text-slate-600 shadow-sm">
                  <p className="font-semibold text-slate-800">Workflow</p>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-4 marker:text-slate-400">
                    <li>Add URLs (upload .txt, Paste links, or type in the table).</li>
                    <li>Select rows with checkboxes; pick the resume to tailor under Original resume.</li>
                    <li>
                      Run <span className="font-medium text-slate-700">Parse selected JDs</span>, then when parse
                      succeeds run <span className="font-medium text-slate-700">Generate selected</span>. Or use{' '}
                      <span className="font-medium text-slate-700">Best from history</span> to pull the strongest saved
                      JD per link (no AI, no charge) when someone has already parsed that posting.
                    </li>
                    <li>
                      Use the eye to view or edit the full JD; export one row or{' '}
                      <span className="font-medium text-slate-700">Download selected</span> as a ZIP (choose DOCX
                      and/or PDF for the tailored resume in that ZIP).
                    </li>
                    <li>
                      Optional:{' '}
                      <span className="font-medium text-slate-700">Filter duplicate jobs</span> (same company + job
                      title) or <span className="font-medium text-slate-700">Copy all URLs</span> — only when you click
                      those buttons.
                    </li>
                  </ol>
                  <p className="mt-1.5 border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                    If tailoring stops mid-batch after a network blip, remaining jobs may retry when you are back
                    online; delete a row to remove it from that queue.
                  </p>
                </div>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
                  <div className="min-w-0 flex-1 space-y-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleUploadClick}
                        disabled={isTailoringInProgress}
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        Upload .txt
                      </button>
                      <button
                        type="button"
                        onClick={() => setPasteOpen((v) => !v)}
                        disabled={isTailoringInProgress}
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        <LinkIcon className="h-3.5 w-3.5 shrink-0" />
                        Paste links
                      </button>
                      <button
                        type="button"
                        onClick={handleClear}
                        disabled={!rows.length || isTailoringInProgress || isParsing}
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium text-slate-600 shadow-sm',
                        )}
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        Clear links
                      </button>
                      <button
                        type="button"
                        onClick={filterDuplicateJobLinkRows}
                        disabled={!rows.length || isTailoringInProgress || isParsing}
                        title="Keeps the first row for each company + job title pair (trimmed, case-insensitive). Rows without both title and company are never removed. Does not run automatically."
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        <Filter className="h-3.5 w-3.5 shrink-0" />
                        Filter duplicate jobs
                      </button>
                      <button
                        type="button"
                        onClick={filterDuplicateJobLinkRowsByJobId}
                        disabled={!rows.length || isTailoringInProgress || isParsing}
                        title="Keeps the first row for each detected job id in the URL (best effort). Does not run automatically."
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        <Filter className="h-3.5 w-3.5 shrink-0" />
                        Filter by job id
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyAllJobLinkUrlsFromTable()}
                        disabled={!rows.length || isTailoringInProgress}
                        title="Copy every URL in the table, top to bottom, one per line (reflects current rows after any filter)."
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        <Copy className="h-3.5 w-3.5 shrink-0" />
                        Copy all URLs
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyUnselectedJobLinkUrlsFromTable()}
                        disabled={!rows.length || rows.every((r) => r.selected) || isTailoringInProgress}
                        title="Copy only the unselected row URLs, one per line."
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        <Copy className="h-3.5 w-3.5 shrink-0" />
                        Copy unselected URLs
                      </button>
                    </div>
                    {jobLinksToolbarHint && (
                      <p className="text-[11px] leading-snug text-slate-600" role="status">
                        {jobLinksToolbarHint}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
                        <span className="shrink-0 text-xs font-medium text-slate-500">Original resume</span>
                        <select
                          value={selectedResumeId ?? ''}
                          onChange={(e) => setSelectedResumeId(e.target.value || null)}
                          className={cn(
                            selectBase,
                            'h-9 min-h-9 w-full py-1.5 text-xs sm:w-auto sm:min-w-[200px] sm:max-w-[280px]',
                          )}
                          disabled={isLoadingResumes || isTailoringInProgress}
                        >
                          {resumes.length === 0 && (
                            <option value="">
                              {isLoadingResumes ? 'Loading…' : 'No resumes found'}
                            </option>
                          )}
                          {resumes.map((r) => (
                            <option key={r.id} value={r.id} disabled={Boolean(r.planLocked)}>
                              {r.name}
                              {r.planLocked ? ' (over plan limit)' : ''}
                            </option>
                          ))}
                        </select>
                        {!isAdmin && resumes.some((r) => r.planLocked) ? (
                          <p className="max-w-md text-[11px] leading-snug text-amber-800 sm:ml-0">
                            Resumes over your current plan limit cannot be used here until you renew or delete extras.
                          </p>
                        ) : null}
                      </div>
                      {canUsePremiumGenerateFeatures ? (
                        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
                          <span className="shrink-0 text-xs font-medium text-slate-500">AI provider</span>
                          <select
                            value={aiProvider}
                            onChange={(e) =>
                              updateAiProvider(e.target.value === 'DEEPSEEK' ? 'DEEPSEEK' : 'OPENAI')
                            }
                            className={cn(
                              selectBase,
                              'h-9 min-h-9 w-full py-1.5 text-xs sm:w-auto sm:min-w-[140px]',
                            )}
                            disabled={isTailoringInProgress || isParsing}
                            title="Used for JD parsing and resume tailoring on this page"
                          >
                            <option value="OPENAI">OpenAI</option>
                            <option value="DEEPSEEK">DeepSeek</option>
                          </select>
                        </div>
                      ) : null}
                      {canUsePremiumGenerateFeatures ? (
                        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
                          <span className="shrink-0 text-xs font-medium text-slate-500">Update experience</span>
                          <select
                            value={String(experienceUpdateCount)}
                            onChange={(e) => {
                              const v = e.target.value;
                              updateExperienceUpdateCount(
                                v === 'all' ? 'all' : v === '2' ? 2 : 1,
                              );
                            }}
                            className={cn(
                              selectBase,
                              'h-9 min-h-9 w-full py-1.5 text-xs sm:w-auto sm:min-w-[180px]',
                            )}
                            disabled={isTailoringInProgress || isParsing}
                            title="How many work experience roles to rewrite when generating. 1 = most recent only; 2 = two most recent; All = every role."
                          >
                            <option value="1">1 — most recent only</option>
                            <option value="2">2 — two most recent</option>
                            <option value="all">All experience</option>
                          </select>
                        </div>
                      ) : null}
                      <button
                        ref={parseSelectedButtonRef}
                        type="button"
                        onClick={handleParseSelected}
                        disabled={!selectedUrls.length || isTailoringInProgress || isParsing}
                        title="Fetches each selected posting and fills title, company, and JD text for tailoring."
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 border-indigo-200 px-3 py-0 text-xs font-medium text-indigo-700 shadow-sm hover:border-indigo-300 hover:bg-indigo-50',
                        )}
                      >
                        <ListChecks className="h-3.5 w-3.5 shrink-0" />
                        Parse selected JDs
                      </button>
                      <button
                        type="button"
                        onClick={handleFillHistorySelected}
                        disabled={!selectedUrls.length || isTailoringInProgress || isParsing}
                        title="Replace selected rows with the best saved JD for each link from all users' history (parse cache + past tailoring). No AI call and no credit charge; links with no stored JD stay unchanged or show an error."
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 border-slate-200 px-3 py-0 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50',
                        )}
                      >
                        <History className="h-3.5 w-3.5 shrink-0" />
                        Best from history
                      </button>
                      <button
                        ref={generateSelectedButtonRef}
                        type="button"
                        onClick={handleGenerateSelected}
                        disabled={
                          !hasSelection ||
                          !selectedResumeId ||
                          unparsedSelectedCount > 0 ||
                          isTailoringInProgress
                        }
                        title="Requires parsed JD text on every selected row. Produces tailored resume JSON + cover letter per job."
                        className={cn(
                          btnPrimary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-semibold shadow-indigo-500/20',
                        )}
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        Generate selected
                      </button>
                      <div className="flex w-full min-w-0 flex-col gap-1 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
                        <span className="shrink-0 text-[11px] font-medium text-slate-500">Selected ZIP — resume</span>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-slate-700">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              checked={jobLinksZipIncludeDocx}
                              disabled={isDownloadingJobLinksZip}
                              onChange={(e) => setJobLinksZipIncludeDocx(e.target.checked)}
                            />
                            DOCX
                          </label>
                          <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-slate-700">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              checked={jobLinksZipIncludePdf}
                              disabled={isDownloadingJobLinksZip}
                              onChange={(e) => setJobLinksZipIncludePdf(e.target.checked)}
                            />
                            PDF
                          </label>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void downloadSelectedAsZip()}
                        disabled={
                          !canDownloadSelected ||
                          isTailoringInProgress ||
                          isDownloadingJobLinksZip
                        }
                        title={
                          !jobLinksZipIncludePdf && !jobLinksZipIncludeDocx
                            ? 'Choose at least DOCX or PDF to include tailored resume files in the ZIP.'
                            : `ZIP of selected rows: tailored resume as ${[
                                jobLinksZipIncludePdf ? 'PDF' : null,
                                jobLinksZipIncludeDocx ? 'DOCX' : null,
                              ]
                                .filter(Boolean)
                                .join(' + ')}; plus cover letter and JD text per folder when available.`
                        }
                        className={cn(
                          btnSecondary,
                          'h-9 min-h-9 shrink-0 px-3 py-0 text-xs font-medium shadow-sm',
                        )}
                      >
                        {isDownloadingJobLinksZip ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {isDownloadingJobLinksZip ? 'Preparing ZIP…' : 'Download selected'}
                      </button>
                    </div>

                    {jobLinksZipProgress && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="mt-2 rounded-lg border border-indigo-200/90 bg-indigo-50/95 px-3 py-2.5 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium text-indigo-950">
                            {jobLinksZipProgress.phase === 'zip'
                              ? 'Compressing ZIP file…'
                              : `Adding folders to export — ${jobLinksZipProgress.current} / ${jobLinksZipProgress.total}`}
                          </p>
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" aria-hidden />
                        </div>
                        {jobLinksZipSubStep && jobLinksZipProgress.phase === 'folders' && (
                          <p className="mt-1 text-[11px] text-indigo-800/90">{jobLinksZipSubStep}</p>
                        )}
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-indigo-100">
                          {jobLinksZipProgress.phase === 'zip' ? (
                            <div className="h-full w-full animate-pulse rounded-full bg-indigo-500" />
                          ) : (
                            <div
                              className="h-full rounded-full bg-indigo-500 transition-[width] duration-300 ease-out"
                              style={{
                                width:
                                  jobLinksZipProgress.total > 0
                                    ? `${Math.min(
                                        100,
                                        (jobLinksZipProgress.current / jobLinksZipProgress.total) * 100,
                                      )}%`
                                    : '0%',
                              }}
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {pasteOpen && (
                      <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white p-3 shadow-sm">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-medium text-slate-700">
                            Paste text containing one or more full URLs (each must start with http:// or https://)
                          </div>
                          <button
                            type="button"
                            onClick={() => setPasteOpen(false)}
                            className="text-xs text-slate-400 hover:text-slate-600"
                          >
                            Close
                          </button>
                        </div>
                        <textarea
                          value={pasteValue}
                          onChange={(e) => setPasteValue(e.target.value)}
                          placeholder="https://jobs.company.com/12345&#10;https://www.linkedin.com/jobs/view/..."
                          className="mt-2 min-h-[7.5rem] w-full resize-y rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-xs outline-none focus:border-slate-300 focus:ring-1 focus:ring-slate-400"
                        />
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500">
                            Up to {MAX_BATCH_SIZE} links per paste. Each{' '}
                            <code className="rounded bg-slate-100 px-0.5">http://</code> or{' '}
                            <code className="rounded bg-slate-100 px-0.5">https://</code> URL is its own row;
                            URLs are kept as pasted (including query strings).
                          </span>
                          <button
                            type="button"
                            onClick={() => void handlePasteApply()}
                            disabled={!pasteValue.trim() || isTailoringInProgress || isParsing}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            <ListChecks className="h-3.5 w-3.5" />
                            Add &amp; parse links
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="w-full shrink-0 rounded-xl border border-indigo-100/90 bg-white px-3 py-2.5 shadow-sm lg:w-[min(100%,22rem)] xl:w-96">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="tailor-custom-prompt" className="text-xs font-semibold text-slate-800">
                        Optional tailoring preferences
                      </label>
                      <button
                        type="button"
                        disabled={isTailoringInProgress}
                        onClick={() => {
                          tailorPromptDirtyRef.current = true;
                          setTailorCustomPrompt(
                            TAILOR_SAMPLE_PREFERENCES.slice(0, TAILOR_CUSTOM_PROMPT_MAX),
                          );
                        }}
                        className="shrink-0 rounded-md border border-indigo-200 bg-indigo-50/80 px-2 py-0.5 text-[10px] font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        Insert sample
                      </button>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      Low-priority hints for the model (up to {TAILOR_CUSTOM_PROMPT_MAX} characters). Below is an
                      example of the kind of sentences you can write—formatting, length, and layout are suggestions
                      only unless the model follows them. CORE rules (JSON shape, facts, allowed HTML) always win. Input
                      is sanitized.
                    </p>
                    <details className="mt-2 rounded-lg border border-slate-100 bg-slate-50/80 px-2 py-1.5 text-[10px] text-slate-600">
                      <summary className="cursor-pointer select-none font-medium text-slate-700">
                        View sample prompt text
                      </summary>
                      <pre className="mt-1.5 max-h-32 overflow-y-auto whitespace-pre-wrap break-words font-mono leading-relaxed text-slate-600">
                        {TAILOR_SAMPLE_PREFERENCES}
                      </pre>
                    </details>
                    <textarea
                      id="tailor-custom-prompt"
                      value={tailorCustomPrompt}
                      onChange={(e) => {
                        tailorPromptDirtyRef.current = true;
                        setTailorCustomPrompt(e.target.value.slice(0, TAILOR_CUSTOM_PROMPT_MAX));
                      }}
                      maxLength={TAILOR_CUSTOM_PROMPT_MAX}
                      rows={6}
                      disabled={isTailoringInProgress}
                      placeholder="e.g. tone, emphasis, or use Insert sample to see example preference sentences."
                      className="mt-2 min-h-[140px] w-full resize-y rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200 disabled:opacity-60"
                    />
                    <div className="mt-1 flex justify-end text-[10px] text-slate-400">
                      {tailorCustomPrompt.length}/{TAILOR_CUSTOM_PROMPT_MAX}
                      {selectedResumeId
                        ? ' · saved to this resume (syncs shortly after you stop typing)'
                        : ' · select a base resume to save preferences'}
                    </div>
                  </div>
                </div>

                <div className="flex min-h-[2.25rem] flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-500">
                  {unparsedSelectedCount > 0 && (
                    <div className="inline-flex min-h-9 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1.5 text-amber-800">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      Parse {unparsedSelectedCount} selected JD(s) first
                    </div>
                  )}
                  {isParsing && (
                    <div className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1.5">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-500" />
                      <span className="min-w-0 leading-snug">
                        Parsing job descriptions… ({parseProgressCompleted}/{parseProgressTotal || selectedUrls.length})
                        <span className="text-slate-500">
                          {' '}
                          — you can edit other rows below; don&apos;t leave this page until it finishes.
                        </span>
                      </span>
                    </div>
                  )}
                  {isTailoringInProgress && (
                    <div className="inline-flex min-h-9 items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1.5 text-indigo-800">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      <span>
                        Tailoring resumes… ({tailorProgressCompleted}/{tailorProgressTotal || selectedRows.length})
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {globalError && (
                <div className="rounded-xl border border-red-200/80 bg-red-50/90 px-4 py-3 text-sm text-red-800 shadow-sm">
                  <p>{globalError}</p>
                  {downloadIssuesDetail && !downloadIssuesModalOpen && (
                    <button
                      type="button"
                      onClick={() => setDownloadIssuesModalOpen(true)}
                      className="mt-2 text-xs font-semibold text-red-900 underline underline-offset-2 hover:text-red-950"
                    >
                      View all download issues ({downloadIssuesDetail.rows.length})
                    </button>
                  )}
                </div>
              )}

              {/* Table / Empty state */}
              {visibleRows.length === 0 ? (
                <EmptyState
                  icon={
                    <BrandAppIcon width={28} height={28} className="object-contain" />
                  }
                  title="No job links yet"
                  description="Upload a .txt file of job links or paste them here to start your batch AI tailoring workflow. Select rows, parse JDs, then generate tailored resumes."
                  minHeightClass="min-h-[300px]"
                >
                  <button type="button" onClick={handleUploadClick} className={cn(btnPrimary, 'text-xs')}>
                    <FileText className="h-3.5 w-3.5" />
                    Upload .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteOpen(true)}
                    className={cn(btnSecondary, 'text-xs')}
                  >
                    <LinkIcon className="h-3.5 w-3.5" />
                    Paste links
                  </button>
                </EmptyState>
              ) : (
                <div>
                  <p className="mb-2 text-[11px] leading-relaxed text-slate-500">
                    <span className="font-medium text-slate-600">Table:</span> Checkbox = include in parse / generate /
                    ZIP. Actions — re-parse URL, regenerate one job, open JD editor, remove row (also drops pending
                    retries for that link).
                  </p>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Quick select
                    </span>
                    <button
                      type="button"
                      disabled={jobLinksParsingCount === 0}
                      onClick={() => selectJobRowsOnly((r) => r.jdStatus === 'parsing')}
                      className={cn(
                        btnSecondary,
                        'h-7 px-2 py-0 text-[10px] font-medium',
                      )}
                      title="Select only rows currently parsing JDs"
                    >
                      Parsing ({jobLinksParsingCount})
                    </button>
                    <button
                      type="button"
                      disabled={jobLinksGeneratingCount === 0}
                      onClick={() => selectJobRowsOnly((r) => r.resumeStatus === 'in_progress')}
                      className={cn(
                        btnSecondary,
                        'h-7 px-2 py-0 text-[10px] font-medium',
                      )}
                      title="Select only rows currently generating tailored output"
                    >
                      Generating ({jobLinksGeneratingCount})
                    </button>
                    <button
                      type="button"
                      disabled={jobLinksBusyCount === 0}
                      onClick={() =>
                        selectJobRowsOnly(
                          (r) => r.jdStatus === 'parsing' || r.resumeStatus === 'in_progress',
                        )
                      }
                      className={cn(
                        btnSecondary,
                        'h-7 px-2 py-0 text-[10px] font-medium',
                      )}
                      title="Select rows that are parsing JDs or generating tailored output"
                    >
                      Parsing + generating ({jobLinksBusyCount})
                    </button>
                    <button
                      type="button"
                      disabled={jobLinksFailedCount === 0}
                      onClick={() =>
                        selectJobRowsOnly(
                          (r) =>
                            r.jdStatus === 'error' ||
                            (!!r.tailorError?.trim() && r.resumeStatus !== 'in_progress'),
                        )
                      }
                      className={cn(
                        btnSecondary,
                        'h-7 border-amber-200/90 px-2 py-0 text-[10px] font-medium text-amber-900 hover:bg-amber-50',
                      )}
                      title="Parse errors, or tailoring errors (when not actively generating)"
                    >
                      Failed ({jobLinksFailedCount})
                    </button>
                    <label className="ml-auto flex min-w-0 items-center gap-1.5 text-[10px] text-slate-600">
                      <span className="whitespace-nowrap text-slate-500"># starts at</span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={jobLinksTableStartNumber}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!Number.isFinite(v)) return;
                          setJobLinksTableStartNumber(Math.max(1, Math.floor(v)));
                        }}
                        className="w-11 rounded border border-slate-200 bg-white px-1 py-0.5 text-center text-[10px] tabular-nums text-slate-800"
                        title="First row’s number in the # column; rows below count up (e.g. 5, 6, 7…). Also used for export folder names."
                      />
                    </label>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white shadow-sm">
                  <table className="min-w-[1420px] table-fixed text-xs">
                    <thead className="bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="w-10 px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                            checked={allSelected}
                            onChange={(e) => toggleSelectAll(e.target.checked)}
                          />
                        </th>
                        <th className="w-10 px-2 py-2.5 text-center">#</th>
                        <th className="w-[22%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('jobLink')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by job link (toggle: asc → desc → off)"
                          >
                            Job Link
                            <span className="text-[10px] font-bold">{sortArrowFor('jobLink')}</span>
                          </button>
                        </th>
                        <th className="w-[14%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('roleSource')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by role/title (then source) (toggle: asc → desc → off)"
                          >
                            Role / Source
                            <span className="text-[10px] font-bold">{sortArrowFor('roleSource')}</span>
                          </button>
                        </th>
                        <th className="w-[9%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('company')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by company (toggle: asc → desc → off)"
                          >
                            Company
                            <span className="text-[10px] font-bold">{sortArrowFor('company')}</span>
                          </button>
                        </th>
                        <th className="w-[7%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('jdParseStatus')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by JD parse status (toggle: asc → desc → off)"
                          >
                            JD Parse Status
                            <span className="text-[10px] font-bold">{sortArrowFor('jdParseStatus')}</span>
                          </button>
                        </th>
                        <th
                          className="w-[6%] px-2 py-2.5 text-center"
                          title="Based on structured fields + any JD body text length (incl. legacy split fields from parse)"
                        >
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('jdQuality')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by JD quality (toggle: asc → desc → off)"
                          >
                            JD quality
                            <span className="text-[10px] font-bold">{sortArrowFor('jdQuality')}</span>
                          </button>
                        </th>
                        <th className="w-[8%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('resumeStatus')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by resume status (toggle: asc → desc → off)"
                          >
                            Resume Status
                            <span className="text-[10px] font-bold">{sortArrowFor('resumeStatus')}</span>
                          </button>
                        </th>
                        <th className="w-[8%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('ats')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by ATS (tailored score, then original) (toggle: asc → desc → off)"
                          >
                            ATS (Orig → Tailored)
                            <span className="text-[10px] font-bold">{sortArrowFor('ats')}</span>
                          </button>
                        </th>
                        <th className="w-[8%] px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleJobLinksSort('coverLetter')}
                            className="inline-flex items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100/80"
                            title="Sort by cover letter status (toggle: asc → desc → off)"
                          >
                            Cover Letter
                            <span className="text-[10px] font-bold">{sortArrowFor('coverLetter')}</span>
                          </button>
                        </th>
                        <th className="w-[20%] px-2 py-2.5 text-center">Export</th>
                        <th className="w-[10%] px-2 py-2.5 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {visibleRows.map((row, idx) => {
                        const needsJdQualityHighlight = rowNeedsJdQualityHighlight(row);
                        return (
                        <tr
                          key={row.id}
                          className={cn(
                            'hover:bg-slate-50/60',
                            needsJdQualityHighlight && 'bg-amber-50/90 hover:bg-amber-50',
                          )}
                          title={
                            needsJdQualityHighlight
                              ? 'JD parse status is not Parsed and quality is under 60%. Consider re-parsing.'
                              : undefined
                          }
                        >
                          <td className="px-3 py-2 align-top">
                            <input
                              type="checkbox"
                              className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                              checked={row.selected}
                              onChange={(e) => toggleRowSelection(row.id, e.target.checked)}
                            />
                          </td>
                          <td className="px-2 py-2 align-top text-slate-400 tabular-nums">
                            {jobLinksTableStartNumber + idx}
                          </td>
                          <td className="px-2 py-2 align-top" title={row.url}>
                            <div className="flex max-w-[260px] items-center gap-1.5 text-xs">
                              <input
                                type="url"
                                value={editingUrlRowId === row.id ? editingUrlValue : row.url}
                                onChange={(e) => {
                                  if (editingUrlRowId === row.id) setEditingUrlValue(e.target.value);
                                  else {
                                    setEditingUrlRowId(row.id);
                                    setEditingUrlValue(e.target.value);
                                  }
                                }}
                                onFocus={() => {
                                  setEditingUrlRowId(row.id);
                                  setEditingUrlValue(row.url);
                                }}
                                onBlur={() => {
                                  if (editingUrlRowId !== row.id) return;
                                  const v = editingUrlValue.trim();
                                  if (v && v !== row.url) updateRowUrl(row.id, v);
                                  setEditingUrlRowId(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                disabled={row.jdStatus === 'parsing'}
                                title={row.jdStatus === 'parsing' ? 'URL locked while this row is parsing' : undefined}
                                className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-slate-800 focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                                placeholder="https://..."
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const text =
                                    editingUrlRowId === row.id ? editingUrlValue : row.url;
                                  copyJobLinkToClipboard(row.id, text);
                                }}
                                disabled={
                                  !(editingUrlRowId === row.id ? editingUrlValue : row.url).trim()
                                }
                                className="flex-shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                                title="Copy job link"
                                aria-label="Copy job link"
                              >
                                {copiedJobLinkRowId === row.id ? (
                                  <Check className="h-3 w-3 text-emerald-600" aria-hidden />
                                ) : (
                                  <Copy className="h-3 w-3" aria-hidden />
                                )}
                              </button>
                              <a
                                href={row.url}
                                target="_blank"
                                rel="noreferrer"
                                className="flex-shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-600"
                                title="Open link"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </td>
                          <td
                            className="px-2 py-2 align-top"
                            title={
                              row.company || row.location
                                ? `${row.title ?? ''} | ${row.source ?? ''}${row.source && row.location ? ' • ' : ''}${row.location ?? ''}`
                                : row.title ?? undefined
                            }
                          >
                            <div className="max-w-[260px] text-xs">
                              <div
                                className="truncate font-medium text-slate-900"
                                title={row.title || undefined}
                              >
                                {row.title || '—'}
                              </div>
                              <div
                                className="truncate text-[11px] text-slate-500"
                                title={
                                  row.source || row.location
                                    ? `${row.source ?? ''}${row.source && row.location ? ' • ' : ''}${row.location ?? ''}`
                                    : undefined
                                }
                              >
                                {row.source || row.location ? (
                                  <>
                                    {row.source || '—'}
                                    {row.source && row.location ? ' • ' : ''}
                                    {row.location}
                                  </>
                                ) : (
                                  'Awaiting parse'
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-2 align-top text-[11px] text-slate-500">
                            {row.company || '—'}
                          </td>
                          <td className="px-2 py-2 align-top">
                            {row.jdStatus === 'parsed' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3" />
                                Parsed
                              </span>
                            )}
                            {row.jdStatus === 'closed' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                <Clock className="h-3 w-3" />
                                Closed
                              </span>
                            )}
                            {row.jdStatus === 'parsing' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Parsing…
                              </span>
                            )}
                            {row.jdStatus === 'error' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                <Clock className="h-3 w-3" />
                                Error
                              </span>
                            )}
                            {row.jdStatus === 'idle' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                                <Clock className="h-3 w-3" />
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top text-center text-[11px] text-slate-600">
                            {(() => {
                              const pct = computeJdQualityPercent(row);
                              return pct != null ? (
                                <span className="font-semibold tabular-nums text-slate-800">{pct}%</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-2 align-top text-[11px]">
                            <div>
                            <span
                              className={[
                                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold',
                                row.resumeStatus === 'generated'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : row.resumeStatus === 'in_progress'
                                    ? 'bg-sky-50 text-sky-700'
                                    : 'bg-slate-50 text-slate-600',
                              ].join(' ')}
                            >
                              {row.resumeStatus === 'generated'
                                ? 'Generated'
                                : row.resumeStatus === 'in_progress'
                                  ? (
                                    <>
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                      In progress
                                    </>
                                  )
                                  : 'Not started'}
                            </span>
                            {row.resumeStatus === 'generated' && row.tailoredBaseResumeId ? (
                              <div
                                className="mt-1 line-clamp-2 text-[10px] font-normal leading-snug text-slate-500"
                                title={
                                  resumes.find((x) => x.id === row.tailoredBaseResumeId)?.name ??
                                  undefined
                                }
                              >
                                Original resume:{' '}
                                <span className="font-medium text-slate-600">
                                  {resumes.find((x) => x.id === row.tailoredBaseResumeId)?.name ??
                                    'Unknown'}
                                </span>
                              </div>
                            ) : null}
                            </div>
                          </td>
                          <td className="px-2 py-2 align-top text-center text-[11px]">
                            {row.resumeStatus === 'in_progress' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-700">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Scoring
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                {typeof row.originalAtsScore === 'number' ? (
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                                    {row.originalAtsScore}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                                <span className="text-slate-300">→</span>
                                {typeof row.atsScore === 'number' ? (
                                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                                    {row.atsScore}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top text-[11px]">
                            <span
                              className={[
                                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold',
                                row.coverLetterStatus === 'generated'
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-slate-50 text-slate-600',
                              ].join(' ')}
                            >
                              {row.resumeStatus === 'in_progress' ? (
                                <>
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Generating
                                </>
                              ) : row.coverLetterStatus === 'generated'
                                ? 'Generated'
                                : 'Not started'}
                            </span>
                            {row.tailorError && row.resumeStatus !== 'in_progress' && (
                              <div className="mt-1 truncate text-[10px] text-red-600" title={row.tailorError}>
                                {row.tailorError}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top text-center">
                            <div className="items-center gap-1 text-[11px]">
                              <button
                                type="button"
                                disabled={!row.tailoredResume || !selectedResumeId || isTailoringInProgress}
                                onClick={() => {
                                  void downloadTailoredPdf(row);
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                              >
                                <Download className="h-3 w-3" />
                                Resume PDF
                              </button>
                              <button
                                type="button"
                                disabled={!row.tailoredResume || !selectedResumeId || isTailoringInProgress}
                                onClick={() => {
                                  void downloadTailoredDocx(row);
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                              >
                                <Download className="h-3 w-3" />
                                Resume DOCX
                              </button>
                              <button
                                type="button"
                                disabled={!row.coverLetter || isTailoringInProgress}
                                onClick={() => void downloadCoverLetterDocx(row)}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                              >
                                <Download className="h-3 w-3" />
                                Cover DOCX
                              </button>
                              <button
                                type="button"
                                disabled={!hasUsableJdContent(row) || isTailoringInProgress}
                                onClick={() =>
                                  downloadText(
                                    `${exportFolderNameForWorkspaceRow(row, rows, jobLinksTableStartNumber)}-job-description.txt`,
                                    toStructuredParsedJdText(row),
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                              >
                                <Download className="h-3 w-3" />
                                JD
                              </button>
                            </div>
                          </td>
                          <td className="px-2 py-2 align-top text-right">
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleReparseSingle(row.url)}
                                disabled={isTailoringInProgress || isParsing}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
                                title="Re-parse JD (fetch page + AI)"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFillHistorySingle(row.url)}
                                disabled={isTailoringInProgress || isParsing}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-50 text-amber-900 hover:bg-amber-100"
                                title="Load best JD from shared history (no AI)"
                              >
                                <History className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!selectedResumeId || !hasUsableJdContent(row) || isTailoringInProgress}
                                onClick={() => handleRegenerateSingle(row)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
                                title="Re-generate tailored resume & cover"
                              >
                                <Sparkles className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewRow(row)}
                                disabled={isTailoringInProgress || row.jdStatus === 'parsing'}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                title={
                                  row.jdStatus === 'parsing'
                                    ? 'JD details available after this row finishes parsing'
                                    : 'View JD details'
                                }
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLinkRow(row.id)}
                                disabled={row.resumeStatus === 'in_progress' || row.jdStatus === 'parsing'}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-40"
                                title="Delete this row"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4 px-4 pb-4 pt-3">
              <p className="text-[11px] leading-relaxed text-slate-600">
                <span className="font-semibold text-slate-800">History</span> —{' '}
                <span className="font-medium">Generation</span> lists past tailor runs (download ZIPs).{' '}
                <span className="font-medium">Parsed JD</span> is your saved job text cache; use it to see what was
                stored for tailoring.
              </p>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setHistorySubTab('generation')}
                  className={[
                    'rounded-md px-3 py-1.5 font-medium',
                    historySubTab === 'generation'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100',
                  ].join(' ')}
                >
                  Generation History
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('parsed')}
                  className={[
                    'rounded-md px-3 py-1.5 font-medium',
                    historySubTab === 'parsed'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100',
                  ].join(' ')}
                >
                  Parsed JD History
                </button>
              </div>

              {historySubTab === 'generation' ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-500">
                        {tailorHistoryTotal} generation records
                      </span>
                      <select
                        value={tailorHistoryWindowHours}
                        onChange={(e) => setTailorHistoryWindowHours(Number(e.target.value))}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                      >
                        <option value={0}>All time</option>
                        <option value={24}>Last 24h</option>
                        <option value={24 * 7}>Last 7 days</option>
                        <option value={24 * 30}>Last 30 days</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => sendSelectedGenerationHistoryToJobLinks()}
                        disabled={
                          selectedHistoryIds.size === 0 ||
                          !tailorHistoryRows.some((r) => selectedHistoryIds.has(r.id) && r.jobUrl)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        title="Send selected rows back to Job Links for reprocessing"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reprocess selected
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteSelectedTailorHistory()}
                        disabled={selectedHistoryIds.size === 0 || deletingTailorHistory}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        title="Delete selected history records"
                      >
                        {deletingTailorHistory ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Delete selected
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadSelectedHistoryAsZip()}
                        disabled={
                          selectedHistoryIds.size === 0 ||
                          downloadingSelectedHistory ||
                          !tailorHistoryRows.some(
                            (r) => selectedHistoryIds.has(r.id) && r.baseResumeId,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        title="Download selected rows as one ZIP (resume.pdf + resume.docx + cover letter + JD per row)"
                      >
                        {downloadingSelectedHistory ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        {downloadingSelectedHistory ? 'Preparing ZIP…' : 'Download selected'}
                      </button>
                    </div>
                  </div>
                  {historyZipProgress && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="border-b border-slate-100 bg-slate-50/90 px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-slate-800">
                          {historyZipProgress.phase === 'zip'
                            ? 'Compressing ZIP file…'
                            : `Adding folders to export — ${historyZipProgress.current} / ${historyZipProgress.total}`}
                        </p>
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-600" aria-hidden />
                      </div>
                      {historyZipSubStep && historyZipProgress.phase === 'folders' && (
                        <p className="mt-1 text-[11px] text-slate-600">{historyZipSubStep}</p>
                      )}
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        {historyZipProgress.phase === 'zip' ? (
                          <div className="h-full w-full animate-pulse rounded-full bg-slate-700" />
                        ) : (
                          <div
                            className="h-full rounded-full bg-slate-700 transition-[width] duration-300 ease-out"
                            style={{
                              width:
                                historyZipProgress.total > 0
                                  ? `${Math.min(
                                      100,
                                      (historyZipProgress.current / historyZipProgress.total) * 100,
                                    )}%`
                                  : '0%',
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )}
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="min-w-[1320px] table-fixed text-xs">
                      <thead className="bg-slate-50 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="w-8 px-2 py-2.5 text-center">
                            <input
                              type="checkbox"
                              ref={historySelectAllRef}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                              checked={
                                tailorHistoryRows.length > 0 &&
                                tailorHistoryRows.every((r) => selectedHistoryIds.has(r.id))
                              }
                              onChange={(e) => toggleSelectAllHistory(e.target.checked)}
                              aria-label="Select all rows"
                            />
                          </th>
                          <th className="w-8 px-2 py-2.5 text-center">#</th>
                          <th className="w-[20%] px-2 py-2.5 text-center">Job Link</th>
                          <th className="w-[14%] px-2 py-2.5 text-center">Original resume</th>
                          <th className="w-[10%] px-2 py-2.5 text-center">Status</th>
                          <th className="w-[8%] px-2 py-2.5 text-center">ATS</th>
                          <th className="w-[12%] px-2 py-2.5 text-center">Resume</th>
                          <th className="w-[12%] px-2 py-2.5 text-center">Cover Letter</th>
                          <th className="w-[14%] px-2 py-2.5 text-center">Created</th>
                          <th className="w-[14%] px-2 py-2.5 text-center">Error</th>
                          <th className="w-[10%] px-2 py-2.5 text-center">Download</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {!isTailorHistoryLoading && tailorHistoryRows.length === 0 && (
                          <tr>
                            <td colSpan={11} className="px-4 py-8 text-center text-xs text-slate-500">
                              No generation history yet.
                            </td>
                          </tr>
                        )}
                        {isTailorHistoryLoading && (
                          <tr>
                            <td colSpan={11} className="px-4 py-8 text-center text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Loading generation history…
                              </span>
                            </td>
                          </tr>
                        )}
                        {tailorHistoryRows.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50/60">
                            <td className="px-2 py-2 align-top text-center">
                              <input
                                type="checkbox"
                                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                                checked={selectedHistoryIds.has(row.id)}
                                onChange={() => toggleHistoryRowSelection(row.id)}
                                aria-label={`Select row ${idx + 1}`}
                              />
                            </td>
                            <td className="px-2 py-2 align-top text-center text-slate-400">
                              {(tailorHistoryPage - 1) * 15 + idx + 1}
                            </td>
                            <td className="px-2 py-2 align-top">
                              {row.jobUrl ? (
                                <a
                                  href={row.jobUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex max-w-[280px] items-center gap-1 text-slate-800 hover:text-slate-900"
                                >
                                  <span className="truncate">{displayUrl(row.jobUrl)}</span>
                                  <ExternalLink className="h-3 w-3 flex-shrink-0 text-slate-400" />
                                </a>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-2 py-2 align-top text-center">
                              <span
                                className="inline-block max-w-[200px] truncate text-slate-700"
                                title={row.baseResume?.name ?? undefined}
                              >
                                {row.baseResume?.name?.trim() || '—'}
                              </span>
                            </td>
                            <td className="px-2 py-2 align-top text-center">
                              <span
                                className={[
                                  'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                  row.status === 'SUCCESS'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-red-50 text-red-700',
                                ].join(' ')}
                              >
                                {row.status}
                              </span>
                            </td>
                            <td className="px-2 py-2 align-top text-center">
                              {typeof row.atsScore === 'number' ? row.atsScore : '—'}
                            </td>
                            <td className="px-2 py-2 align-top text-center">{row.hasResume ? 'Yes' : 'No'}</td>
                            <td className="px-2 py-2 align-top text-center">{row.hasCoverLetter ? 'Yes' : 'No'}</td>
                            <td className="px-2 py-2 align-top text-center">
                              {new Date(row.createdAt).toLocaleString()}
                            </td>
                            <td className="px-2 py-2 align-top text-center">
                              <span className="inline-block max-w-[220px] truncate" title={row.error ?? ''}>
                                {row.error ?? '—'}
                              </span>
                            </td>
                            <td className="px-2 py-2 align-top text-center">
                              {row.baseResumeId ? (
                                <div className="flex flex-col items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void downloadHistoryRow(row)}
                                    disabled={historyRowDownload?.rowId === row.id}
                                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                    title="Download resume PDF, DOCX, cover letter, and JD (or JD-only if tailored data is invalid)"
                                  >
                                    {historyRowDownload?.rowId === row.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Download className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  {historyRowDownload?.rowId === row.id && (
                                    <span
                                      className="max-w-[140px] truncate text-center text-[10px] leading-tight text-slate-500"
                                      title={historyRowDownload.step}
                                    >
                                      {historyRowDownload.step}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-end gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setTailorHistoryPage((p) => Math.max(1, p - 1))}
                      disabled={tailorHistoryPage <= 1 || isTailorHistoryLoading}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span className="text-slate-500">
                      Page {tailorHistoryPage} / {Math.max(1, tailorHistoryTotalPages)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setTailorHistoryPage((p) => Math.min(tailorHistoryTotalPages, p + 1))
                      }
                      disabled={tailorHistoryPage >= tailorHistoryTotalPages || isTailorHistoryLoading}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3 py-2">
                    <div className="inline-flex items-center gap-2">
                      <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs">
                        <Filter className="h-3.5 w-3.5 text-slate-400" />
                        <select
                          value={historyWindowHours}
                          onChange={(e) => setHistoryWindowHours(Number(e.target.value))}
                          className="bg-transparent text-xs outline-none"
                        >
                          <option value={0}>All time</option>
                          <option value={24}>Recent (24h)</option>
                          <option value={24 * 7}>Last 7 days</option>
                          <option value={24 * 30}>Last 30 days</option>
                        </select>
                      </div>
                      <span className="text-xs text-slate-500">
                        {historyTotal} cached parsed links
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => sendSelectedParsedHistoryToJobLinks()}
                        disabled={selectedParsedIds.size === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        title="Send selected rows back to Job Links for reprocessing"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reprocess selected
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteSelectedParsedHistory()}
                        disabled={selectedParsedIds.size === 0 || deletingParsedHistory}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        title="Delete selected parsed JD history"
                      >
                        {deletingParsedHistory ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Delete selected
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="min-w-[1200px] table-fixed text-xs">
                      <thead className="bg-slate-50 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="w-8 px-2 py-2.5 text-center">
                            <input
                              type="checkbox"
                              ref={parsedSelectAllRef}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                              checked={
                                historyRows.length > 0 &&
                                historyRows.every((r) => selectedParsedIds.has(r.id))
                              }
                              onChange={(e) => toggleSelectAllParsed(e.target.checked)}
                              aria-label="Select all rows"
                            />
                          </th>
                          <th className="w-8 px-2 py-2.5 text-center">#</th>
                          <th className="w-[22%] px-2 py-2.5 text-center">Job Link</th>
                          <th className="w-[18%] px-2 py-2.5 text-center">Role / Company</th>
                          <th className="w-[10%] px-2 py-2.5 text-center">Source</th>
                          <th className="w-[8%] px-2 py-2.5 text-center">Status</th>
                          <th className="w-[12%] px-2 py-2.5 text-center">Updated</th>
                          <th className="w-[15%] px-2 py-2.5 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {!isHistoryLoading && historyRows.length === 0 && (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">
                              No parsed history for the selected range.
                            </td>
                          </tr>
                        )}
                        {isHistoryLoading && (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Loading history…
                              </span>
                            </td>
                          </tr>
                        )}
                        {historyRows.map((row, idx) => {
                          const status = statusFromParsed(row).jdStatus;
                          return (
                            <tr key={row.id ?? `${row.url}-${idx}`} className="hover:bg-slate-50/60">
                              <td className="px-2 py-2 align-top text-center">
                                <input
                                  type="checkbox"
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                                  checked={selectedParsedIds.has(row.id)}
                                  onChange={() => toggleParsedHistorySelection(row.id)}
                                  aria-label={`Select row ${idx + 1}`}
                                />
                              </td>
                              <td className="px-2 py-2 align-top text-center text-slate-400">
                                {(historyPage - 1) * historyPageSize + idx + 1}
                              </td>
                              <td className="px-2 py-2 align-top">
                                <a
                                  href={row.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex max-w-[280px] items-center gap-1 text-slate-800 hover:text-slate-900"
                                >
                                  <span className="truncate">{displayUrl(row.url)}</span>
                                  <ExternalLink className="h-3 w-3 flex-shrink-0 text-slate-400" />
                                </a>
                              </td>
                              <td className="px-2 py-2 align-top">
                                <div className="max-w-[260px]">
                                  <div className="truncate font-medium text-slate-900">{row.title || '—'}</div>
                                  <div className="truncate text-[11px] text-slate-500">
                                    {row.company}
                                    {row.company && row.location ? ' • ' : ''}
                                    {row.location}
                                  </div>
                                </div>
                              </td>
                              <td className="px-2 py-2 align-top text-[11px] text-slate-500">
                                {sourceFromUrl(row.url)}
                              </td>
                              <td className="px-2 py-2 align-top">
                                {status === 'parsed' && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Parsed
                                  </span>
                                )}
                                {status === 'closed' && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                    <Clock className="h-3 w-3" />
                                    Closed
                                  </span>
                                )}
                                {status === 'error' && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                    <Clock className="h-3 w-3" />
                                    Error
                                  </span>
                                )}
                              </td>
                              <td className="px-2 py-2 align-top text-[11px] text-slate-500">
                                {formatHistoryTime(row.updatedAt)}
                              </td>
                              <td className="px-2 py-2 align-top">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRows((p) => [...p, ...buildNewJobLinkRows([row.url])]);
                                    applyParsedToRows([row]);
                                    void hydrateTailorResultsForUrls([row.url], selectedResumeId);
                                    setActiveTab('links');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-50"
                                >
                                  Use in Job Links
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-end gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                      disabled={historyPage <= 1 || isHistoryLoading}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span className="text-slate-500">
                      Page {historyPage} / {Math.max(1, historyTotalPages)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setHistoryPage((p) => Math.min(historyTotalPages, p + 1))}
                      disabled={historyPage >= historyTotalPages || isHistoryLoading}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <AlertModal
        open={reparseConfirmCount > 0}
        title="Re-parse selected links?"
        message={`${reparseConfirmCount} selected link(s) were parsed before. Do you want to parse them again?`}
        confirmLabel="Parse again"
        cancelLabel="Cancel"
        anchorRef={parseSelectedButtonRef}
        onConfirm={() => {
          setReparseConfirmCount(0);
          void parseJobs(selectedUrls, { forceReparse: true });
        }}
        onCancel={() => setReparseConfirmCount(0)}
      />

      <AlertModal
        open={tailorRegenerateConfirmCount > 0}
        title="Replace existing tailored results?"
        message={`${tailorRegenerateConfirmCount} selected row(s) already have tailored resumes or cover letters. Generate again to replace them?`}
        confirmLabel="Generate anyway"
        cancelLabel="Cancel"
        anchorRef={generateSelectedButtonRef}
        onConfirm={() => {
          setTailorRegenerateConfirmCount(0);
          const jobs = buildTailorJobsForSelection();
          if (!jobs || !selectedResumeId) return;
          void runTailorBatch({
            resumeId: selectedResumeId,
            customPrompt: tailorCustomPrompt.trim() || undefined,
            aiProvider: effectiveAiProvider,
            experienceUpdateCount: effectiveExperienceUpdateCount,
            jobs,
          });
        }}
        onCancel={() => setTailorRegenerateConfirmCount(0)}
      />

      {downloadIssuesDetail && downloadIssuesModalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-issues-title"
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="shrink-0 border-b border-slate-100 px-4 py-3">
              <h2 id="download-issues-title" className="text-base font-semibold text-slate-900">
                Download issues
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                The ZIP file was still saved. Review each row, regenerate if needed, then export again.
              </p>
            </div>
            <ul className="min-h-0 max-h-[min(60vh,28rem)] overflow-y-auto px-4 py-2 text-xs text-slate-700">
              {downloadIssuesDetail.source === 'job-links'
                ? downloadIssuesDetail.rows.map((row) => (
                    <li key={row.rowId} className="border-b border-slate-100 py-2.5 last:border-0">
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all font-medium text-indigo-700 hover:underline"
                      >
                        {row.url}
                      </a>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-slate-600">
                        {row.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </li>
                  ))
                : downloadIssuesDetail.rows.map((row) => (
                    <li key={row.historyId} className="border-b border-slate-100 py-2.5 last:border-0">
                      {row.jobUrl !== '—' &&
                      (row.jobUrl.startsWith('http://') || row.jobUrl.startsWith('https://')) ? (
                        <a
                          href={row.jobUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="break-all font-medium text-indigo-700 hover:underline"
                        >
                          {row.jobUrl}
                        </a>
                      ) : (
                        <span className="break-all font-medium text-slate-700">{row.jobUrl}</span>
                      )}
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-slate-600">
                        {row.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </li>
                  ))}
            </ul>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => setDownloadIssuesModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              {downloadIssuesDetail.source === 'job-links' ? (
                <button
                  type="button"
                  onClick={() => selectOnlyJobLinkDownloadIssueRows()}
                  className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Select only these rows
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => selectOnlyHistoryDownloadIssueRows()}
                  className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Select only these rows
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showTailorLimitAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Cannot start tailoring</h2>
            <p className="mt-1 text-sm text-slate-500">
              {usageSummary?.remaining.tailor === 0
                ? "You've reached your daily tailor limit. Try again tomorrow or upgrade your plan."
                : "You don't have enough balance to tailor. Top up your wallet to continue."}
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTailorLimitAlert(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <Link
                href={usageSummary?.remaining.tailor === 0 ? '/plans' : '/topup'}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
                onClick={(e) => {
                  const href = usageSummary?.remaining.tailor === 0 ? '/plans' : '/topup';
                  if (!isParsing) {
                    setShowTailorLimitAlert(false);
                    return;
                  }
                  e.preventDefault();
                  if (typeof window !== 'undefined' && window.confirm(JD_PARSE_LEAVE_MESSAGE)) {
                    setShowTailorLimitAlert(false);
                    router.push(href);
                  }
                }}
              >
                {usageSummary?.remaining.tailor === 0 ? 'View plans' : 'Top up'}
              </Link>
            </div>
          </div>
        </div>
      )}

      {previewRow && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="max-h-[90vh] w-full max-w-4xl rounded-2xl border border-slate-200 bg-white shadow-xl flex flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 shrink-0">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold text-slate-900">
                  {String(jdEditModal.title ?? '').trim() || previewRow.title || 'Job description'}
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Paste the full posting below (used for tailoring). Empty fields above are filled from that
                  text when you save (and while you type).
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const jobUrl = String(previewRow?.url ?? '').trim();
                      if (!jobUrl) {
                        setGlobalError(
                          'Cannot save: this job is missing a URL. Add a job link first.',
                        );
                        return;
                      }
                      const body = String(jdEditModal.jdBodyText ?? '').trim();
                      let extracted: ExtractedJdFromPlainText = {};
                      if (body.length >= 40) {
                        try {
                          extracted = extractStructuredFieldsFromJdPlainText(body);
                        } catch {
                          extracted = {};
                        }
                      }
                      let merged = jdEditModal;
                      try {
                        merged = mergeExtractedIntoJdForm(jdEditModal, extracted);
                      } catch {
                        merged = jdEditModal;
                      }
                      const { jobType, workModel } = normalizeJobPicklists(
                        merged.jobType,
                        merged.workModel,
                      );
                      const edited: ParsedJob = {
                        url: jobUrl,
                        title: String(merged.title ?? '').trim() || undefined,
                        company: String(merged.company ?? '').trim() || undefined,
                        location: String(merged.location ?? '').trim() || undefined,
                        source: String(merged.source ?? '').trim() || undefined,
                        salaryText: String(merged.salaryText ?? '').trim() || undefined,
                        jobType,
                        workModel,
                        closed: Boolean(merged.closed),
                        confidence: previewRow.confidence,
                        descriptionText: body || undefined,
                        requirementsText: undefined,
                        responsibilitiesText: undefined,
                        skillsText: undefined,
                        benefitsText: undefined,
                      };
                      applyParsedToRows([edited]);
                      setHistoryRows((prev) =>
                        prev.map((r) => (r.url === edited.url ? { ...r, ...edited } : r)),
                      );
                      if (accessToken) {
                        void fetch(`${apiUrl}/api/jobs/history/save`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${accessToken}`,
                          },
                          body: JSON.stringify({ job: edited }),
                        });
                      }
                      setPreviewRow(null);
                    } catch (err) {
                      console.error('Save JD modal failed', err);
                      setGlobalError(
                        err instanceof Error
                          ? err.message
                          : 'Could not save job description. Please try again.',
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Save and close
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRow(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-xs text-slate-700">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600">Title</span>
                  <input
                    type="text"
                    value={jdEditModal.title}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, title: e.target.value }))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300"
                    placeholder="Senior AI Engineer"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600">Company</span>
                  <input
                    type="text"
                    value={jdEditModal.company}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, company: e.target.value }))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300"
                    placeholder="Acme Inc"
                  />
                </label>
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">Location</span>
                  <input
                    type="text"
                    value={jdEditModal.location}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, location: e.target.value }))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300"
                    placeholder="Fully Remote (US only)"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600">Source</span>
                  <input
                    type="text"
                    value={jdEditModal.source}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, source: e.target.value }))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300"
                    placeholder="aplitrak.com"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600">Salary</span>
                  <input
                    type="text"
                    value={jdEditModal.salaryText}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, salaryText: e.target.value }))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300"
                    placeholder="$75–95/hr W2"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600">Job type</span>
                  <select
                    value={jdEditModal.jobType}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, jobType: e.target.value }))}
                    className={cn(
                      selectBase,
                      'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800',
                    )}
                  >
                    <option value="">Select…</option>
                    <option value="full_time">Full time</option>
                    <option value="part_time">Part time</option>
                    <option value="contract">Contract</option>
                    <option value="internship">Internship</option>
                    <option value="temporary">Temporary</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600">Work model</span>
                  <select
                    value={jdEditModal.workModel}
                    onChange={(e) => setJdEditModal((m) => ({ ...m, workModel: e.target.value }))}
                    className={cn(
                      selectBase,
                      'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800',
                    )}
                  >
                    <option value="">Select…</option>
                    <option value="onsite">On-site</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="remote">Remote</option>
                  </select>
                </label>
                <div className="flex items-center gap-2 sm:col-span-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={jdEditModal.closed}
                      onChange={(e) =>
                        setJdEditModal((m) => ({ ...m, closed: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-slate-800 focus:ring-slate-400"
                    />
                    <span className="text-[11px] font-medium text-slate-700">Closed listing</span>
                  </label>
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    Full job description (for tailoring)
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Paste the complete JD — saved for tailoring. Empty fields above auto-fill from the text
                    (best effort).
                  </span>
                </div>
                <textarea
                  value={jdEditModal.jdBodyText}
                  onChange={(e) => setJdEditModal((m) => ({ ...m, jdBodyText: e.target.value }))}
                  spellCheck
                  className="min-h-[min(42vh,22rem)] w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-300"
                  placeholder="Paste the full job posting, requirements, responsibilities, etc."
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                <a
                  href={previewRow.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  <ExternalLink className="h-3 w-3" />
                  Open original job link
                </a>
                {(() => {
                  const { jobType, workModel } = normalizeJobPicklists(
                    jdEditModal.jobType,
                    jdEditModal.workModel,
                  );
                  const liveRow = {
                    ...previewRow,
                    title: jdEditModal.title,
                    company: jdEditModal.company,
                    location: jdEditModal.location,
                    source: jdEditModal.source,
                    salaryText: jdEditModal.salaryText,
                    jobType,
                    workModel,
                    closed: jdEditModal.closed,
                    confidence: previewRow.confidence,
                    descriptionText: String(jdEditModal.jdBodyText ?? '').trim() || undefined,
                    requirementsText: undefined,
                    responsibilitiesText: undefined,
                    skillsText: undefined,
                    benefitsText: undefined,
                  };
                  const pct = computeJdQualityPercent(liveRow);
                  return pct != null ? (
                    <span
                      className="text-slate-600"
                      title="~50% structured fields + body present; ~50% body length"
                    >
                      Parsing quality:{' '}
                      <strong className="tabular-nums text-slate-800">{pct}%</strong>
                    </span>
                  ) : null;
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

