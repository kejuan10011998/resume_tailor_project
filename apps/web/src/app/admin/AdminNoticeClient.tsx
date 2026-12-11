'use client';

import { useCallback, useEffect, useState } from 'react';
import { Megaphone, Pencil, Trash2, Loader2 } from 'lucide-react';
import { SectionCard } from '@/components/ui/SectionCard';
import { btnDanger, btnPrimary, btnSecondary, inputBase } from '@/components/ui/tokens';
import { cn } from '@/lib/cn';

export type DashboardNoticeDto = {
  id: string;
  title: string;
  body: string;
  published: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

type Props = {
  apiUrl: string;
  accessToken: string;
};

export function AdminNoticeClient({ apiUrl, accessToken }: Props) {
  const [notices, setNotices] = useState<DashboardNoticeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [published, setPublished] = useState(true);
  const [sortOrder, setSortOrder] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editPublished, setEditPublished] = useState(true);
  const [editSortOrder, setEditSortOrder] = useState(0);

  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/notices`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
      if (!res.ok) throw new Error(await res.text());
      const data = (await res.json()) as { notices: DashboardNoticeDto[] };
      setNotices(data.notices ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load notices');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/notices`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          published,
          sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? 'Create failed');
      }
      setTitle('');
      setBody('');
      setPublished(true);
      setSortOrder(0);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(n: DashboardNoticeDto) {
    setEditingId(n.id);
    setEditTitle(n.title);
    setEditBody(n.body);
    setEditPublished(n.published);
    setEditSortOrder(n.sortOrder);
  }

  async function saveEdit(id: string) {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/notices/${id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          title: editTitle.trim(),
          body: editBody.trim(),
          published: editPublished,
          sortOrder: editSortOrder,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? 'Save failed');
      }
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (!confirm('Delete this notice?')) return;
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/admin/notices/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error('Delete failed');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed');
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 text-sm text-indigo-950">
        <div className="flex items-start gap-2">
          <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
          <p>
            Published notices appear in the <strong>right column</strong> on the user{' '}
            <strong>/dashboard</strong> (news panel above usage stats). Use lower sort order first.
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      ) : null}

      <SectionCard title="New notice" description="Publish an update to the user dashboard.">
        <form onSubmit={handleCreate} className="space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Title</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={cn(inputBase, 'mt-1 w-full')}
              placeholder="e.g. Scheduled maintenance"
              maxLength={200}
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Body</span>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              className={cn(inputBase, 'mt-1 w-full resize-y')}
              placeholder="Plain text. Line breaks are preserved."
            />
          </label>
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="rounded border-slate-300" />
              Published (visible on dashboard)
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <span className="text-xs font-medium text-slate-500">Sort</span>
              <input
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(parseInt(e.target.value, 10) || 0)}
                className={cn(inputBase, 'w-24 px-2 py-1')}
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving || !title.trim() || !body.trim()}
            className={btnPrimary}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Add notice
          </button>
        </form>
      </SectionCard>

      <SectionCard title="All notices" description="Edit publishing status, ordering, and content.">
        {loading ? (
          <div className="mt-6 flex justify-center py-12 text-slate-500">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : notices.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No notices yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {notices.map((n) => (
              <li key={n.id} className="py-4 first:pt-0">
                {editingId === n.id ? (
                  <div className="space-y-3">
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className={cn(inputBase, 'w-full font-medium')}
                    />
                    <textarea
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      rows={4}
                      className={cn(inputBase, 'w-full resize-y')}
                    />
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={editPublished}
                          onChange={(e) => setEditPublished(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        Published
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm">
                        Sort
                        <input
                          type="number"
                          value={editSortOrder}
                          onChange={(e) => setEditSortOrder(parseInt(e.target.value, 10) || 0)}
                          className={cn(inputBase, 'w-20 px-2 py-1')}
                        />
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void saveEdit(n.id)}
                        disabled={saving}
                        className={cn(btnPrimary, 'px-3 py-1.5')}
                      >
                        Save
                      </button>
                      <button type="button" onClick={() => setEditingId(null)} className={cn(btnSecondary, 'px-3 py-1.5')}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{n.title}</span>
                        {!n.published ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-medium text-amber-900">Draft</span>
                        ) : null}
                        <span className="text-2xs text-slate-400">sort {n.sortOrder}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{n.body}</p>
                      <p className="mt-2 text-2xs text-slate-400">
                        Updated {new Date(n.updatedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(n)}
                        className={cn(btnSecondary, 'p-2')}
                        title="Edit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(n.id)}
                        className={cn(btnDanger, 'p-2')}
                        title="Delete"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
