import type { SectionConfig } from '@/components/editor/types';

/** Professional section-heading icon ids (Lucide-style, used in picker + preview). */
export const SECTION_ICON_IDS = [
  'user',
  'briefcase',
  'book',
  'graduation',
  'star',
  'code',
  'wrench',
  'folder',
  'award',
  'mail',
  'phone',
  'globe',
  'file-text',
  'lightbulb',
  'building',
  'languages',
  'flask',
  'rocket',
] as const;

export type SectionIconId = (typeof SECTION_ICON_IDS)[number];

export function isSectionIconId(value: string | undefined): value is SectionIconId {
  return !!value && (SECTION_ICON_IDS as readonly string[]).includes(value);
}

/** Default glyph id when Design → Section headings → Icons is Outline/Filled. */
export function defaultSectionIconForType(
  type: SectionConfig['type'] | string | undefined,
): SectionIconId {
  switch (type) {
    case 'header':
      return 'user';
    case 'summary':
      return 'file-text';
    case 'experience':
      return 'briefcase';
    case 'education':
      return 'graduation';
    case 'skills':
      return 'code';
    case 'projects':
      return 'folder';
    case 'certifications':
      return 'award';
    default:
      return 'star';
  }
}

/**
 * Resolve which icon to draw for a section heading.
 * Design Icons = None → hide. Otherwise use the section's icon, or a type default.
 */
export function resolveSectionHeadingIcon(
  section: Pick<SectionConfig, 'type' | 'id' | 'icon'> | undefined,
  iconMode: 'none' | 'outline' | 'filled' | undefined,
  fallbackTypeOrId?: string,
): SectionIconId | undefined {
  if ((iconMode ?? 'outline') === 'none') return undefined;
  if (section?.icon && isSectionIconId(section.icon)) return section.icon;
  // Legacy ids still resolve
  if (section?.icon === 'book') return 'book';
  if (section?.icon) return defaultSectionIconForType(section.type);
  return defaultSectionIconForType(section?.type ?? fallbackTypeOrId);
}

/** Lucide-compatible SVG path data (viewBox 0 0 24 24) for PDF rendering. */
export const SECTION_ICON_SVG: Record<
  SectionIconId,
  { paths: string[]; circles?: Array<{ cx: number; cy: number; r: number }>; fillPaths?: string[] }
> = {
  user: {
    paths: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'],
    circles: [{ cx: 12, cy: 7, r: 4 }],
  },
  briefcase: {
    paths: [
      'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16',
      'M2 7h20v13a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7z',
    ],
  },
  book: {
    paths: [
      'M4 19.5A2.5 2.5 0 0 1 6.5 17H20',
      'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
    ],
  },
  graduation: {
    paths: [
      'M22 10v6M2 10l10-5 10 5-10 5z',
      'M6 12v5c3 3 9 3 12 0v-5',
    ],
  },
  star: {
    paths: [
      'M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l6.91-1.01L12 2z',
    ],
  },
  code: {
    paths: ['M16 18l6-6-6-6', 'M8 6l-6 6 6 6'],
  },
  wrench: {
    paths: [
      'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
    ],
  },
  folder: {
    paths: ['M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z'],
  },
  award: {
    paths: ['M8.21 13.89L7 23l5-3 5 3-1.21-9.12'],
    circles: [{ cx: 12, cy: 8, r: 6 }],
  },
  mail: {
    paths: ['M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z', 'M22 6l-10 7L2 6'],
  },
  phone: {
    paths: [
      'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z',
    ],
  },
  globe: {
    paths: ['M2 12h20', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
    circles: [{ cx: 12, cy: 12, r: 10 }],
  },
  'file-text': {
    paths: [
      'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
      'M14 2v6h6',
      'M16 13H8',
      'M16 17H8',
      'M10 9H8',
    ],
  },
  lightbulb: {
    paths: [
      'M9 18h6',
      'M10 22h4',
      'M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14',
    ],
  },
  building: {
    paths: [
      'M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18',
      'M6 12h4',
      'M14 12h4',
      'M6 16h4',
      'M14 16h4',
      'M6 8h4',
      'M14 8h4',
      'M2 22h20',
    ],
  },
  languages: {
    paths: [
      'M5 8l6 6',
      'M4 14l6-6 2-3',
      'M2 5h12',
      'M7 2h1',
      'M22 22l-5-10-5 10',
      'M14 18h6',
    ],
  },
  flask: {
    paths: [
      'M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2',
      'M8.5 2h7',
      'M7 16h10',
    ],
  },
  rocket: {
    paths: [
      'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z',
      'M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z',
      'M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0',
      'M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5',
    ],
  },
};
