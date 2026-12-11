'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, Loader2, X } from 'lucide-react';

export type NoticeWithRead = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  read: boolean;
};

type Props = {
  apiUrl: string;
  accessToken: string;
  /** Open modal on first load when there are unread notices */
  autoOpenWhenUnread?: boolean;
};

export function DashboardNewsBell({ apiUrl, accessToken, autoOpenWhenUnread = true }: Props) {
  const [notices, setNotices] = useState<NoticeWithRead[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/notices`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Failed to load notices');
      const data = (await res.json()) as {
        notices?: NoticeWithRead[];
        unreadCount?: number;
      };
      const list = data.notices ?? [];
      setNotices(list);
      setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : list.filter((n) => !n.read).length);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
      setNotices([]);
      setUnreadCount(0);
    } finally {
      setLoading(false);
    }
  }, [apiUrl, accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const [didAutoOpen, setDidAutoOpen] = useState(false);
  useEffect(() => {
    if (!autoOpenWhenUnread || didAutoOpen || loading) return;
    setDidAutoOpen(true);
    if (unreadCount > 0) setOpen(true);
  }, [autoOpenWhenUnread, didAutoOpen, loading, unreadCount]);

  async function markRead(ids: string[]) {
    if (ids.length === 0) return;
    setMarking(true);
    setError('');
    try {
      const res = await fetch(`${apiUrl}/api/notices/mark-read`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ noticeIds: ids }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? 'Failed to mark as read');
      }
      await load();
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setMarking(false);
    }
  }

  const unreadIds = notices.filter((n) => !n.read).map((n) => n.id);

  return (
    <>
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void load();
          }}
          className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          aria-label={unreadCount > 0 ? `News, ${unreadCount} unread` : 'News'}
        >
          <Bell className="h-4 w-4" />
          {!loading && unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          ) : null}
        </button>
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-news-title"
        >
          <button
            type="button"
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setOpen(false)}
            aria-label="Close"
          />
          <div className="relative z-[101] flex max-h-[min(560px,85vh)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 id="dashboard-news-title" className="text-lg font-bold text-slate-900">
                  News &amp; updates
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {unreadCount > 0 ? (
                    <>
                      <span className="font-semibold text-rose-600">{unreadCount}</span> unread
                    </>
                  ) : (
                    'You’re up to date'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {error ? (
                <p className="text-sm text-red-600">{error}</p>
              ) : loading ? (
                <div className="flex justify-center py-12 text-slate-400">
                  <Loader2 className="h-8 w-8 animate-spin" />
                </div>
              ) : notices.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No announcements yet.</p>
              ) : (
                <ul className="space-y-4">
                  {notices.map((n) => (
                    <li
                      key={n.id}
                      className={`rounded-xl border px-4 py-3 ${
                        n.read ? 'border-slate-100 bg-slate-50/80' : 'border-indigo-100 bg-indigo-50/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{n.title}</span>
                        {!n.read ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-2xs font-semibold uppercase text-rose-800">
                            New
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{n.body}</p>
                      <div className="mt-2 text-2xs text-slate-400">
                        {new Date(n.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              {unreadIds.length > 0 ? (
                <button
                  type="button"
                  disabled={marking}
                  onClick={() => void markRead(unreadIds)}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {marking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Mark all as read
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
