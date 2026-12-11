/**
 * Parse descriptionHtml into blocks/lines/segments for PDF and DOCX export.
 * Kept in sync with web app's pdfSegments (paragraphs, lists, <br>, bold/italic, alignment).
 */

export type PdfSegment =
  | { type: 'text'; content: string }
  | { type: 'bold'; content: string }
  | { type: 'italic'; content: string }
  | { type: 'boldItalic'; content: string };

export type PdfBlock = {
  align?: 'left' | 'center' | 'right' | 'justify';
  lines: PdfSegment[][];
  /** Prefix for the first line (e.g. "• " / "1. ") when sourced from a list item. */
  listMarker?: string;
};

const TAG_OR_TEXT =
  /<(?:strong|b|em|i)\s*(?:\s[^>]*)?\/?>|<\/(?:strong|b|em|i)\s*>|[^<]+/gi;

/** PDF/DOCX collapse consecutive U+0020; keep width with NBSP after first space in each run. */
function preserveConsecutiveSpacesForPdfExport(text: string): string {
  return text.replace(/ {2,}/g, (run) => ' ' + '\u00A0'.repeat(run.length - 1));
}

function finalizeSegmentText(text: string): string {
  return preserveConsecutiveSpacesForPdfExport(text);
}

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

export function htmlToPdfSegments(html: string): PdfSegment[] {
  if (!html || typeof html !== 'string') return [];

  html = decodeEntities(html);

  let normalized = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  normalized = normalized.replace(/^\n+|\n+$/g, '');

  if (!/<(?:strong|b|em|i)\b/i.test(html)) {
    if (!normalized.length) return [];
    return [{ type: 'text', content: finalizeSegmentText(normalized) }];
  }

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
    const text = m.replace(/<[^>]+>/g, ' ');
    if (!text.length) continue;
    const type: PdfSegment['type'] =
      bold > 0 && italic > 0 ? 'boldItalic' : bold > 0 ? 'bold' : italic > 0 ? 'italic' : 'text';
    segments.push({ type, content: finalizeSegmentText(text) });
  }

  return segments;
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
  const cleaned = liHtml.replace(/<\/?(?:div|span)[^>]*>/gi, '');
  pushParagraphBlocks(blocks, '', cleaned, listMarker);
}

export function htmlToPdfBlocks(html: string): PdfBlock[] {
  if (!html || typeof html !== 'string') return [];

  const decoded = decodeEntities(html);
  const blocks: PdfBlock[] = [];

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

  const lines = contentToLines(decoded);
  if (lines.length > 0) blocks.push({ lines });
  return blocks;
}
