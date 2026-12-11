'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { API_URL, getApiHeaders } from '@/lib/api';
import { Save, Trash2 } from 'lucide-react';

type SectionType =
  | 'header'
  | 'experience'
  | 'education'
  | 'skills'
  | 'projects'
  | 'certifications'
  | 'summary'
  | 'custom';

type SectionConfig = {
  id: string;
  type: SectionType;
  label: string;
  order: number;
  visible: boolean;
  fieldKey?: string;
};

type TemplateStyle = {
  fontFamily: string;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  spacing: number;
  layout: string;
};

type TemplateRecord = {
  id: string;
  name: string;
  schema: any;
  updatedAt?: string;
};

function toEditorModel(schema: any) {
  const sections: SectionConfig[] = Array.isArray(schema?.sections)
    ? schema.sections
    : [
        { id: 'header', type: 'header', label: 'Header', order: 0, visible: true },
        { id: 'summary', type: 'summary', label: 'Summary', order: 1, visible: true },
        { id: 'experience', type: 'experience', label: 'Experience', order: 2, visible: true },
        { id: 'education', type: 'education', label: 'Education', order: 3, visible: true },
        { id: 'skills', type: 'skills', label: 'Skills', order: 4, visible: true },
      ];

  const style: TemplateStyle = schema?.style ?? {
    fontFamily: 'Inter',
    fontSize: 11,
    primaryColor: '#2563eb',
    secondaryColor: '#0f172a',
    spacing: 8,
    layout: 'single-column',
  };

  return { sections, style };
}

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(16).slice(2)}-${Date.now()}`;
}

const SECTION_LIBRARY: Array<{ type: SectionType; label: string }> = [
  { type: 'summary', label: 'Summary' },
  { type: 'experience', label: 'Experience' },
  { type: 'projects', label: 'Projects' },
  { type: 'education', label: 'Education' },
  { type: 'skills', label: 'Skills' },
  { type: 'certifications', label: 'Certifications' },
  { type: 'custom', label: 'Custom' },
];

export default function TemplateEditor({ templateId }: { templateId: string }) {
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [sections, setSections] = useState<SectionConfig[]>([]);
  const [style, setStyle] = useState<TemplateStyle>({
    fontFamily: 'Inter',
    fontSize: 11,
    primaryColor: '#2563eb',
    secondaryColor: '#0f172a',
    spacing: 8,
    layout: 'single-column',
  });

  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.order - b.order),
    [sections]
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!accessToken) return;
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${API_URL}/api/templates/${templateId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        const data: TemplateRecord = await res.json();
        if (!res.ok) {
          throw new Error((data as any)?.error || 'Failed to load template');
        }
        const model = toEditorModel((data as any).schema);
        if (!cancelled) {
          setTemplateName((data as any).name ?? 'Template');
          setSections(model.sections);
          setStyle(model.style);
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Failed to load template');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [accessToken, templateId]);

  function setSection(id: string, patch: Partial<SectionConfig>) {
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function move(id: string, direction: -1 | 1) {
    setSections((prev) => {
      const sorted = [...prev].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((s) => s.id === id);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= sorted.length) return prev;
      const a = sorted[idx];
      const b = sorted[nextIdx];
      const swapped = prev.map((s) => {
        if (s.id === a.id) return { ...s, order: b.order };
        if (s.id === b.id) return { ...s, order: a.order };
        return s;
      });
      return swapped;
    });
  }

  function addSection(type: SectionType) {
    setSections((prev) => {
      const maxOrder = prev.reduce((m, s) => Math.max(m, s.order), -1);
      const def = SECTION_LIBRARY.find((s) => s.type === type);
      const label = def?.label ?? 'Section';
      const id = uid(type);
      const next: SectionConfig = {
        id,
        type,
        label: type === 'custom' ? 'Custom section' : label,
        order: maxOrder + 1,
        visible: true,
        ...(type === 'custom' ? { fieldKey: uid('field') } : {}),
      };
      return [...prev, next];
    });
  }

  function removeSection(id: string) {
    setSections((prev) => prev.filter((s) => s.id !== id));
  }

  async function save() {
    if (!accessToken) return;
    setSaving(true);
    setError('');
    try {
      const schema = {
        sections,
        style,
      };
      const res = await fetch(`${API_URL}/api/templates/${templateId}`, {
        method: 'PATCH',
        headers: getApiHeaders(accessToken),
        body: JSON.stringify({
          name: templateName,
          schema,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to save template');
    } catch (e: any) {
      setError(e?.message || 'Failed to save template');
    } finally {
      setSaving(false);
    }
  }

  async function del() {
    if (!accessToken) return;
    if (!confirm('Delete this template? This cannot be undone.')) return;
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/templates/${templateId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || 'Failed to delete template');
      }
      window.location.href = '/templates';
    } catch (e: any) {
      setError(e?.message || 'Failed to delete template');
    } finally {
      setDeleting(false);
    }
  }

  // Minimal resume preview data (stub) for visual fidelity.
  const previewData = useMemo(
    () => ({
      name: session?.user?.name ?? 'Alex Johnson',
      title: 'Product Manager',
      email: session?.user?.email ?? 'alex@example.com',
      location: 'San Francisco, CA',
      summary:
        'Product manager with 7+ years building B2B SaaS. Strong in execution, stakeholder alignment, and data-driven iteration.',
      experience: [
        {
          role: 'Senior Product Manager',
          company: 'Acme',
          dates: '2021 — Present',
          bullets: [
            'Led onboarding revamp, improving activation by 18% QoQ.',
            'Shipped pricing experiment framework reducing time-to-test by 40%.',
            'Partnered with Eng/Design to deliver roadmap across 3 squads.',
          ],
        },
      ],
      education: [{ school: 'State University', degree: 'B.S. Computer Science', dates: '2014 — 2018' }],
      skills: ['Product strategy', 'Analytics', 'SQL', 'Experimentation', 'Stakeholder management'],
    }),
    [session?.user?.email, session?.user?.name]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-sm text-slate-600">Loading template…</div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6">
      <div className="grid grid-cols-12 gap-6 items-start">
        {/* Left: Editor */}
        <div className="col-span-12 xl:col-span-5 space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-slate-500">Template name</div>
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={save}
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  onClick={del}
                  disabled={deleting}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4 text-slate-600" />
                  Delete
                </button>
              </div>
            </div>
            {error && (
              <div className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-base font-semibold">Sections</div>
                <div className="text-sm text-slate-500">Reorder and toggle visibility.</div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  onChange={(e) => {
                    if (!e.target.value) return;
                    addSection(e.target.value as SectionType);
                    e.currentTarget.value = '';
                  }}
                  defaultValue=""
                >
                  <option value="" disabled>
                    + Add
                  </option>
                  {SECTION_LIBRARY.map((s) => (
                    <option key={s.type} value={s.type}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {orderedSections.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-slate-500">{s.type}</div>
                      <input
                        value={s.label}
                        onChange={(e) => setSection(s.id, { label: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {s.type === 'custom' && (
                        <div className="mt-2">
                          <div className="text-xs font-medium text-slate-500">
                            Custom field key
                          </div>
                          <input
                            value={s.fieldKey ?? ''}
                            onChange={(e) => setSection(s.id, { fieldKey: e.target.value })}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-2">
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={s.visible}
                          onChange={(e) => setSection(s.id, { visible: e.target.checked })}
                        />
                        Show
                      </label>
                      <div className="flex gap-1">
                        <button
                          onClick={() => move(s.id, -1)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs hover:bg-slate-50"
                        >
                          ↑
                        </button>
                        <button
                          onClick={() => move(s.id, 1)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs hover:bg-slate-50"
                        >
                          ↓
                        </button>
                        <button
                          onClick={() => removeSection(s.id)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-base font-semibold">Style</div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="text-sm">
                <div className="text-xs font-medium text-slate-500">Font</div>
                <select
                  value={style.fontFamily}
                  onChange={(e) => setStyle((s) => ({ ...s, fontFamily: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option>Inter</option>
                  <option>System</option>
                  <option>Times New Roman</option>
                  <option>Georgia</option>
                </select>
              </label>
              <label className="text-sm">
                <div className="text-xs font-medium text-slate-500">Font size</div>
                <input
                  type="number"
                  min={9}
                  max={14}
                  value={style.fontSize}
                  onChange={(e) =>
                    setStyle((s) => ({ ...s, fontSize: Number(e.target.value || 11) }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm">
                <div className="text-xs font-medium text-slate-500">Primary</div>
                <input
                  type="color"
                  value={style.primaryColor}
                  onChange={(e) => setStyle((s) => ({ ...s, primaryColor: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-2"
                />
              </label>
              <label className="text-sm">
                <div className="text-xs font-medium text-slate-500">Secondary</div>
                <input
                  type="color"
                  value={style.secondaryColor}
                  onChange={(e) => setStyle((s) => ({ ...s, secondaryColor: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-2"
                />
              </label>
              <label className="text-sm col-span-2">
                <div className="text-xs font-medium text-slate-500">Spacing</div>
                <input
                  type="range"
                  min={4}
                  max={14}
                  value={style.spacing}
                  onChange={(e) => setStyle((s) => ({ ...s, spacing: Number(e.target.value) }))}
                  className="mt-2 w-full"
                />
              </label>
              <label className="text-sm col-span-2">
                <div className="text-xs font-medium text-slate-500">Layout</div>
                <select
                  value={style.layout}
                  onChange={(e) => setStyle((s) => ({ ...s, layout: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="single-column">Single column</option>
                  <option value="two-column">Two column</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* Right: Live preview */}
        <div className="col-span-12 xl:col-span-7">
          <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-base font-semibold">Live preview</div>
                <div className="text-sm text-slate-500">ATS-friendly layout preview.</div>
              </div>
              <div className="text-xs text-slate-500">A4 • preview</div>
            </div>

            <div className="mt-4 rounded-2xl bg-slate-50 p-4">
              <div
                className="mx-auto w-full max-w-[820px] rounded-xl bg-white shadow-[0_20px_60px_rgba(2,6,23,0.12)]"
                style={{
                  fontFamily:
                    style.fontFamily === 'System'
                      ? 'system-ui, -apple-system, Segoe UI, Roboto, Arial'
                      : style.fontFamily,
                  fontSize: `${style.fontSize}px`,
                  color: style.secondaryColor,
                }}
              >
                <div className="p-8">
                  {/* Header */}
                  {orderedSections.find((s) => s.type === 'header' && s.visible) && (
                    <div style={{ marginBottom: style.spacing * 2 }}>
                      <div className="text-2xl font-semibold" style={{ color: style.secondaryColor }}>
                        {previewData.name}
                      </div>
                      <div className="mt-1 text-sm" style={{ color: style.primaryColor }}>
                        {previewData.title}
                      </div>
                      <div className="mt-2 text-xs text-slate-500">
                        {previewData.email} • {previewData.location}
                      </div>
                    </div>
                  )}

                  <div
                    className={style.layout === 'two-column' ? 'grid grid-cols-12 gap-6' : 'space-y-6'}
                  >
                    <div className={style.layout === 'two-column' ? 'col-span-8 space-y-6' : ''}>
                      {/* Summary */}
                      {orderedSections.find((s) => s.type === 'summary' && s.visible) && (
                        <section>
                          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                            Summary
                          </div>
                          <p className="mt-2 text-sm text-slate-700">{previewData.summary}</p>
                        </section>
                      )}

                      {/* Experience */}
                      {orderedSections.find((s) => s.type === 'experience' && s.visible) && (
                        <section>
                          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                            Experience
                          </div>
                          <div className="mt-2 space-y-3">
                            {previewData.experience.map((e: any) => (
                              <div key={e.role}>
                                <div className="flex items-baseline justify-between gap-3">
                                  <div className="font-semibold text-slate-900">
                                    {e.role} • <span className="font-medium text-slate-700">{e.company}</span>
                                  </div>
                                  <div className="text-xs text-slate-500">{e.dates}</div>
                                </div>
                                <ul className="mt-2 list-disc pl-5 text-sm text-slate-700 space-y-1">
                                  {e.bullets.map((b: string) => (
                                    <li key={b}>{b}</li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Projects placeholder */}
                      {orderedSections.find((s) => s.type === 'projects' && s.visible) && (
                        <section>
                          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                            Projects
                          </div>
                          <div className="mt-2 text-sm text-slate-700">
                            Add 2–4 projects with measurable impact.
                          </div>
                        </section>
                      )}
                    </div>

                    <div className={style.layout === 'two-column' ? 'col-span-4 space-y-6' : ''}>
                      {/* Skills */}
                      {orderedSections.find((s) => s.type === 'skills' && s.visible) && (
                        <section>
                          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                            Skills
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {previewData.skills.map((sk: string) => (
                              <span
                                key={sk}
                                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
                              >
                                {sk}
                              </span>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Education */}
                      {orderedSections.find((s) => s.type === 'education' && s.visible) && (
                        <section>
                          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                            Education
                          </div>
                          <div className="mt-2 space-y-2 text-sm text-slate-700">
                            {previewData.education.map((ed: any) => (
                              <div key={ed.school}>
                                <div className="font-semibold text-slate-900">{ed.school}</div>
                                <div className="text-slate-700">{ed.degree}</div>
                                <div className="text-xs text-slate-500">{ed.dates}</div>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Certifications placeholder */}
                      {orderedSections.find((s) => s.type === 'certifications' && s.visible) && (
                        <section>
                          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                            Certifications
                          </div>
                          <div className="mt-2 text-sm text-slate-700">
                            Add relevant certifications.
                          </div>
                        </section>
                      )}

                      {/* Custom sections placeholder */}
                      {orderedSections
                        .filter((s) => s.type === 'custom' && s.visible)
                        .map((s) => (
                          <section key={s.id}>
                            <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: style.primaryColor }}>
                              {s.label}
                            </div>
                            <div className="mt-2 text-sm text-slate-700">
                              Custom field key: <span className="font-mono text-xs">{s.fieldKey}</span>
                            </div>
                          </section>
                        ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

