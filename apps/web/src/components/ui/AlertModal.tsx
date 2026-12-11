'use client';

import { useLayoutEffect, useRef, useState } from 'react';

const GAP = 8;
const PAD = 8;

type Props = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  danger?: boolean;
  /** When set, the modal is positioned just below this element instead of centered. */
  anchorRef?: React.RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onCancel: () => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function AlertModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  loading = false,
  danger = false,
  anchorRef,
  onConfirm,
  onCancel,
}: Props) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    if (!anchorRef?.current || !modalRef.current) {
      setPosition(null);
      return;
    }
    function update() {
      const anchor = anchorRef?.current;
      const modal = modalRef.current;
      if (!anchor || !modal) return;
      const ar = anchor.getBoundingClientRect();
      const mr = modal.getBoundingClientRect();
      let top = ar.bottom + GAP;
      let left = ar.left + ar.width / 2 - mr.width / 2;
      if (top + mr.height > window.innerHeight - PAD) top = ar.top - mr.height - GAP;
      if (top < PAD) top = PAD;
      left = clamp(left, PAD, window.innerWidth - mr.width - PAD);
      setPosition({ top, left });
    }
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open, anchorRef]);

  if (!open) return null;

  const anchored = Boolean(anchorRef?.current && position);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4">
      <div
        ref={modalRef}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
        style={
          anchored
            ? {
                position: 'fixed',
                top: position!.top,
                left: position!.left,
                margin: 0,
              }
            : undefined
        }
      >
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <p className="mt-2 text-sm text-slate-600">{message}</p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={[
              'rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-60',
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-slate-900 hover:bg-slate-800',
            ].join(' ')}
          >
            {loading ? 'Please wait…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
