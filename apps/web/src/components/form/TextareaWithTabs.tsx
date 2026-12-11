'use client';

import { forwardRef } from 'react';

type Props = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  /** String inserted when user presses Tab (defaults to 4 spaces). */
  indent?: string;
};

export const TextareaWithTabs = forwardRef<HTMLTextAreaElement, Props>(
  function TextareaWithTabs({ indent = '    ', onKeyDown, style, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        {...props}
        style={{ tabSize: 4, ...(style ?? {}) }}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const el = e.currentTarget;
            const start = el.selectionStart ?? 0;
            const end = el.selectionEnd ?? 0;
            const value = el.value ?? '';

            const next = value.slice(0, start) + indent + value.slice(end);
            el.value = next;
            const nextPos = start + indent.length;
            el.selectionStart = nextPos;
            el.selectionEnd = nextPos;

            // Fire a native input event so React sees the change.
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return;
          }
          onKeyDown?.(e);
        }}
      />
    );
  }
);

