'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';

type Props = {
  API_URL: string;
  accessToken?: string;
  templates: Array<{ id: string; name: string }>;
};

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
};

export function MultiJobUrlInput({ API_URL, accessToken, templates }: Props) {
  const [rawInput, setRawInput] = useState('');
  const [jobs, setJobs] = useState<ParsedJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    templates[0]?.id ?? 'builtin-modern'
  );

  const urls = rawInput
    .split(/[\n,]+/g)
    .map((s) => s.trim())
    .filter(Boolean);

  async function parseJobs() {
    if (!urls.length) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/jobs/parse`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ urls }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to parse jobs');
      }
      setJobs(data.jobs ?? []);
    } catch (e: any) {
      setError(e?.message || 'Failed to parse jobs');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
        <textarea
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={'Paste one or more job links, separated by commas or new lines.'}
          className="h-24 w-full resize-none rounded-xl bg-transparent px-2 py-2 text-sm outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select
          value={selectedTemplateId}
          onChange={(e) => setSelectedTemplateId(e.target.value)}
          className="w-48 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
        >
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={parseJobs}
          disabled={loading || !urls.length}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          {loading ? 'Parsing…' : 'Parse JDs'}
        </button>
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>

      {jobs.length > 0 && (
        <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-3">
          <div className="text-xs font-medium text-slate-500 mb-2">Parsed jobs</div>
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {jobs.map((job) => (
              <div
                key={job.url}
                className="rounded-xl border border-slate-100 bg-slate-50 p-2 text-xs text-slate-700"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold truncate">
                    {job.title || '(Title not found)'}
                  </div>
                  <span className="ml-2 text-[10px] text-slate-500 truncate">
                    {job.company}
                    {job.location ? ` • ${job.location}` : ''}
                  </span>
                </div>
                <div className="mt-1 line-clamp-2 text-[11px] text-slate-600">
                  {job.descriptionText || job.url}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

