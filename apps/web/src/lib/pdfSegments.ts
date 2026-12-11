import type { PdfSegment, PdfBlock } from '@/components/editor/types';
export type { PdfSegment, PdfBlock };

/** Match a tag (open/close) or a run of text that doesn't start with < */
const TAG_OR_TEXT = /<(?:strong|b|em|i)\s*(?:\s[^>]*)?\/?>|<\/(?:strong|b|em|i)\s*>|[^<]+/gi;

/**
 * PDF/DOCX (and react-pdf) often collapse consecutive U+0020 spaces.
 * Keep the same visual count: first space stays ASCII, the rest become NBSP.
 */
export function preserveConsecutiveSpacesForPdfExport(text: string): string {
  return text.replace(/ {2,}/g, (run) => ' ' + '\u00A0'.repeat(run.length - 1));
}

function finalizeSegmentText(text: string): string {
  return preserveConsecutiveSpacesForPdfExport(text);
}

/**
 * Converts HTML (e.g. from descriptionHtml) into an array of styled segments
 * for react-pdf. Handles <b>, <strong>, <i>, <em>; other tags are stripped.
 */
export function htmlToPdfSegments(html: string): PdfSegment[] {
  if (!html || typeof html !== 'string') return [];

  html = decodeEntities(html);

  // Plain text: strip tags; keep multiple spaces and newlines (no \s+ collapse)
  let normalized = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  normalized = normalized.replace(/^\n+|\n+$/g, '');

  // If no bold/italic tags, return single text segment
  if (!/<(?:strong|b|em|i)\b/i.test(html)) {
    if (!normalized.length) return [];
    return [{ type: 'text', content: finalizeSegmentText(normalized) }];
  }

  // Strip all tags except strong/b/em/i so TAG_OR_TEXT only sees those and real text
  const onlyStyleTags = html.replace(
    /<(?!\/?(?:strong|b|em|i)\s*(?:\s|>))[^>]*>/gi,
    ' '
  );

  const segments: PdfSegment[] = [];
  let bold = 0;
  let italic = 0;

  const matches = onlyStyleTags.match(TAG_OR_TEXT) ?? [];
  for (const m of matches) {
    const lower = m.toLowerCase();
    if (lower === '</strong>' || lower === '</b>') {
      bold = Math.max(0, bold - 1);
      continue;
    }
    if (lower === '</em>' || lower === '</i>') {
      italic = Math.max(0, italic - 1);
      continue;
    }
    if (m.match(/^<\s*(strong|b)\b/i)) {
      bold += 1;
      continue;
    }
    if (m.match(/^<\s*(em|i)\b/i)) {
      italic += 1;
      continue;
    }
    // Text run — preserve multiple spaces; do not trim (keeps spaces around <strong> etc.)
    const text = m.replace(/<[^>]+>/g, ' ');
    if (!text.length) continue;
    const type: PdfSegment['type'] =
      bold > 0 && italic > 0 ? 'boldItalic' : bold > 0 ? 'bold' : italic > 0 ? 'italic' : 'text';
    segments.push({ type, content: finalizeSegmentText(text) });
  }

  return segments;
}

/** Decode common HTML entities (incl. nbsp from Word/DOCX paste). */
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

function parseAlign(attrs: string): PdfBlock['align'] {
  const alignMatch = attrs.match(/text-align:\s*(\w+)/i);
  const rawAlign = alignMatch ? alignMatch[1].toLowerCase() : '';
  return rawAlign === 'center' ||
    rawAlign === 'right' ||
    rawAlign === 'justify' ||
    rawAlign === 'left'
    ? (rawAlign as PdfBlock['align'])
    : undefined;
}

/** Empty line → single nbsp so the line still takes vertical space in preview/export. */
function lineToSegments(segments: PdfSegment[]): PdfSegment[] {
  if (segments.length === 0 || !segments.some((s) => s.content.trim())) {
    return [{ type: 'text', content: '\u00A0' }];
  }
  return segments;
}

function contentToLines(content: string): PdfSegment[][] {
  return content
    .split(/<br\s*\/?>/gi)
    .map((line) => lineToSegments(htmlToPdfSegments(line)));
}

function pushParagraphBlocks(
  blocks: PdfBlock[],
  attrs: string,
  content: string,
  listMarker?: string,
) {
  const lines = contentToLines(content);
  if (lines.length === 0) return;
  blocks.push({
    align: parseAlign(attrs),
    lines,
    ...(listMarker ? { listMarker } : {}),
  });
}

function pushListItemBlocks(blocks: PdfBlock[], liHtml: string, listMarker: string) {
  const paras: { attrs: string; content: string }[] = [];
  const paraRegex = /<p\b([^>]*)>([\s\S]*?)<\/p\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = paraRegex.exec(liHtml)) !== null) {
    paras.push({ attrs: m[1], content: m[2] });
  }
  if (paras.length > 0) {
    paras.forEach((p, i) => {
      pushParagraphBlocks(blocks, p.attrs, p.content, i === 0 ? listMarker : undefined);
    });
    return;
  }
  // Bare <li> text (no inner <p>)
  const cleaned = liHtml.replace(/<\/?(?:div|span)[^>]*>/gi, '');
  pushParagraphBlocks(blocks, '', cleaned, listMarker);
}

/**
 * Converts descriptionHtml into blocks (paragraphs with alignment and line breaks)
 * for react-pdf. Preserves <p>, lists (<ul>/<ol>/<li>), <br>, and <strong>/<em>.
 */
export function htmlToPdfBlocks(html: string): PdfBlock[] {
  if (!html || typeof html !== 'string') return [];

  const decoded = decodeEntities(html);
  const blocks: PdfBlock[] = [];

  // Walk top-level <ul>, <ol>, and <p> in document order.
  const topRegex = /<(ul|ol|p)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  let m: RegExpExecArray | null;
  let matched = false;
  while ((m = topRegex.exec(decoded)) !== null) {
    matched = true;
    const tag = m[1].toLowerCase();
    const attrs = m[2] ?? '';
    const inner = m[3] ?? '';

    if (tag === 'ul' || tag === 'ol') {
      const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi;
      let li: RegExpExecArray | null;
      let index = 0;
      while ((li = liRegex.exec(inner)) !== null) {
        index += 1;
        const marker = tag === 'ul' ? '• ' : `${index}. `;
        pushListItemBlocks(blocks, li[1] ?? '', marker);
      }
      continue;
    }

    pushParagraphBlocks(blocks, attrs, inner);
  }

  if (matched) return blocks;

  // No top-level p/ul/ol: treat whole thing as one paragraph, split by <br>
  const lines = contentToLines(decoded);
  if (lines.length > 0) blocks.push({ lines });
  return blocks;
}
