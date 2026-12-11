'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { API_URL, getApiHeaders } from '@/lib/api';
import { Plus, X } from 'lucide-react';

const DEFAULT_TEMPLATE_ID = 'builtin-modern';
const TAILOR_USER_PROMPT_MAX = 5000;

type Props = {
  className?: string;
};

export function GenerateResumeDialog({ className }: Props) {
  const router = useRouter();
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [tailorUserPrompt, setTailorUserPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      setError('You must be signed in.');
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Resume name is required.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const listRes = await fetch(`${API_URL}/api/resumes`, {
        headers: getApiHeaders(accessToken),
      });
      if (listRes.ok) {
        const { resumes } = (await listRes.json()) as { resumes?: Array<{ name?: string | null }> };
        const existingNames = (resumes ?? []).map((r) => (r.name ?? '').trim().toLowerCase()).filter(Boolean);
        if (existingNames.includes(trimmed.toLowerCase())) {
          setError('A resume with this name already exists. Please choose a unique name.');
          setLoading(false);
          return;
        }
      }

      const promptTrim = tailorUserPrompt.trim().slice(0, TAILOR_USER_PROMPT_MAX);
      const res = await fetch(`${API_URL}/api/resumes`, {
        method: 'POST',
        headers: getApiHeaders(accessToken),
        body: JSON.stringify({
          templateId: DEFAULT_TEMPLATE_ID,
          name: trimmed,
          ...(promptTrim.length ? { tailorUserPrompt: promptTrim } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) {
        setError(data?.error || 'Failed to create resume');
        setLoading(false);
        return;
      }
      if (data.id) {
        setOpen(false);
        setName('');
        setTailorUserPrompt('');
        router.push(`/resumes/${data.id}`);
        return;
      }
      setError('Failed to create resume');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          'inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700'
        }
      >
        <Plus className="h-4 w-4" />
        Generate Resume
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">New resume</h2>
              <button
                type="button"
                onClick={() => {
                  if (!loading) {
                    setOpen(false);
                    setName('');
                    setTailorUserPrompt('');
                    setError('');
                  }
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Enter a unique name for this resume. You’ll be taken to the editor after creating it. Optional tailoring
              preferences are stored with this resume and used on the Generate page.
            </p>
            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="resume-name" className="block text-sm font-medium text-slate-700">
                  Resume name
                </label>
                <input
                  id="resume-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError('');
                  }}
                  placeholder="e.g. Software Engineer 2025"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                  disabled={loading}
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="resume-tailor-prompt" className="block text-sm font-medium text-slate-700">
                  Optional tailoring preferences (generate page)
                </label>
                <textarea
                  id="resume-tailor-prompt"
                  value={tailorUserPrompt}
                  onChange={(e) => setTailorUserPrompt(e.target.value.slice(0, TAILOR_USER_PROMPT_MAX))}
                  placeholder="Low-priority hints for the tailoring model when you use this resume on Generate."
                  rows={4}
                  maxLength={TAILOR_USER_PROMPT_MAX}
                  disabled={loading}
                  className="mt-1 w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="mt-1 text-xs text-slate-400">
                  {tailorUserPrompt.length}/{TAILOR_USER_PROMPT_MAX} · sanitized on save
                </p>
              </div>
              {error && (
                <p className="text-sm text-red-600" role="alert">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!loading) {
                      setOpen(false);
                      setName('');
                      setTailorUserPrompt('');
                      setError('');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  disabled={loading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !name.trim()}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {loading ? 'Creating…' : 'Create & open'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
