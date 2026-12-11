/** Contact line kinds used for icon pickers in HTML + PDF preview/export. */
export type ContactIconKind =
  | 'email'
  | 'phone'
  | 'location'
  | 'github'
  | 'linkedin'
  | 'orcid'
  | 'website'
  | 'link';

export type ContactIconSize = 'xs' | 's' | 'm' | 'l' | 'xl';

export type ContactLineItem = {
  kind: ContactIconKind;
  value: string;
};

/** Map Design icon size to SVG pixel size (react-pdf / inline). */
export function contactIconPixelSize(size: ContactIconSize | undefined): number {
  switch (size) {
    case 'xs':
      return 8;
    case 's':
      return 9;
    case 'm':
      return 11;
    case 'l':
      return 13;
    case 'xl':
      return 16;
    default:
      return 11;
  }
}

/** Outer box size for styled icon containers. */
export function contactIconBoxPixelSize(size: ContactIconSize | undefined): number {
  switch (size) {
    case 'xs':
      return 14;
    case 's':
      return 16;
    case 'm':
      return 18;
    case 'l':
      return 22;
    case 'xl':
      return 26;
    default:
      return 18;
  }
}

function hostOf(raw: string): string {
  const s = raw.trim();
  try {
    const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    return new URL(withProto).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

/** Classify a free-form link URL into a specific contact icon kind. */
export function classifyContactLink(url: string): ContactIconKind {
  const host = hostOf(url);
  if (!host) return 'link';
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
  if (host === 'orcid.org' || host.endsWith('.orcid.org')) return 'orcid';
  // github.io pages are personal sites → globe, not the GitHub mark
  return 'website';
}

/** Build ordered contact line items from resume header fields. */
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
