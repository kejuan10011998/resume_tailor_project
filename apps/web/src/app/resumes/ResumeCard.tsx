'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  MoreVertical,
  Pencil,
  Copy,
  Trash2,
  Loader2,
  FileText,
} from 'lucide-react';
import { ResumePreview } from '@/components/renderer/ResumePreview';
import type { ResumeDocument, TemplateSchema } from '@/components/editor/types';
import { API_URL } from '@/lib/api';

function relativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins} min ago`;
  if (diffHours < 24) return `${diffHours} hr${diffHours !== 1 ? 's' : ''} ago`;
  if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
  return date.toLocaleDateString();
}

export type ResumeCardItem = {
  id: string;
  name?: string | null;
  createdAt: string;
  templateName?: string;
  /** When true, editing and duplication are blocked until the user renews or deletes extras. */
  planLocked?: boolean;
};

type PlanLimitProps = {
  resumesRemaining: number | null;
  resumeLimit: number | null;
  isAdmin: boolean;
  onPlanLimitReached: () => void;
};

type Props = {
  item: ResumeCardItem;
  accessToken: string;
  previewRefreshKey?: number;
  onDeleted: () => void;
  onDuplicated: () => void;
  onRenamed: (id: string, name: string) => void;
  /** Plan limit for duplicate validation. If provided, duplicate is blocked when at limit and onPlanLimitReached is called. */
  planLimit?: PlanLimitProps | null;
};

export function ResumeCard({
  item,
  accessToken,
  previewRefreshKey = 0,
  onDeleted,
  onDuplicated,
  onRenamed,
  planLimit,
}: Props) {
  const [preview, setPreview] = useState<{
    schema: TemplateSchema;
    document: ResumeDocument;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editNameOpen, setEditNameOpen] = useState(false);
  const [editNameValue, setEditNameValue] = useState(item.name ?? '');
  const [actionLoading, setActionLoading] = useState<'duplicate' | 'delete' | null>(null);

  const headers = () =>
    accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;

  useEffect(() => {
    if (item.planLocked) {
      setLoading(false);
      setPreview(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    async function load() {
      try {
        const res = await fetch(`${API_URL}/api/resumes/${item.id}`, {
          headers: headers(),
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.schema && data.document && data.document.header) {
          setPreview({ schema: data.schema, document: data.document });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [item.id, accessToken, previewRefreshKey, item.planLocked]);

  const handleDuplicate = useCallback(async () => {
    if (planLimit && !planLimit.isAdmin && planLimit.resumeLimit != null && planLimit.resumesRemaining === 0) {
      planLimit.onPlanLimitReached();
      setMenuOpen(false);
      return;
    }
    setActionLoading('duplicate');
    try {
      const res = await fetch(`${API_URL}/api/resumes/${item.id}/duplicate`, {
        method: 'POST',
        headers: headers(),
      });
      if (res.ok) {
        onDuplicated();
      } else if (res.status === 402) {
        planLimit?.onPlanLimitReached();
      }
    } finally {
      setActionLoading(null);
      setMenuOpen(false);
    }
  }, [item.id, accessToken, onDuplicated, planLimit]);

  const handleDelete = useCallback(async () => {
    if (!confirm('Delete this resume? This cannot be undone.')) return;
    setActionLoading('delete');
    try {
      const res = await fetch(`${API_URL}/api/resumes/${item.id}`, {
        method: 'DELETE',
        headers: headers(),
      });
      if (res.ok) onDeleted();
    } finally {
      setActionLoading(null);
      setMenuOpen(false);
    }
  }, [item.id, accessToken, onDeleted]);

  const handleSaveName = useCallback(async () => {
    const name = editNameValue.trim() || undefined;
    const res = await fetch(`${API_URL}/api/resumes/${item.id}`, {
      method: 'PATCH',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name ?? null }),
    });
    if (res.ok) {
      onRenamed(item.id, name ?? '');
      setEditNameValue(name ?? '');
      setEditNameOpen(false);
    }
    setMenuOpen(false);
  }, [item.id, accessToken, editNameValue, onRenamed]);

  const displayName = item.name?.trim() || `Resume ${item.id.slice(0, 6)}`;
  const createdDate = new Date(item.createdAt);

  const previewInner = (
    <>
      {loading ? (
        <div className="flex flex-1 items-center justify-center text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      ) : preview ? (
        <div className="flex w-full justify-center overflow-hidden">
          <ResumePreview schema={preview.schema} document={preview.document} thumbnail />
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-slate-400">
          <FileText className="h-12 w-12" />
        </div>
      )}
    </>
  );

  return (
    <div
      className={`flex flex-col rounded-xl border bg-white shadow-sm transition-shadow ${
        item.planLocked ? 'border-amber-200 opacity-95' : 'border-slate-200 hover:shadow-md'
      }`}
    >
      {/* Preview area - click goes to edit when not plan-locked */}
      {item.planLocked ? (
        <div className="relative flex min-h-[300px] flex-col items-center justify-center overflow-hidden rounded-t-xl bg-slate-100 py-3">
          {previewInner}
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/55 px-4 text-center">
            <p className="text-sm font-semibold text-white">Over your plan limit</p>
            <p className="mt-1 text-xs text-slate-200">
              Renew your subscription or delete this resume to unlock older slots.
            </p>
          </div>
        </div>
      ) : (
        <Link
          href={`/resumes/${item.id}`}
          className="flex min-h-[300px] flex-col items-center justify-center overflow-hidden rounded-t-xl bg-slate-50 py-3"
        >
          {previewInner}
        </Link>
      )}

      {/* Title + metadata + kebab */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-slate-900">
            {displayName}
          </div>
          <div className="text-xs text-slate-500">
            {relativeTime(createdDate)} • A4
          </div>
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="More actions"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-10"
                aria-hidden
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                {!item.planLocked ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditNameValue(displayName);
                      setEditNameOpen(true);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-4 w-4" />
                    Edit title
                  </button>
                ) : null}
                {!item.planLocked ? (
                  <button
                    type="button"
                    onClick={handleDuplicate}
                    disabled={!!actionLoading}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Copy className="h-4 w-4" />
                    Duplicate
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={!!actionLoading}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Edit title modal */}
      {editNameOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-900">Edit title</h3>
            <input
              type="text"
              value={editNameValue}
              onChange={(e) => setEditNameValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="Resume name"
              autoFocus
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditNameOpen(false)}
                className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveName}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
