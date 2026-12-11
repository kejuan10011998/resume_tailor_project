'use client';

import React, { forwardRef, startTransition, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { API_URL, getApiHeaders } from '@/lib/api';
import { PDF_FONT_GROUPS } from '@/lib/pdfFonts';
import {
  LayoutConfig,
  ResumeDocument,
  SectionConfig,
  SectionType,
  TemplateSchema,
  TemplateStyle,
} from '@/components/editor/types';
import { htmlToPdfSegments, htmlToPdfBlocks } from '@/lib/pdfSegments';
import { ResumePreview } from '@/components/renderer/ResumePreview';
import { ResumePdfPreview, ResumePdfDocument } from '@/components/renderer/ResumePdfPreview';

const MemoizedResumePdfPreview = React.memo(ResumePdfPreview);
import { pdf } from '@react-pdf/renderer';
import { RichTextEditor } from '@/components/form/RichTextEditor';
import { TextareaWithTabs } from '@/components/form/TextareaWithTabs';
import { normalizeDescriptionHtmlForStorage } from '@/lib/normalizeDescriptionHtml';
import { summaryToDisplayHtml } from '@/lib/summaryHtml';
import { defaultSectionIconForType, SECTION_ICON_IDS, type SectionIconId } from '@/lib/sectionIcons';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Award,
  BookOpen,
  Briefcase,
  Building2,
  Code2,
  Eye,
  FileText,
  FlaskConical,
  Folder,
  Globe,
  GraduationCap,
  Languages,
  Lightbulb,
  Mail,
  MapPin,
  Paintbrush,
  Phone,
  Plus,
  Rocket,
  Save,
  EyeOff,
  Star,
  Trash2,
  User,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';

const SECTION_ICON_LUCIDE: Record<SectionIconId, LucideIcon> = {
  user: User,
  briefcase: Briefcase,
  book: BookOpen,
  graduation: GraduationCap,
  star: Star,
  code: Code2,
  wrench: Wrench,
  folder: Folder,
  award: Award,
  mail: Mail,
  phone: Phone,
  globe: Globe,
  'file-text': FileText,
  lightbulb: Lightbulb,
  building: Building2,
  languages: Languages,
  flask: FlaskConical,
  rocket: Rocket,
};

type ResumeRecord = {
  id: string;
  templateId: string;
  name?: string | null;
  templateName?: string;
  schema: any;
  document: any | null;
};

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(16).slice(2)}-${Date.now()}`;
}

const DEFAULT_SECTIONS: SectionConfig[] = [
  { id: 'header', type: 'header', label: 'Personal Details', order: 0, visible: true, icon: 'user' },
  { id: 'summary', type: 'summary', label: 'Profile', order: 1, visible: true, icon: 'file-text' },
  { id: 'experience', type: 'experience', label: 'Professional Experience', order: 2, visible: true, icon: 'briefcase' },
  { id: 'education', type: 'education', label: 'Education', order: 3, visible: true, icon: 'graduation' },
  { id: 'skills', type: 'skills', label: 'Skills', order: 4, visible: true, icon: 'code' },
];

/** When Design enables section icons, fill missing per-section icons with type defaults. */
function withDefaultSectionIcons(sections: SectionConfig[]): SectionConfig[] {
  return sections.map((s) =>
    s.icon ? s : { ...s, icon: defaultSectionIconForType(s.type) },
  );
}

const DEFAULT_STYLE: TemplateStyle = {
  fontFamilyHeader: 'Helvetica',
  fontFamilyContent: 'Helvetica',
  fontSize: 11,
  primaryColor: '#2563eb',
  secondaryColor: '#0f172a',
  backgroundColor: '#ffffff',
  spacing: 8,
  layout: 'single-column',
  lineHeight: 1.4,
  headerAlign: 'left',
  headerNameSize: 'l',
  headerNameBold: true,
  headerTitleSize: 'm',
  headerTitlePosition: 'below',
  headerTitleStyle: 'normal',
  headerContactLayout: 'single-line',
  headerContactSeparator: 'bullet',
  headerContactIconStyle: 'outlined-circle',
  sectionHeadingSize: 'm',
  sectionHeadingCase: 'uppercase',
  sectionHeadingAlign: 'left',
  sectionHeadingStyle: 'plain',
  sectionHeadingBoxWidth: 'wrap',
  educationTitleOrder: 'degree-school',
  sectionIconMode: 'outline',
  entryLayout: 'stacked',
  entryTitleSize: 'm',
  entrySubtitleStyle: 'normal',
  entrySubtitlePlacement: 'same-line',
  indentDescription: false,
  skillLayout: 'normal',
};

const DEFAULT_LAYOUT: LayoutConfig = {
  pageMargin: 32,
  columnGap: 24,
  leftColumnWidthPct: 62,
};

const PX_TO_MM = 0.264583;

function SpacingRow({
  label,
  value,
  displayValue,
  min,
  max,
  step,
  onDecrement,
  onIncrement,
  onChange,
}: {
  label: string;
  value: number;
  displayValue: string;
  min: number;
  max: number;
  step: number;
  onDecrement: () => void;
  onIncrement: () => void;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-700">{label}</span>
        <span className="text-xs tabular-nums text-slate-600">{displayValue}</span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onDecrement}
          disabled={value <= min}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-white"
        >
          −
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-2 flex-1 cursor-pointer appearance-none rounded-full bg-slate-200 accent-indigo-600 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-indigo-600 [&::-webkit-slider-thumb]:shadow-sm"
        />
        <button
          type="button"
          onClick={onIncrement}
          disabled={value >= max}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-white"
        >
          +
        </button>
      </div>
    </div>
  );
}

function applySectionLabelConventions(sections: SectionConfig[]): SectionConfig[] {
  return sections.map((s) => {
    if (s.type === 'header' && (!s.label || s.label === 'Header')) {
      return { ...s, label: 'Personal Details' };
    }
    if (s.type === 'summary' && (!s.label || s.label === 'Summary')) {
      return { ...s, label: 'Profile' };
    }
    if (s.type === 'experience' && (!s.label || s.label === 'Experience')) {
      return { ...s, label: 'Professional Experience' };
    }
    return s;
  });
}

function defaultDocument(
  session?: { user?: { name?: string | null; email?: string | null } }
): ResumeDocument {
  return {
    header: {
      fullName: session?.user?.name ?? 'Alex Johnson',
      headline: 'Product Manager',
      email: session?.user?.email ?? 'alex@example.com',
      phone: '(415) 555-0101',
      location: 'San Francisco, CA',
      links: ['linkedin.com/in/alex', 'github.com/alex'],
    },
    summary:
      'Product manager with 7+ years building B2B SaaS. Strong in execution, stakeholder alignment, and data-driven iteration.',
    experience: [
      {
        id: uid('exp'),
        role: 'Senior Product Manager',
        company: 'Acme',
        location: 'Remote',
        start: '2021',
        end: 'Present',
      },
    ],
    education: [
      {
        id: uid('edu'),
        school: 'State University',
        degree: 'B.S. Computer Science',
        start: '2014',
        end: '2018',
        location: 'San Francisco, CA',
      },
    ],
  };
}

function normalizeSchema(schema: any, session?: any): TemplateSchema {
  const baseSections: SectionConfig[] = Array.isArray(schema?.sections) ? schema.sections : DEFAULT_SECTIONS;
  let sections = applySectionLabelConventions(baseSections);
  const style: TemplateStyle = schema?.style ? { ...DEFAULT_STYLE, ...schema.style } : DEFAULT_STYLE;
  const layoutConfig: Partial<LayoutConfig> = schema?.layoutConfig ?? {};
  const document: ResumeDocument = schema?.document ?? defaultDocument(session);
  // Design Icons Outline/Filled → ensure each section has a drawable icon
  if ((style.sectionIconMode ?? 'outline') !== 'none') {
    sections = withDefaultSectionIcons(sections);
  }
  return { sections, style, layoutConfig, document };
}

const DEFAULT_TEMPLATE_ID = 'builtin-modern';
const TAILOR_USER_PROMPT_MAX = 5000;

export type FlowcvEditorRef = { saveAndLeave: () => Promise<void> };

const FlowcvEditor = forwardRef<
  FlowcvEditorRef,
  {
    templateId?: string;
    resumeId?: string | null;
    onDirtyChange?: (dirty: boolean) => void;
  }
>(function FlowcvEditor({ templateId: templateIdProp, resumeId, onDirtyChange }, ref) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;

  const isDraft = resumeId === null;
  const effectiveId = resumeId !== undefined ? (resumeId ?? '') : (templateIdProp ?? '');

  const tab = (searchParams.get('tab') as 'content' | 'design' | null) ?? 'content';

  const [loading, setLoading] = useState(!isDraft);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const [templateName, setTemplateName] = useState(isDraft ? 'Untitled resume' : '');
  /** Shown only for new resumes; sent on first POST /resumes as `tailorUserPrompt`. */
  const [draftTailorUserPrompt, setDraftTailorUserPrompt] = useState('');
  const [iconMenuOpen, setIconMenuOpen] = useState(false);
  const [schema, setSchema] = useState<TemplateSchema>({
    sections: DEFAULT_SECTIONS,
    style: DEFAULT_STYLE,
    layoutConfig: DEFAULT_LAYOUT,
    document: defaultDocument(session ?? undefined),
  });

  const [schemaForPdfPreview, setSchemaForPdfPreview] = useState<TemplateSchema>(() => ({
    sections: DEFAULT_SECTIONS,
    style: DEFAULT_STYLE,
    layoutConfig: DEFAULT_LAYOUT,
    document: defaultDocument(session ?? undefined),
  }));

  const lastSavedRef = useRef<string>('');
  const dirtyRef = useRef(false);
  const latestSchemaRef = useRef<TemplateSchema>(schema);
  const previewDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  latestSchemaRef.current = schema;

  const orderedSections = useMemo(
    () => [...schema.sections].sort((a, b) => a.order - b.order),
    [schema.sections]
  );

  const defaultDocForPreview = useMemo(
    () => defaultDocument(session ?? undefined),
    [session]
  );
  const previewDocument = schemaForPdfPreview.document ?? defaultDocForPreview;

  const [selectedSectionId, setSelectedSectionId] = useState<string>('header');
  const selectedSection = orderedSections.find((s) => s.id === selectedSectionId) ?? orderedSections[0];

  function setDirty(dirty: boolean) {
    if (dirtyRef.current !== dirty) {
      dirtyRef.current = dirty;
      onDirtyChange?.(dirty);
    }
  }

  useEffect(() => {
    if (isDraft) {
      lastSavedRef.current = JSON.stringify({ name: templateName, schema });
    } else {
      setDirty(false);
    }
  }, [isDraft]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!accessToken || isDraft || !effectiveId) return;
      setLoading(true);
      setError('');
      setStatus('');
      try {
        const res = await fetch(`${API_URL}/api/resumes/${effectiveId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        const data: ResumeRecord = await res.json();
        if (!res.ok) throw new Error((data as any)?.error || 'Failed to load resume');
        const next = normalizeSchema((data as any).schema, session);
        if (!cancelled) {
          const nextSchema = {
            ...next,
            document: (data as any).document ?? next.document,
          };
          setTemplateName((data as any).name ?? 'Untitled resume');
          setSchema(nextSchema);
          setSchemaForPdfPreview(nextSchema);
          setSelectedSectionId(next.sections.sort((a, b) => a.order - b.order)[0]?.id ?? 'header');
          lastSavedRef.current = JSON.stringify({ name: (data as any).name, schema: next });
          setDirty(false);
        }
      } catch (e: any) {
        if (!cancelled) {
          setStatus('');
          setError(e?.message || 'Failed to load resume');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [accessToken, effectiveId, isDraft, session]);

  const PDF_PREVIEW_DEBOUNCE_MS = 400;
  useEffect(() => {
    if (previewDebounceRef.current) clearTimeout(previewDebounceRef.current);
    previewDebounceRef.current = setTimeout(() => {
      previewDebounceRef.current = null;
      const next = latestSchemaRef.current;
      startTransition(() => setSchemaForPdfPreview(next));
    }, PDF_PREVIEW_DEBOUNCE_MS);
    return () => {
      if (previewDebounceRef.current) {
        clearTimeout(previewDebounceRef.current);
        previewDebounceRef.current = null;
      }
    };
  }, [schema]);

  useEffect(() => {
    if (loading) return;
    const current = JSON.stringify({ name: templateName, schema });
    if (lastSavedRef.current && current !== lastSavedRef.current) setDirty(true);
  }, [templateName, schema, isDraft, loading]);

  function setSection(id: string, patch: Partial<SectionConfig>) {
    setSchema((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  }

  function updateDocument(patch: Partial<ResumeDocument>) {
    setSchema((prev) => ({
      ...prev,
      document: {
        ...(prev.document ?? defaultDocument(session ?? undefined)),
        ...patch,
      },
    }));
  }

  function updateHeader(patch: Partial<ResumeDocument['header']>) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          header: { ...doc.header, ...patch },
        },
      };
    });
  }

  function addExperience() {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          experience: [
            ...doc.experience,
            {
              id: uid('exp'),
              role: 'Role',
              company: 'Company',
              start: '2024',
              end: 'Present',
            },
          ],
        },
      };
    });
  }

  function updateExperience(id: string, patch: Partial<ResumeDocument['experience'][number]>) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          experience: doc.experience.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        },
      };
    });
  }

  function removeExperience(id: string) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: { ...doc, experience: doc.experience.filter((e) => e.id !== id) },
      };
    });
  }

  function addEducation() {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          education: [
            ...doc.education,
            { id: uid('edu'), school: 'School', degree: 'Degree', start: '2020', end: '2024' },
          ],
        },
      };
    });
  }

  function addCustomEntry(sectionId: string) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      const section = prev.sections.find((s) => s.id === sectionId);
      const kind: 'normal' | 'skill' = section?.fieldKey === 'skill' ? 'skill' : 'normal';
      const entry = {
        id: uid('custom'),
        sectionId,
        kind,
        title: '',
      };
      return {
        ...prev,
        document: {
          ...doc,
          customSections: [...(doc.customSections ?? []), entry],
        },
      };
    });
  }

  function updateCustomEntry(
    id: string,
    patch: Partial<NonNullable<ResumeDocument['customSections']>[number]>
  ) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          customSections: (doc.customSections ?? []).map((e) =>
            e.id === id ? { ...e, ...patch } : e
          ),
        },
      };
    });
  }

  function removeCustomEntry(id: string) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          customSections: (doc.customSections ?? []).filter((e) => e.id !== id),
        },
      };
    });
  }

  function removeSection(id: string) {
    setSchema((prev) => {
      const nextSections = prev.sections.filter((s) => s.id !== id);
      const removed = prev.sections.find((s) => s.id === id);
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        sections: nextSections,
        document:
          removed?.type === 'custom'
            ? {
                ...doc,
                customSections: (doc.customSections ?? []).filter(
                  (e) => e.sectionId !== id
                ),
              }
            : doc,
      };
    });
    setSelectedSectionId((current) => {
      if (current !== id) return current;
      const remaining = schema.sections.filter((s) => s.id !== id);
      return remaining[0]?.id ?? 'header';
    });
  }

  function updateEducation(id: string, patch: Partial<ResumeDocument['education'][number]>) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: {
          ...doc,
          education: doc.education.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        },
      };
    });
  }

  function removeEducation(id: string) {
    setSchema((prev) => {
      const doc = prev.document ?? defaultDocument(session ?? undefined);
      return {
        ...prev,
        document: { ...doc, education: doc.education.filter((e) => e.id !== id) },
      };
    });
  }

  function buildDescriptionPdfSegments(doc: ResumeDocument | undefined): TemplateSchema['descriptionPdfSegments'] {
    const out: NonNullable<TemplateSchema['descriptionPdfSegments']> = {};
    if (!doc) return out;
    doc.experience?.forEach((e) => {
      if (e.descriptionHtml) out[e.id] = htmlToPdfSegments(e.descriptionHtml!);
    });
    doc.skillEntries?.forEach((e) => {
      if (e.descriptionHtml) out[e.id] = htmlToPdfSegments(e.descriptionHtml!);
    });
    doc.customSections?.forEach((e) => {
      if (e.descriptionHtml) out[e.id] = htmlToPdfSegments(e.descriptionHtml!);
    });
    return out;
  }

  function buildDescriptionPdfBlocks(doc: ResumeDocument | undefined): TemplateSchema['descriptionPdfBlocks'] {
    const out: NonNullable<TemplateSchema['descriptionPdfBlocks']> = {};
    if (!doc) return out;
    doc.experience?.forEach((e) => {
      if (e.descriptionHtml) out[e.id] = htmlToPdfBlocks(e.descriptionHtml!);
    });
    doc.skillEntries?.forEach((e) => {
      if (e.descriptionHtml) out[e.id] = htmlToPdfBlocks(e.descriptionHtml!);
    });
    doc.customSections?.forEach((e) => {
      if (e.descriptionHtml) out[e.id] = htmlToPdfBlocks(e.descriptionHtml!);
    });
    return out;
  }

  async function save(): Promise<boolean> {
    if (!accessToken) return false;
    const schemaToSave: TemplateSchema = {
      ...schema,
      descriptionPdfSegments: buildDescriptionPdfSegments(schema.document),
      descriptionPdfBlocks: buildDescriptionPdfBlocks(schema.document),
    };
    if (isDraft) {
      setSaving(true);
      setError('');
      setStatus('');
      try {
        const promptTrim = draftTailorUserPrompt.trim().slice(0, TAILOR_USER_PROMPT_MAX);
        const createRes = await fetch(`${API_URL}/api/resumes`, {
          method: 'POST',
          headers: getApiHeaders(accessToken),
          body: JSON.stringify({
            templateId: DEFAULT_TEMPLATE_ID,
            name: templateName.trim() || 'Untitled resume',
            ...(promptTrim.length ? { tailorUserPrompt: promptTrim } : {}),
          }),
        });
        const createData = (await createRes.json().catch(() => ({}))) as { id?: string; error?: string };
        if (!createRes.ok) throw new Error(createData?.error || 'Failed to create resume');
        const newId = createData.id;
        if (!newId) throw new Error('Failed to create resume');
        const patchRes = await fetch(`${API_URL}/api/resumes/${newId}`, {
          method: 'PATCH',
          headers: getApiHeaders(accessToken),
          body: JSON.stringify({
            name: templateName,
            schema: schemaToSave,
            document: schema.document,
          }),
        });
        if (!patchRes.ok) {
          const patchData = await patchRes.json().catch(() => ({}));
          throw new Error((patchData as any)?.error || 'Failed to save content');
        }
        setStatus('Resume saved successfully.');
        lastSavedRef.current = JSON.stringify({ name: templateName, schema: schemaToSave });
        setSchema(schemaToSave);
        setDirty(false);
        router.replace(`/resumes/${newId}`);
        return true;
      } catch (e: any) {
        setStatus('');
        setError(e?.message || 'Failed to save resume');
        return false;
      } finally {
        setSaving(false);
      }
    }
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const res = await fetch(`${API_URL}/api/resumes/${effectiveId}`, {
        method: 'PATCH',
        headers: getApiHeaders(accessToken),
        body: JSON.stringify({
          name: templateName,
          schema: schemaToSave,
          document: schema.document,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to save resume');
      setStatus('Resume saved successfully.');
      lastSavedRef.current = JSON.stringify({ name: templateName, schema: schemaToSave });
      setSchema(schemaToSave);
      setDirty(false);
      return true;
    } catch (e: any) {
      setStatus('');
      setError(e?.message || 'Failed to save resume');
      return false;
    } finally {
      setSaving(false);
    }
  }

  const saveRef = useRef(save);
  saveRef.current = save;

  const saveAndLeave = async () => {
    const ok = await saveRef.current();
    if (ok) router.push('/resumes');
  };

  useImperativeHandle(ref, () => ({ saveAndLeave }), []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  async function del() {
    if (!accessToken || isDraft) return;
    if (!confirm('Delete this resume? This cannot be undone.')) return;
    setDeleting(true);
    setError('');
    setStatus('');
    try {
      const res = await fetch(`${API_URL}/api/resumes/${effectiveId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || 'Failed to delete resume');
      }
      window.location.href = '/resumes';
    } catch (e: any) {
      setStatus('');
      setError(e?.message || 'Failed to delete resume');
    } finally {
      setDeleting(false);
    }
  }

  async function download(kind: 'pdf' | 'docx') {
    if (!accessToken || isDraft) return;
    try {
      if (kind === 'pdf') {
        // Use react-pdf so the downloaded PDF matches the preview 100% (padding, spacing, styles)
        const doc = schema.document ?? defaultDocument(session ?? undefined);
        const blob = await pdf(
          <ResumePdfDocument schema={schema} document={doc} />
        ).toBlob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `resume-${effectiveId}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        return;
      }
      const res = await fetch(`${API_URL}/api/resumes/${effectiveId}/${kind}`, {
        headers: getApiHeaders(accessToken),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error || `Failed to download ${kind.toUpperCase()}`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resume-${effectiveId}.${kind}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError(`Failed to download ${kind.toUpperCase()}`);
    }
  }

  function setTab(next: 'content' | 'design') {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    router.replace(url.pathname + url.search);
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-sm text-slate-600">Loading editor…</div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-6">
      <div className="grid grid-cols-12 gap-6 items-start">
        {/* Left: section navigator */}
        <aside className="col-span-12 xl:col-span-3 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">Resume name</div>
            <input
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
            />

            {isDraft && (
              <details className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-medium text-slate-700">
                  Optional tailoring preferences (Generate page)
                </summary>
                <p className="mt-2 text-[11px] leading-snug text-slate-500">
                  Stored with this resume and applied when you tailor on Generate. Sanitized on save.
                </p>
                <textarea
                  value={draftTailorUserPrompt}
                  onChange={(e) =>
                    setDraftTailorUserPrompt(e.target.value.slice(0, TAILOR_USER_PROMPT_MAX))
                  }
                  rows={4}
                  maxLength={TAILOR_USER_PROMPT_MAX}
                  placeholder="e.g. tone, emphasis, or role focus for the tailoring model."
                  className="mt-2 w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200"
                />
                <div className="mt-1 text-right text-[10px] text-slate-400">
                  {draftTailorUserPrompt.length}/{TAILOR_USER_PROMPT_MAX}
                </div>
              </details>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                onClick={save}
                disabled={saving}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save'}
              </button>
              {!isDraft && (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    onClick={() => download('pdf')}
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    onClick={() => download('docx')}
                  >
                    DOCX
                  </button>
                  <button
                    onClick={del}
                    disabled={deleting}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    aria-label="Delete"
                    title="Delete"
                  >
                    <Trash2 className="h-4 w-4 text-slate-600" />
                  </button>
                </>
              )}
            </div>

            {status && (
              <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {status}
              </div>
            )}

            {error && (
              <div className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-sm font-semibold">Sections</div>
            <div className="mt-3 space-y-1">
              {orderedSections.map((s) => (
                <SectionRow
                  key={s.id}
                  section={s}
                  active={s.id === selectedSectionId}
                  onSelect={() => setSelectedSectionId(s.id)}
                  onToggleVisible={() => setSection(s.id, { visible: !s.visible })}
                  onDelete={() => removeSection(s.id)}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setSchema((prev) => ({
                  ...prev,
                  sections: [
                    ...prev.sections,
                    {
                      id: uid('custom-section'),
                      type: 'custom',
                      label: 'Custom',
                      order: prev.sections.length + 1,
                      visible: true,
                    },
                  ],
                }))
              }
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white"
            >
              <Plus className="h-4 w-4" />
              Add custom section
            </button>
          </div>
        </aside>

        {/* Middle: section editor (tabs) */}
        <section className="col-span-12 xl:col-span-4 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setTab('content')}
                className={[
                  'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium border',
                  tab === 'content'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                ].join(' ')}
              >
                <FileText className="h-4 w-4" />
                Content
              </button>
              <button
                onClick={() => setTab('design')}
                className={[
                  'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium border',
                  tab === 'design'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                ].join(' ')}
              >
                <Paintbrush className="h-4 w-4" />
                Design
              </button>
              <div className="ml-auto inline-flex items-center gap-2 text-xs text-slate-500">
                <Eye className="h-4 w-4" />
                Live preview
              </div>
            </div>
          </div>

          <div className="flex max-h-[calc(100vh-10rem)] flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex shrink-0 items-center justify-between text-sm font-semibold relative">
              <div>
                {tab === 'content' ? (
                  <>
                    Edit content •{' '}
                    <span className="text-slate-500">{selectedSection?.label}</span>
                  </>
                ) : (
                  'Design settings'
                )}
              </div>
              {tab === 'content' && selectedSection ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Icon</span>
                  <button
                    type="button"
                    onClick={() => setIconMenuOpen((v) => !v)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-white"
                    aria-label="Choose section icon"
                  >
                    {selectedSection.icon && SECTION_ICON_LUCIDE[selectedSection.icon as SectionIconId] ? (
                      (() => {
                        const Icon = SECTION_ICON_LUCIDE[selectedSection.icon as SectionIconId];
                        return <Icon className="h-4 w-4" strokeWidth={2} />;
                      })()
                    ) : (
                      <Plus className="h-4 w-4 text-slate-400" strokeWidth={2} />
                    )}
                  </button>
                  {iconMenuOpen && (
                    <div className="absolute right-0 top-10 z-20 w-64 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
                      <div className="mb-2 text-xs font-medium text-slate-500">Icon</div>
                      <div className="grid grid-cols-5 gap-1.5 text-slate-700">
                        <button
                          type="button"
                          onClick={() => {
                            setSection(selectedSection.id, { icon: undefined });
                            setIconMenuOpen(false);
                          }}
                          className="flex h-9 items-center justify-center rounded-xl border border-slate-200 text-[10px] font-medium text-slate-500 hover:border-slate-400"
                        >
                          None
                        </button>
                        {SECTION_ICON_IDS.map((id) => {
                          const Icon = SECTION_ICON_LUCIDE[id];
                          const selected = selectedSection.icon === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              title={id}
                              onClick={() => {
                                setSection(selectedSection.id, { icon: id });
                                if (selectedSection.type === 'header') {
                                  setSchema((p) => ({
                                    ...p,
                                    style: {
                                      ...p.style,
                                      headerContactSeparator: 'icon',
                                      headerContactShowIcons: true,
                                    },
                                  }));
                                }
                                setIconMenuOpen(false);
                              }}
                              className={[
                                'flex h-9 items-center justify-center rounded-xl border hover:border-slate-400',
                                selected
                                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                                  : 'border-slate-200 bg-white',
                              ].join(' ')}
                            >
                              <Icon className="h-4 w-4" strokeWidth={2} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto text-sm text-slate-600">
              {tab === 'content' ? (
                <div className="space-y-3">
                  <label className="block space-y-1.5">
                    <div className="text-xs font-medium leading-none text-slate-500">Section label</div>
                    {selectedSection?.type === 'header' ||
                    selectedSection?.type === 'summary' ||
                    selectedSection?.type === 'experience' ? (
                      <div className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm leading-normal text-slate-700">
                        {selectedSection?.label}
                      </div>
                    ) : (
                      <input
                        value={selectedSection?.label ?? ''}
                        onChange={(e) =>
                          selectedSection && setSection(selectedSection.id, { label: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-normal"
                      />
                    )}
                  </label>
                  <label className="inline-flex h-9 items-center gap-2 leading-none">
                    <input
                      type="checkbox"
                      checked={!!selectedSection?.visible}
                      onChange={(e) => selectedSection && setSection(selectedSection.id, { visible: e.target.checked })}
                    />
                    <span className="text-sm leading-none">Show section</span>
                  </label>

                  <div className="h-px bg-slate-200" />

                  {(() => {
                    const doc = schema.document ?? defaultDocument(session ?? undefined);
                    const type = selectedSection?.type;
                    if (!type) return null;

                    if (type === 'header') {
                      return (
                        <div className="space-y-3">
                          <div className="text-xs font-medium text-slate-500">Header</div>
                          <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                              <div className="text-xs text-slate-500">Full name</div>
                              <input
                                value={doc.header.fullName}
                                onChange={(e) => updateHeader({ fullName: e.target.value })}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                              />
                            </label>
                            <label className="block">
                              <div className="text-xs text-slate-500">Headline</div>
                              <input
                                value={doc.header.headline}
                                onChange={(e) => updateHeader({ headline: e.target.value })}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                              />
                            </label>
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                              <div className="text-xs text-slate-500">Email</div>
                              <input
                                value={doc.header.email}
                                onChange={(e) => updateHeader({ email: e.target.value })}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                              />
                            </label>
                            <label className="block">
                              <div className="text-xs text-slate-500">Phone</div>
                              <input
                                value={doc.header.phone ?? ''}
                                onChange={(e) => updateHeader({ phone: e.target.value })}
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                              />
                            </label>
                          </div>
                          <label className="block">
                            <div className="text-xs text-slate-500">Location</div>
                            <input
                              value={doc.header.location ?? ''}
                              onChange={(e) => updateHeader({ location: e.target.value })}
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block">
                            <div className="text-xs text-slate-500">Links (comma-separated)</div>
                            <input
                              value={(doc.header.links ?? []).join(', ')}
                              onChange={(e) =>
                                updateHeader({
                                  links: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            />
                          </label>

                        </div>
                      );
                    }

                    if (type === 'summary') {
                      const summaryHtml = summaryToDisplayHtml(doc.summary);
                      return (
                        <div className="space-y-2">
                          <div className="text-xs font-medium text-slate-500">Summary</div>
                          <RichTextEditor
                            valueHtml={summaryHtml}
                            onChangeHtml={(html) => updateDocument({ summary: html })}
                          />
                        </div>
                      );
                    }

                    if (type === 'experience') {
                      return (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="text-xs font-medium text-slate-500">Experience</div>
                            <button
                              type="button"
                              onClick={addExperience}
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                            >
                              <Plus className="h-4 w-4" />
                              Add
                            </button>
                          </div>
                          <div className="space-y-3">
                            {doc.experience.map((e) => (
                              <EntryCard
                                key={e.id}
                                title={e.role || 'Experience'}
                                onRemove={() => removeExperience(e.id)}
                              >
                                <div className="mt-2 grid grid-cols-2 gap-3">
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Role</div>
                                    <input
                                      value={e.role}
                                      onChange={(ev) => updateExperience(e.id, { role: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Company</div>
                                    <input
                                      value={e.company}
                                      onChange={(ev) => updateExperience(e.id, { company: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Start</div>
                                    <input
                                      value={e.start ?? ''}
                                      onChange={(ev) => updateExperience(e.id, { start: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                  <label className="block">
                                    <div className="text-xs text-slate-500">End</div>
                                    <input
                                      value={e.end ?? ''}
                                      onChange={(ev) => updateExperience(e.id, { end: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                </div>
                                <label className="mt-3 block">
                                  <div className="text-xs text-slate-500">Location (optional)</div>
                                  <input
                                    value={e.location ?? ''}
                                    onChange={(ev) => updateExperience(e.id, { location: ev.target.value })}
                                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                  />
                                </label>
                                <div className="mt-3">
                                  <div className="text-xs font-medium text-slate-500">Description</div>
                                  <div className="mt-2">
                                    <RichTextEditor
                                      valueHtml={e.descriptionHtml ?? ''}
                                      onChangeHtml={(html) =>
                                        updateExperience(e.id, { descriptionHtml: html })
                                      }
                                    />
                                  </div>
                                </div>
                              </EntryCard>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    if (type === 'education') {
                      return (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="text-xs font-medium text-slate-500">Education</div>
                            <button
                              type="button"
                              onClick={addEducation}
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                            >
                              <Plus className="h-4 w-4" />
                              Add
                            </button>
                          </div>
                          <div className="space-y-3">
                            {doc.education.map((ed) => (
                              <EntryCard
                                key={ed.id}
                                title={ed.school || 'Education'}
                                onRemove={() => removeEducation(ed.id)}
                              >
                                <div className="mt-2 space-y-2">
                                  <label className="block">
                                    <div className="text-xs text-slate-500">School</div>
                                    <input
                                      value={ed.school}
                                      onChange={(ev) => updateEducation(ed.id, { school: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Degree</div>
                                    <input
                                      value={ed.degree ?? ''}
                                      onChange={(ev) => updateEducation(ed.id, { degree: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                  <div className="grid grid-cols-2 gap-3">
                                    <label className="block">
                                      <div className="text-xs text-slate-500">Start</div>
                                      <input
                                        value={ed.start ?? ''}
                                        onChange={(ev) => updateEducation(ed.id, { start: ev.target.value })}
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                      />
                                    </label>
                                    <label className="block">
                                      <div className="text-xs text-slate-500">End</div>
                                      <input
                                        value={ed.end ?? ''}
                                        onChange={(ev) => updateEducation(ed.id, { end: ev.target.value })}
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                      />
                                    </label>
                                  </div>
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Location (optional)</div>
                                    <input
                                      value={ed.location ?? ''}
                                      onChange={(ev) => updateEducation(ed.id, { location: ev.target.value })}
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                </div>
                              </EntryCard>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    if (type === 'skills') {
                      const entries = doc.skillEntries ?? [];
                      return (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="text-xs font-medium text-slate-500">Skills</div>
                            <button
                              type="button"
                              onClick={() =>
                                updateDocument({
                                  skillEntries: [
                                    ...entries,
                                    { id: uid('skill'), skill: '' },
                                  ],
                                })
                              }
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                            >
                              <Plus className="h-4 w-4" />
                              Add
                            </button>
                          </div>
                          <div className="space-y-3">
                            {entries.map((entry) => (
                              <EntryCard
                                key={entry.id}
                                title={entry.skill || 'Skill'}
                                onRemove={() =>
                                  updateDocument({
                                    skillEntries: entries.filter((e) => e.id !== entry.id),
                                  })
                                }
                              >
                                <div className="mt-2 space-y-3">
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Skill</div>
                                    <input
                                      value={entry.skill}
                                      onChange={(ev) =>
                                        updateDocument({
                                          skillEntries: entries.map((e) =>
                                            e.id === entry.id ? { ...e, skill: ev.target.value } : e
                                          ),
                                        })
                                      }
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                    />
                                  </label>
                                    <div>
                                    <div className="text-xs font-medium text-slate-500">
                                      Information / Sub-skills
                                    </div>
                                      <div className="mt-2">
                                      <RichTextEditor
                                        valueHtml={entry.descriptionHtml ?? ''}
                                        onChangeHtml={(html) =>
                                          updateDocument({
                                            skillEntries: entries.map((e) =>
                                              e.id === entry.id ? { ...e, descriptionHtml: html } : e
                                            ),
                                          })
                                        }
                                      />
                                    </div>
                                  </div>
                                  <label className="block">
                                    <div className="text-xs text-slate-500">Skill level</div>
                                    <input
                                      value={entry.level ?? ''}
                                      onChange={(ev) =>
                                        updateDocument({
                                          skillEntries: entries.map((e) =>
                                            e.id === entry.id ? { ...e, level: ev.target.value } : e
                                          ),
                                        })
                                      }
                                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                      placeholder="e.g. Beginner, Intermediate, Expert"
                                    />
                                  </label>
                                </div>
                              </EntryCard>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    if (type === 'custom') {
                      const sectionId = selectedSection.id;
                      const doc = schema.document ?? defaultDocument(session ?? undefined);
                      const entries = (doc.customSections ?? []).filter(
                        (entry) => entry.sectionId === sectionId
                      );
                      const kind = selectedSection.fieldKey === 'skill' ? 'skill' : 'normal';
                      const canChangeKind = entries.length === 0;

                      return (
                        <div className="space-y-3">
                          <div className="rounded-2xl border border-slate-200 bg-white p-3">
                            <div className="text-sm font-semibold text-slate-900">New custom section</div>
                            <div className="mt-3 text-xs font-medium text-slate-500">Type</div>
                            <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                              <button
                                type="button"
                                onClick={
                                  canChangeKind
                                    ? () =>
                                        setSection(sectionId, {
                                          fieldKey: undefined,
                                        })
                                    : undefined
                                }
                                className={[
                                  'px-3 py-1 text-xs font-medium rounded-lg',
                                  kind === 'normal'
                                    ? 'bg-white text-slate-900 shadow-sm'
                                    : 'text-slate-600',
                                  !canChangeKind ? 'cursor-not-allowed opacity-60' : 'hover:text-slate-900',
                                ].join(' ')}
                              >
                                Normal
                              </button>
                              <button
                                type="button"
                                onClick={
                                  canChangeKind
                                    ? () =>
                                        setSection(sectionId, {
                                          fieldKey: 'skill',
                                        })
                                    : undefined
                                }
                                className={[
                                  'px-3 py-1 text-xs font-medium rounded-lg',
                                  kind === 'skill'
                                    ? 'bg-white text-slate-900 shadow-sm'
                                    : 'text-slate-600',
                                  !canChangeKind ? 'cursor-not-allowed opacity-60' : 'hover:text-slate-900',
                                ].join(' ')}
                              >
                                Skill
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between">
                            <div className="text-xs font-medium text-slate-500">Entries</div>
                            <button
                              type="button"
                              onClick={() => addCustomEntry(sectionId)}
                              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                            >
                              <Plus className="h-4 w-4" />
                              Add
                            </button>
                          </div>

                          <div className="space-y-3">
                            {entries.map((entry) => (
                              <EntryCard
                                key={entry.id}
                                title={entry.title || 'Custom entry'}
                                onRemove={() => removeCustomEntry(entry.id)}
                              >
                                {kind === 'skill' ? (
                                  <div className="mt-2 space-y-3">
                                    <label className="block">
                                      <div className="text-xs text-slate-500">Skill</div>
                                      <input
                                        value={entry.title}
                                        onChange={(ev) =>
                                          updateCustomEntry(entry.id, { title: ev.target.value })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                      />
                                    </label>
                                    <div>
                                      <div className="text-xs font-medium text-slate-500">
                                        Information / Sub-skills
                                      </div>
                                      <div className="mt-2">
                                        <RichTextEditor
                                          valueHtml={entry.descriptionHtml ?? ''}
                                          onChangeHtml={(html) =>
                                            updateCustomEntry(entry.id, { descriptionHtml: html })
                                          }
                                        />
                                      </div>
                                    </div>
                                    <label className="block">
                                      <div className="text-xs text-slate-500">Skill level</div>
                                      <input
                                        value={entry.skillLevel ?? ''}
                                        onChange={(ev) =>
                                          updateCustomEntry(entry.id, { skillLevel: ev.target.value })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                        placeholder="e.g. Beginner, Intermediate, Expert"
                                      />
                                    </label>
                                  </div>
                                ) : (
                                  <div className="mt-2 space-y-3">
                                    <label className="block">
                                      <div className="text-xs text-slate-500">Title</div>
                                      <input
                                        value={entry.title}
                                        onChange={(ev) =>
                                          updateCustomEntry(entry.id, { title: ev.target.value })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                      />
                                    </label>
                                    <label className="block">
                                      <div className="text-xs text-slate-500">Subtitle</div>
                                      <input
                                        value={entry.subtitle ?? ''}
                                        onChange={(ev) =>
                                          updateCustomEntry(entry.id, { subtitle: ev.target.value })
                                        }
                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                      />
                                    </label>
                                    <div className="grid grid-cols-3 gap-3">
                                      <label className="block">
                                        <div className="text-xs text-slate-500">Start date</div>
                                        <input
                                          value={entry.start ?? ''}
                                          onChange={(ev) =>
                                            updateCustomEntry(entry.id, { start: ev.target.value })
                                          }
                                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                          placeholder="MM/YYYY"
                                        />
                                      </label>
                                      <label className="block">
                                        <div className="text-xs text-slate-500">End date</div>
                                        <input
                                          value={entry.end ?? ''}
                                          onChange={(ev) =>
                                            updateCustomEntry(entry.id, { end: ev.target.value })
                                          }
                                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                          placeholder="MM/YYYY"
                                        />
                                      </label>
                                      <label className="block">
                                        <div className="text-xs text-slate-500">Location</div>
                                        <input
                                          value={entry.location ?? ''}
                                          onChange={(ev) =>
                                            updateCustomEntry(entry.id, { location: ev.target.value })
                                          }
                                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                                          placeholder="City, Country"
                                        />
                                      </label>
                                    </div>
                                    <div>
                                      <div className="text-xs font-medium text-slate-500">
                                        Description
                                      </div>
                                      <div className="mt-2">
                                        <RichTextEditor
                                          valueHtml={entry.descriptionHtml ?? ''}
                                          onChangeHtml={(html) =>
                                            updateCustomEntry(entry.id, { descriptionHtml: html })
                                          }
                                        />
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </EntryCard>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                        This section’s content editor is coming next.
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block">
                    <div className="text-xs font-medium text-slate-500">Headers font</div>
                    <select
                      value={schema.style.fontFamilyHeader ?? schema.style.fontFamily ?? 'Helvetica'}
                      onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, fontFamilyHeader: e.target.value } }))}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      {PDF_FONT_GROUPS.map((group) => (
                        <optgroup key={group.label} label={group.label}>
                          {group.options.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <div className="text-xs font-medium text-slate-500">Content font</div>
                    <select
                      value={schema.style.fontFamilyContent ?? schema.style.fontFamily ?? 'Helvetica'}
                      onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, fontFamilyContent: e.target.value } }))}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      {PDF_FONT_GROUPS.map((group) => (
                        <optgroup key={group.label} label={group.label}>
                          {group.options.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <div className="text-xs font-medium text-slate-500">Layout</div>
                    <select
                      value={schema.style.layout}
                      onChange={(e) =>
                        setSchema((p) => ({
                          ...p,
                          style: {
                            ...p.style,
                            layout: e.target.value as TemplateStyle['layout'],
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="single-column">Single column</option>
                      <option value="two-column">Two column</option>
                    </select>
                  </label>
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                    <div className="text-sm font-semibold text-slate-900">Spacing</div>
                    <SpacingRow
                      label="Font Size"
                      value={schema.style.fontSize}
                      displayValue={`${schema.style.fontSize}pt`}
                      min={8}
                      max={14}
                      step={1}
                      onDecrement={() =>
                        setSchema((p) => ({
                          ...p,
                          style: { ...p.style, fontSize: Math.max(8, (p.style.fontSize ?? 11) - 1) },
                        }))
                      }
                      onIncrement={() =>
                        setSchema((p) => ({
                          ...p,
                          style: { ...p.style, fontSize: Math.min(14, (p.style.fontSize ?? 11) + 1) },
                        }))
                      }
                      onChange={(v) =>
                        setSchema((p) => ({ ...p, style: { ...p.style, fontSize: v } }))
                      }
                    />
                    <SpacingRow
                      label="Line Height"
                      value={Math.round(((schema.style.lineHeight ?? 1.4) * 10)) / 10}
                      displayValue={String((schema.style.lineHeight ?? 1.4).toFixed(1))}
                      min={1}
                      max={2}
                      step={0.1}
                      onDecrement={() =>
                        setSchema((p) => ({
                          ...p,
                          style: {
                            ...p.style,
                            lineHeight: Math.max(1, ((p.style.lineHeight ?? 1.4) * 10 - 1) / 10),
                          },
                        }))
                      }
                      onIncrement={() =>
                        setSchema((p) => ({
                          ...p,
                          style: {
                            ...p.style,
                            lineHeight: Math.min(2, ((p.style.lineHeight ?? 1.4) * 10 + 1) / 10),
                          },
                        }))
                      }
                      onChange={(v) =>
                        setSchema((p) => ({ ...p, style: { ...p.style, lineHeight: v } }))
                      }
                    />
                    <SpacingRow
                      label="Left & Right Margin"
                      value={schema.layoutConfig?.pageMargin ?? DEFAULT_LAYOUT.pageMargin}
                      displayValue={`${Math.round((schema.layoutConfig?.pageMargin ?? DEFAULT_LAYOUT.pageMargin) * PX_TO_MM)}mm`}
                      min={10}
                      max={80}
                      step={4}
                      onDecrement={() =>
                        setSchema((p) => ({
                          ...p,
                          layoutConfig: {
                            ...(p.layoutConfig ?? {}),
                            pageMargin: Math.max(
                              10,
                              (p.layoutConfig?.pageMargin ?? DEFAULT_LAYOUT.pageMargin) - 4
                            ),
                          },
                        }))
                      }
                      onIncrement={() =>
                        setSchema((p) => ({
                          ...p,
                          layoutConfig: {
                            ...(p.layoutConfig ?? {}),
                            pageMargin: Math.min(
                              80,
                              (p.layoutConfig?.pageMargin ?? DEFAULT_LAYOUT.pageMargin) + 4
                            ),
                          },
                        }))
                      }
                      onChange={(v) =>
                        setSchema((p) => ({
                          ...p,
                          layoutConfig: {
                            ...(p.layoutConfig ?? {}),
                            pageMargin: v,
                          },
                        }))
                      }
                    />
                    <SpacingRow
                      label="Top & Bottom Margin"
                      value={
                        schema.layoutConfig?.pageMarginTopBottom ??
                        schema.layoutConfig?.pageMargin ??
                        DEFAULT_LAYOUT.pageMargin
                      }
                      displayValue={`${Math.round(
                        (schema.layoutConfig?.pageMarginTopBottom ??
                          schema.layoutConfig?.pageMargin ??
                          DEFAULT_LAYOUT.pageMargin) * PX_TO_MM
                      )}mm`}
                      min={10}
                      max={80}
                      step={4}
                      onDecrement={() =>
                        setSchema((p) => {
                          const current =
                            p.layoutConfig?.pageMarginTopBottom ??
                            p.layoutConfig?.pageMargin ??
                            DEFAULT_LAYOUT.pageMargin;
                          return {
                            ...p,
                            layoutConfig: {
                              ...(p.layoutConfig ?? {}),
                              pageMarginTopBottom: Math.max(10, current - 4),
                            },
                          };
                        })
                      }
                      onIncrement={() =>
                        setSchema((p) => {
                          const current =
                            p.layoutConfig?.pageMarginTopBottom ??
                            p.layoutConfig?.pageMargin ??
                            DEFAULT_LAYOUT.pageMargin;
                          return {
                            ...p,
                            layoutConfig: {
                              ...(p.layoutConfig ?? {}),
                              pageMarginTopBottom: Math.min(80, current + 4),
                            },
                          };
                        })
                      }
                      onChange={(v) =>
                        setSchema((p) => ({
                          ...p,
                          layoutConfig: {
                            ...(p.layoutConfig ?? {}),
                            pageMarginTopBottom: v,
                          },
                        }))
                      }
                    />
                    <SpacingRow
                      label="Space between Entries"
                      value={schema.style.spacing}
                      displayValue={`${schema.style.spacing}px`}
                      min={4}
                      max={20}
                      step={1}
                      onDecrement={() =>
                        setSchema((p) => ({
                          ...p,
                          style: { ...p.style, spacing: Math.max(4, (p.style.spacing ?? 8) - 1) },
                        }))
                      }
                      onIncrement={() =>
                        setSchema((p) => ({
                          ...p,
                          style: { ...p.style, spacing: Math.min(20, (p.style.spacing ?? 8) + 1) },
                        }))
                      }
                      onChange={(v) =>
                        setSchema((p) => ({ ...p, style: { ...p.style, spacing: v } }))
                      }
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <div className="text-xs font-medium text-slate-500">Primary</div>
                      <input
                        type="color"
                        value={schema.style.primaryColor}
                        onChange={(e) =>
                          setSchema((p) => ({ ...p, style: { ...p.style, primaryColor: e.target.value } }))
                        }
                        className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-2"
                      />
                    </label>
                    <label className="block">
                      <div className="text-xs font-medium text-slate-500">Secondary</div>
                      <input
                        type="color"
                        value={schema.style.secondaryColor}
                        onChange={(e) =>
                          setSchema((p) => ({ ...p, style: { ...p.style, secondaryColor: e.target.value } }))
                        }
                        className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-2"
                      />
                    </label>
                    <label className="block col-span-2">
                      <div className="text-xs font-medium text-slate-500">Background</div>
                      <input
                        type="color"
                        value={schema.style.backgroundColor ?? '#ffffff'}
                        onChange={(e) =>
                          setSchema((p) => ({ ...p, style: { ...p.style, backgroundColor: e.target.value } }))
                        }
                        className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-2"
                      />
                    </label>
                  </div>
                  {/* Personal details (header style) */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                    <div className="text-sm font-semibold text-slate-900">Personal details</div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Align</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-0.5">
                        {[
                          { id: 'left' as const, Icon: AlignLeft, label: 'Left' },
                          { id: 'center' as const, Icon: AlignCenter, label: 'Center' },
                          { id: 'right' as const, Icon: AlignRight, label: 'Right' },
                        ].map(({ id, Icon, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerAlign: id } }))}
                            className={[
                              'flex flex-col items-center rounded-lg px-2.5 py-1.5 text-xs font-medium border border-transparent',
                              (schema.style.headerAlign ?? 'left') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                            title={label}
                          >
                            <Icon className="h-4 w-4 mb-0.5" />
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Layout</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'single-line' as const, label: 'Single line' },
                          { id: 'two-column' as const, label: 'Multi-line' },
                        ].map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerContactLayout: id } }))}
                            className={[
                              'px-3 py-1.5 text-xs font-medium rounded-lg border border-transparent',
                              (schema.style.headerContactLayout ?? 'single-line') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Separator</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'icon' as const, label: 'Icon' },
                          { id: 'bullet' as const, label: 'Bullet' },
                          { id: 'bar' as const, label: 'Bar' },
                        ].map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              setSchema((p) => ({
                                ...p,
                                style: {
                                  ...p.style,
                                  headerContactSeparator: id,
                                  ...(id === 'icon' ? { headerContactShowIcons: true } : {}),
                                },
                              }))
                            }
                            className={[
                              'px-3 py-1.5 text-xs font-medium rounded-lg border border-transparent',
                              (schema.style.headerContactSeparator ?? 'bullet') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {(schema.style.headerContactSeparator ?? 'bullet') === 'icon' && (
                      <>
                        <label className="flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={schema.style.headerContactShowIcons !== false}
                            onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, headerContactShowIcons: e.target.checked } }))}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          Display icons
                        </label>
                        <div>
                          <div className="text-xs font-medium text-slate-500 mb-1.5">Icon style</div>
                          <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
                            {[
                              'plain',
                              'solid-circle',
                              'solid-rounded-square',
                              'solid-square',
                              'outlined-circle',
                              'outlined-rounded-square',
                              'outlined-square',
                            ].map((id) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() =>
                                  setSchema((p) => ({
                                    ...p,
                                    style: { ...p.style, headerContactIconStyle: id as TemplateStyle['headerContactIconStyle'] },
                                  }))
                                }
                                className={[
                                  'px-2 py-1 text-xs font-medium rounded-lg border border-transparent',
                                  (schema.style.headerContactIconStyle ?? 'outlined-circle') === id
                                    ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                    : 'text-slate-600 hover:text-slate-900',
                                ].join(' ')}
                                title={id.replace(/-/g, ' ')}
                              >
                                {id.replace(/-/g, ' ')}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs font-medium text-slate-500 mb-1">Icon size</div>
                          <div className="inline-flex rounded-xl bg-slate-100 p-1">
                            {(['xs', 's', 'm', 'l', 'xl'] as const).map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerContactIconSize: sz } }))}
                                className={[
                                  'px-2 py-1 text-xs font-medium rounded-lg border border-transparent',
                                  (schema.style.headerContactIconSize ?? 'm') === sz
                                    ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                    : 'text-slate-600 hover:text-slate-900',
                                ].join(' ')}
                              >
                                {sz.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                    {((schema.style.headerContactSeparator ?? 'bullet') === 'bullet' || (schema.style.headerContactSeparator ?? 'bullet') === 'bar') && (
                      <div>
                        <div className="text-xs font-medium text-slate-500 mb-1">Separator character</div>
                        <input
                          type="text"
                          value={schema.style.headerContactSeparatorChar ?? (schema.style.headerContactSeparator === 'bar' ? ' | ' : ' • ')}
                          onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, headerContactSeparatorChar: e.target.value || undefined } }))}
                          placeholder=" • "
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
                          maxLength={4}
                        />
                      </div>
                    )}
                  </div>
                  {/* Name style */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                    <div className="text-sm font-semibold text-slate-900">Name</div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Font size is set from <span className="font-medium text-slate-800">Section headings</span>: name is 2&nbsp;pt larger than the headline; headline is 1&nbsp;pt larger than section titles.
                    </p>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Color</div>
                      <input
                        type="color"
                        value={schema.style.headerNameColor ?? '#000000'}
                        onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, headerNameColor: e.target.value } }))}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Transform</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'sentence' as const, label: 'Aa' },
                          { id: 'uppercase' as const, label: 'AA' },
                          { id: 'lowercase' as const, label: 'aa' },
                        ].map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerNameCase: id } }))}
                            className={[
                              'px-2.5 py-1.5 text-xs font-medium rounded-lg border border-transparent',
                              (schema.style.headerNameCase ?? 'sentence') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                            title={id}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={schema.style.headerNameBold !== false}
                        onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, headerNameBold: e.target.checked } }))}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Bold
                    </label>
                  </div>
                  {/* Personal title style */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                    <div className="text-sm font-semibold text-slate-900">Personal title</div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Font size is 1&nbsp;pt larger than section titles (see <span className="font-medium text-slate-800">Section headings</span>).
                    </p>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Color</div>
                      <input
                        type="color"
                        value={schema.style.headerTitleColor ?? schema.style.primaryColor ?? '#2563eb'}
                        onChange={(e) => setSchema((p) => ({ ...p, style: { ...p.style, headerTitleColor: e.target.value } }))}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Position</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'below' as const, label: 'Below' },
                          { id: 'same-line' as const, label: 'Same line' },
                        ].map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerTitlePosition: id } }))}
                            className={[
                              'px-2.5 py-1.5 text-xs font-medium rounded-lg border border-transparent',
                              (schema.style.headerTitlePosition ?? 'below') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Style</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'normal' as const, label: 'Normal' },
                          { id: 'italic' as const, label: 'Italic' },
                        ].map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerTitleStyle: id } }))}
                            className={[
                              'px-2.5 py-1.5 text-xs font-medium rounded-lg border border-transparent',
                              (schema.style.headerTitleStyle ?? 'normal') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Transform</div>
                      <div className="inline-flex rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'sentence' as const, label: 'Aa' },
                          { id: 'uppercase' as const, label: 'AA' },
                          { id: 'lowercase' as const, label: 'aa' },
                        ].map(({ id, label }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSchema((p) => ({ ...p, style: { ...p.style, headerTitleCase: id } }))}
                            className={[
                              'px-2.5 py-1.5 text-xs font-medium rounded-lg border border-transparent',
                              (schema.style.headerTitleCase ?? 'sentence') === id
                                ? 'bg-white text-indigo-700 shadow-sm border-indigo-200'
                                : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                            title={id}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
                    <div className="text-sm font-semibold text-slate-900">Section headings</div>
                    <div className="text-xs font-medium text-slate-500">Style</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      {[
                        { id: 'plain', label: 'Plain' },
                        { id: 'underline', label: 'Underline' },
                        { id: 'rule', label: 'Rule' },
                        { id: 'outlined', label: 'Outlined' },
                        { id: 'fill', label: 'Fill' },
                        { id: 'topBottomLine', label: 'Top-bottom line' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, sectionHeadingStyle: opt.id as TemplateStyle['sectionHeadingStyle'] },
                            }))
                          }
                          className={[
                            'px-3 py-1 text-xs font-medium rounded-lg',
                            (schema.style.sectionHeadingStyle ?? 'plain') === opt.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900',
                          ].join(' ')}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-slate-500 mt-3">Capitalization</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, sectionHeadingCase: 'capitalize' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.sectionHeadingCase ?? 'uppercase') === 'capitalize'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Capitalize
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, sectionHeadingCase: 'uppercase' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.sectionHeadingCase ?? 'uppercase') === 'uppercase'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Uppercase
                      </button>
                    </div>
                    <div className="text-xs font-medium text-slate-500 mt-3">Size</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      {(['s', 'm', 'l', 'xl'] as Array<NonNullable<TemplateStyle['sectionHeadingSize']>>).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, sectionHeadingSize: sz },
                            }))
                          }
                          className={[
                            'px-3 py-1 text-xs font-medium rounded-lg',
                            (schema.style.sectionHeadingSize ?? 'm') === sz
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900',
                          ].join(' ')}
                        >
                          {sz.toUpperCase()}
                        </button>
                      ))}
                    </div>
                    {(schema.style.sectionHeadingStyle === 'outlined' || schema.style.sectionHeadingStyle === 'fill') && (
                      <>
                        <div className="text-xs font-medium text-slate-500 mt-3">Box width</div>
                        <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                          {[
                            { id: 'wrap', label: 'Wrap content' },
                            { id: 'full', label: 'Full width' },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setSchema((p) => ({
                                  ...p,
                                  style: { ...p.style, sectionHeadingBoxWidth: opt.id as TemplateStyle['sectionHeadingBoxWidth'] },
                                }))
                              }
                              className={[
                                'px-3 py-1 text-xs font-medium rounded-lg',
                                (schema.style.sectionHeadingBoxWidth ?? 'wrap') === opt.id
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900',
                              ].join(' ')}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    <div className="text-xs font-medium text-slate-500 mt-3">Position</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      {[
                        { id: 'left', label: 'Left' },
                        { id: 'center', label: 'Center' },
                        { id: 'right', label: 'Right' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, sectionHeadingAlign: opt.id as TemplateStyle['sectionHeadingAlign'] },
                            }))
                          }
                          className={[
                            'px-3 py-1 text-xs font-medium rounded-lg',
                            (schema.style.sectionHeadingAlign ?? 'left') === opt.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900',
                          ].join(' ')}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-slate-500">Icons</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, sectionIconMode: 'none' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.sectionIconMode ?? 'outline') === 'none'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        None
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, sectionIconMode: 'outline' },
                            sections: withDefaultSectionIcons(p.sections),
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.sectionIconMode ?? 'outline') === 'outline'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Outline
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, sectionIconMode: 'filled' },
                            sections: withDefaultSectionIcons(p.sections),
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.sectionIconMode ?? 'outline') === 'filled'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Filled
                      </button>
                    </div>
                    <div className="h-px bg-slate-200" />
                    <div className="text-sm font-semibold text-slate-900">Entry Layout</div>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { id: 'title-left-meta-right' as const, label: 'Title L, Meta R', title: 'Title left, date/location right' },
                        { id: 'meta-left-title-right' as const, label: 'Meta L, Title R', title: 'Date/location left, title right' },
                        { id: 'meta-stacked-left-title-right' as const, label: 'Stacked L', title: 'Date/location stacked left, title right' },
                        { id: 'stacked' as const, label: 'Stacked', title: 'All stacked (title, meta, description)' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, entryLayout: opt.id },
                            }))
                          }
                          title={opt.title}
                          className={[
                            'rounded-xl border px-2 py-2.5 text-xs font-medium',
                            (schema.style.entryLayout ?? 'stacked') === opt.id
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
                          ].join(' ')}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <label className="block mt-3">
                      <div className="text-xs font-medium text-slate-500">Meta color (dates, location, level)</div>
                      <input
                        type="color"
                        value={schema.style.entryMetaColor ?? schema.style.secondaryColor}
                        onChange={(e) =>
                          setSchema((p) => ({ ...p, style: { ...p.style, entryMetaColor: e.target.value } }))
                        }
                        className="mt-1 h-10 w-full max-w-[200px] rounded-xl border border-slate-200 bg-white px-2"
                      />
                    </label>
                    <div className="text-xs font-medium text-slate-500 mt-3">Skill layout</div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {[
                        { id: 'normal' as const, label: 'Normal', title: 'Stacked entries with rich descriptions' },
                        { id: 'table' as const, label: 'Table', title: 'Two columns: category | technologies (plain text from description)' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.title}
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, skillLayout: opt.id },
                            }))
                          }
                          className={[
                            'rounded-xl border px-3 py-2.5 text-xs font-medium',
                            (schema.style.skillLayout ?? 'normal') === opt.id
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
                          ].join(' ')}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-slate-500 mt-3">Title &amp; subtitle size</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      {(['s', 'm', 'l'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, entryTitleSize: sz },
                            }))
                          }
                          className={[
                            'h-8 w-8 rounded-lg text-xs font-medium',
                            (schema.style.entryTitleSize ?? 'm') === sz
                              ? 'bg-indigo-600 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900',
                          ].join(' ')}
                        >
                          {sz.toUpperCase()}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-slate-500 mt-3">Subtitle style</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      {[
                        { id: 'normal' as const, label: 'Normal' },
                        { id: 'bold' as const, label: 'Bold' },
                        { id: 'italic' as const, label: 'Italic' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setSchema((p) => ({
                              ...p,
                              style: { ...p.style, entrySubtitleStyle: opt.id },
                            }))
                          }
                          className={[
                            'px-3 py-1 text-xs font-medium rounded-lg',
                            (schema.style.entrySubtitleStyle ?? 'normal') === opt.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900',
                          ].join(' ')}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-xs font-medium text-slate-500 mt-3">Subtitle placement</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, entrySubtitlePlacement: 'same-line' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.entrySubtitlePlacement ?? 'same-line') === 'same-line'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Try Same Line
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, entrySubtitlePlacement: 'next-line' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.entrySubtitlePlacement ?? 'same-line') === 'next-line'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Next Line
                      </button>
                    </div>
                    <label className="mt-3 inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={!!schema.style.indentDescription}
                        onChange={(e) =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, indentDescription: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="text-xs font-medium text-slate-700">Indent body</span>
                    </label>
                    <div className="h-px bg-slate-200" />
                    <div className="text-sm font-semibold text-slate-900">Education</div>
                    <div className="text-xs font-medium text-slate-500">Title &amp; Subtitle order</div>
                    <div className="mt-2 inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, educationTitleOrder: 'degree-school' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.educationTitleOrder ?? 'degree-school') === 'degree-school'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        Degree, School
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSchema((p) => ({
                            ...p,
                            style: { ...p.style, educationTitleOrder: 'school-degree' },
                          }))
                        }
                        className={[
                          'px-3 py-1 text-xs font-medium rounded-lg',
                          (schema.style.educationTitleOrder ?? 'degree-school') === 'school-degree'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900',
                        ].join(' ')}
                      >
                        School, Degree
                      </button>
                    </div>
                  </div>

                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right: preview */}
        <aside className="col-span-12 xl:col-span-5">
          <div className="sticky top-6 space-y-4">
            {/* Hidden original HTML preview (kept for future use) */}
            {false && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-sm font-semibold">Preview (HTML)</div>
                <div className="mt-3 max-h-[calc(100vh-180px)] overflow-auto rounded-2xl">
                  <ResumePreview
                    schema={schema}
                    document={schema.document ?? defaultDocument(session ?? undefined)}
                  />
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-sm font-semibold">Preview (react-pdf)</div>
              <div className="mt-3 rounded-2xl bg-slate-50">
                <MemoizedResumePdfPreview
                  schema={schemaForPdfPreview}
                  document={previewDocument}
                />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
});

export default FlowcvEditor;

function EntryCard({
  title,
  onRemove,
  children,
}: {
  title: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <button
        type="button"
        className="flex w-full items-center justify-between px-3 py-2"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="text-sm font-semibold text-slate-900 truncate text-left">{title}</div>
        <div className="flex items-center gap-1">
          <span className="text-xs text-slate-500">{open ? 'Hide' : 'Edit'}</span>
          <svg
            className={`h-4 w-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.25a.75.75 0 01-1.06 0L5.21 8.27a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="ml-2 rounded-lg p-1 text-slate-500 hover:bg-slate-100"
            aria-label="Remove"
            title="Remove"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </button>
      {open && <div className="border-t border-slate-100 p-3">{children}</div>}
    </div>
  );
}

function SectionRow({
  section,
  active,
  onSelect,
  onToggleVisible,
  onDelete,
}: {
  section: SectionConfig;
  active: boolean;
  onSelect: () => void;
  onToggleVisible: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={[
        'rounded-xl border px-3 py-2 text-sm',
        active
          ? 'border-indigo-200 bg-indigo-50 text-slate-900'
          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
      ].join(' ')}
    >
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="min-w-0 flex-1 truncate text-left font-medium" onClick={onSelect}>
          {section.label}
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleVisible();
            }}
            className="rounded-lg p-1 text-slate-500 hover:bg-white/60 hover:text-slate-900"
            aria-label={section.visible ? 'Hide section' : 'Show section'}
            title={section.visible ? 'Hide' : 'Show'}
          >
            {section.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
          {section.type !== 'header' && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDelete();
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-white/60 hover:text-red-600"
              aria-label="Delete section"
              title="Delete section"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

