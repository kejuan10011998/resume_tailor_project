'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { API_URL, getApiHeaders } from '@/lib/api';
import { Plus, X } from 'lucide-react';

function defaultTemplateSchema(name: string) {
  return {
    name,
    sections: [
      { id: 'header', type: 'header', label: 'Header', order: 0, visible: true },
      { id: 'summary', type: 'summary', label: 'Summary', order: 1, visible: true },
      { id: 'experience', type: 'experience', label: 'Experience', order: 2, visible: true },
      { id: 'education', type: 'education', label: 'Education', order: 3, visible: true },
      { id: 'skills', type: 'skills', label: 'Skills', order: 4, visible: true },
    ],
    style: {
      fontFamilyHeader: 'Helvetica',
      fontFamilyContent: 'Helvetica',
      fontSize: 11,
      primaryColor: '#2563eb',
      secondaryColor: '#0f172a',
      spacing: 8,
      layout: 'single-column',
    },
  };
}

export function CreateTemplateDialog({
  variant = 'primary',
  defaultName = 'New Template',
  className,
}: {
  variant?: 'primary' | 'secondary' | 'ghost';
  defaultName?: string;
  className?: string;
}) {
  const router = useRouter();
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');

  const buttonClass = useMemo(() => {
    const base =
      'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition';
    if (variant === 'primary') return `${base} bg-indigo-600 text-white hover:bg-indigo-700`;
    if (variant === 'secondary')
      return `${base} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50`;
    return `${base} text-slate-700 hover:bg-slate-100`;
  }, [variant]);

  async function create() {
    if (!accessToken) {
      setError('You must be signed in.');
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Template name is required.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/templates`, {
        method: 'POST',
        headers: getApiHeaders(accessToken),
        body: JSON.stringify({
          name: trimmed,
          schema: defaultTemplateSchema(trimmed),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Failed to create template');
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError('Network error creating template');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={[buttonClass, className].filter(Boolean).join(' ')}
      >
        <Plus className="h-4 w-4" />
        Create Template
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            aria-label="Close"
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-lg font-semibold">Create Template</div>
                <div className="text-sm text-slate-500">
                  Start from a clean ATS-friendly base.
                </div>
              </div>
              <button
                aria-label="Close"
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <label className="text-sm font-medium" htmlFor="templateName">
                Template name
              </label>
              <input
                id="templateName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Modern Pro"
              />
              {error && (
                <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={loading}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                onClick={create}
              >
                {loading ? 'Creating…' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

