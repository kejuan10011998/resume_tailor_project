/** Contact line kinds mirrored from the web app for PDF/DOCX export. */
export type ContactIconKind =
  | 'email'
  | 'phone'
  | 'location'
  | 'github'
  | 'linkedin'
  | 'orcid'
  | 'website'
  | 'link';

export type ContactLineItem = {
  kind: ContactIconKind;
  value: string;
};

function hostOf(raw: string): string {
  const s = raw.trim();
  try {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    return new URL(withProto).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

export function classifyContactLink(url: string): ContactIconKind {
  const host = hostOf(url);
  if (!host) return 'link';
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
  if (host === 'orcid.org' || host.endsWith('.orcid.org')) return 'orcid';
  // github.io pages are personal sites → globe, not the GitHub mark
  return 'website';
}

export function buildContactLineItems(header: {
  email?: string;
  phone?: string;
  location?: string;
  links?: string[];
}): ContactLineItem[] {
  return [
    ...(header.email ? [{ kind: 'email' as const, value: header.email }] : []),
    ...(header.phone ? [{ kind: 'phone' as const, value: header.phone }] : []),
    ...(header.location ? [{ kind: 'location' as const, value: header.location }] : []),
    ...(header.links ?? []).map((url) => ({
      kind: classifyContactLink(url),
      value: url,
    })),
  ];
}

/** Glyphs/labels for DOCX when Design separator is "icon". */
export function contactIconGlyph(kind: ContactIconKind): string {
  switch (kind) {
    case 'email':
      return '✉ ';
    case 'phone':
      return '☎ ';
    case 'location':
      return '⌖ ';
    case 'github':
      return 'GH ';
    case 'linkedin':
      return 'in ';
    case 'orcid':
      return 'iD ';
    case 'website':
      return '🌐 ';
    default:
      return '🔗 ';
  }
}

/** WinAnsi-safe prefixes for pdf-lib standard fonts. */
export function contactIconAsciiPrefix(kind: ContactIconKind): string {
  switch (kind) {
    case 'email':
      return '@ ';
    case 'phone':
      return 'T ';
    case 'location':
      return '* ';
    case 'github':
      return 'GH ';
    case 'linkedin':
      return 'LI ';
    case 'orcid':
      return 'ID ';
    case 'website':
      return 'W ';
    default:
      return '> ';
  }
}
