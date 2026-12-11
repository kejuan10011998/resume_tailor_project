import { normalizeDescriptionHtmlForStorage } from './normalizeDescriptionHtml';

function decodeEntities(html: string): string {
  return html
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&#x0*A0;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function escapeTextToHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Summary is stored as a string historically (plain text). We now allow HTML like descriptionHtml.
 * This helper:
 * - decodes entity-escaped HTML (e.g. "&lt;p&gt;")
 * - if it contains tags, returns normalized HTML
 * - otherwise wraps plain text into <p> and preserves line breaks with <br />
 */
export function summaryToDisplayHtml(summary: string | null | undefined): string {
  const raw = String(summary ?? '');
  const decoded = decodeEntities(raw).trim();
  if (!decoded) return '<p></p>';

  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(decoded);
  if (looksLikeHtml) return normalizeDescriptionHtmlForStorage(decoded);

  return `<p>${escapeTextToHtml(decoded).replace(/\n/g, '<br />')}</p>`;
}

