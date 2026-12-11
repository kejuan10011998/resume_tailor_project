/**
 * Plain text for skills table cells — strips HTML, keeps words (comma-friendly for lists).
 * Kept in sync with apps/api/src/lib/skillDescriptionPlain.ts
 */
export function skillDescriptionPlainText(html: string | undefined): string {
  if (!html || typeof html !== 'string') return '';
  const decoded = html
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&#x0*A0;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return decoded
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<\/div>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
}
