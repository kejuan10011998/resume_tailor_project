/**
 * Normalize descriptionHtml when saving or displaying (Word/DOCX paste uses &nbsp; heavily).
 */
export function normalizeDescriptionHtmlForStorage(html: string): string {
  if (!html || typeof html !== 'string') return html;
  return html
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&#x0*A0;/gi, ' ');
}
