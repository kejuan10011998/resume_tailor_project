export function htmlToBullets(html: string): string[] {
  if (!html?.trim()) return [];
  // Very small, dependency-free extraction for preview:
  // - grab <li> items if present
  // - otherwise split by newlines and treat each line as a bullet
  const li = Array.from(html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)).map((m) =>
    stripTags(m[1]).trim()
  );
  const fromLi = li.filter(Boolean);
  if (fromLi.length > 0) return fromLi;

  const text = stripTags(html)
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (!text) return [];
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripTags(input: string): string {
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

