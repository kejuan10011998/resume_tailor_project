/**
 * Design font catalog for resume preview + PDF export.
 * Built-in PDF fonts plus custom Google Fonts (Fontsource TTFs).
 */

export type FontVariantUrls = {
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
};

export type CustomFontDef = {
  id: string;
  label: string;
  category: 'sans' | 'serif' | 'mono';
  /** CSS stack for HTML preview */
  cssFamily: string;
  urls: FontVariantUrls;
};

const FS = (pkg: string, file: string) =>
  `https://cdn.jsdelivr.net/fontsource/fonts/${pkg}@5.2.5/${file}`;

export const CUSTOM_FONTS: CustomFontDef[] = [
  {
    id: 'Inter',
    label: 'Inter',
    category: 'sans',
    cssFamily: 'Inter, system-ui, sans-serif',
    urls: {
      regular: FS('inter', 'latin-400-normal.ttf'),
      bold: FS('inter', 'latin-700-normal.ttf'),
      italic: FS('inter', 'latin-400-italic.ttf'),
      boldItalic: FS('inter', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'Roboto',
    label: 'Roboto',
    category: 'sans',
    cssFamily: 'Roboto, Arial, sans-serif',
    urls: {
      regular: FS('roboto', 'latin-400-normal.ttf'),
      bold: FS('roboto', 'latin-700-normal.ttf'),
      italic: FS('roboto', 'latin-400-italic.ttf'),
      boldItalic: FS('roboto', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'OpenSans',
    label: 'Open Sans',
    category: 'sans',
    cssFamily: "'Open Sans', Arial, sans-serif",
    urls: {
      regular: FS('open-sans', 'latin-400-normal.ttf'),
      bold: FS('open-sans', 'latin-700-normal.ttf'),
      italic: FS('open-sans', 'latin-400-italic.ttf'),
      boldItalic: FS('open-sans', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'Lato',
    label: 'Lato',
    category: 'sans',
    cssFamily: 'Lato, Arial, sans-serif',
    urls: {
      regular: FS('lato', 'latin-400-normal.ttf'),
      bold: FS('lato', 'latin-700-normal.ttf'),
      italic: FS('lato', 'latin-400-italic.ttf'),
      boldItalic: FS('lato', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'Montserrat',
    label: 'Montserrat',
    category: 'sans',
    cssFamily: 'Montserrat, Arial, sans-serif',
    urls: {
      regular: FS('montserrat', 'latin-400-normal.ttf'),
      bold: FS('montserrat', 'latin-700-normal.ttf'),
      italic: FS('montserrat', 'latin-400-italic.ttf'),
      boldItalic: FS('montserrat', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'SourceSans3',
    label: 'Source Sans 3',
    category: 'sans',
    cssFamily: "'Source Sans 3', Arial, sans-serif",
    urls: {
      regular: FS('source-sans-3', 'latin-400-normal.ttf'),
      bold: FS('source-sans-3', 'latin-700-normal.ttf'),
      italic: FS('source-sans-3', 'latin-400-italic.ttf'),
      boldItalic: FS('source-sans-3', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'NunitoSans',
    label: 'Nunito Sans',
    category: 'sans',
    cssFamily: "'Nunito Sans', Arial, sans-serif",
    urls: {
      regular: FS('nunito-sans', 'latin-400-normal.ttf'),
      bold: FS('nunito-sans', 'latin-700-normal.ttf'),
      italic: FS('nunito-sans', 'latin-400-italic.ttf'),
      boldItalic: FS('nunito-sans', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'IBMPlexSans',
    label: 'IBM Plex Sans',
    category: 'sans',
    cssFamily: "'IBM Plex Sans', Arial, sans-serif",
    urls: {
      regular: FS('ibm-plex-sans', 'latin-400-normal.ttf'),
      bold: FS('ibm-plex-sans', 'latin-700-normal.ttf'),
      italic: FS('ibm-plex-sans', 'latin-400-italic.ttf'),
      boldItalic: FS('ibm-plex-sans', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'DMSans',
    label: 'DM Sans',
    category: 'sans',
    cssFamily: "'DM Sans', Arial, sans-serif",
    urls: {
      regular: FS('dm-sans', 'latin-400-normal.ttf'),
      bold: FS('dm-sans', 'latin-700-normal.ttf'),
      italic: FS('dm-sans', 'latin-400-italic.ttf'),
      boldItalic: FS('dm-sans', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'Merriweather',
    label: 'Merriweather',
    category: 'serif',
    cssFamily: 'Merriweather, Georgia, serif',
    urls: {
      regular: FS('merriweather', 'latin-400-normal.ttf'),
      bold: FS('merriweather', 'latin-700-normal.ttf'),
      italic: FS('merriweather', 'latin-400-italic.ttf'),
      boldItalic: FS('merriweather', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'SourceSerif4',
    label: 'Source Serif 4',
    category: 'serif',
    cssFamily: "'Source Serif 4', Georgia, serif",
    urls: {
      regular: FS('source-serif-4', 'latin-400-normal.ttf'),
      bold: FS('source-serif-4', 'latin-700-normal.ttf'),
      italic: FS('source-serif-4', 'latin-400-italic.ttf'),
      boldItalic: FS('source-serif-4', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'EBGaramond',
    label: 'EB Garamond',
    category: 'serif',
    cssFamily: "'EB Garamond', Garamond, Georgia, serif",
    urls: {
      regular: FS('eb-garamond', 'latin-400-normal.ttf'),
      bold: FS('eb-garamond', 'latin-700-normal.ttf'),
      italic: FS('eb-garamond', 'latin-400-italic.ttf'),
      boldItalic: FS('eb-garamond', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'CrimsonPro',
    label: 'Crimson Pro',
    category: 'serif',
    cssFamily: "'Crimson Pro', Georgia, serif",
    urls: {
      regular: FS('crimson-pro', 'latin-400-normal.ttf'),
      bold: FS('crimson-pro', 'latin-700-normal.ttf'),
      italic: FS('crimson-pro', 'latin-400-italic.ttf'),
      boldItalic: FS('crimson-pro', 'latin-700-italic.ttf'),
    },
  },
  {
    id: 'PlayfairDisplay',
    label: 'Playfair Display',
    category: 'serif',
    cssFamily: "'Playfair Display', Georgia, serif",
    urls: {
      regular: FS('playfair-display', 'latin-400-normal.ttf'),
      bold: FS('playfair-display', 'latin-700-normal.ttf'),
      italic: FS('playfair-display', 'latin-400-italic.ttf'),
      boldItalic: FS('playfair-display', 'latin-700-italic.ttf'),
    },
  },
];

export const PDF_FONT_FAMILIES = [
  { id: 'Helvetica', label: 'Helvetica' },
  { id: 'Times-Roman', label: 'Times New Roman' },
  { id: 'Courier', label: 'Courier' },
  ...CUSTOM_FONTS.map(({ id, label }) => ({ id, label })),
] as const;

export type PdfFontFamilyId = (typeof PDF_FONT_FAMILIES)[number]['id'];

/** Grouped options for Design font dropdowns. */
export const PDF_FONT_GROUPS: Array<{
  label: string;
  options: Array<{ id: string; label: string }>;
}> = [
  {
    label: 'Standard',
    options: [
      { id: 'Helvetica', label: 'Helvetica' },
      { id: 'Times-Roman', label: 'Times New Roman' },
      { id: 'Courier', label: 'Courier' },
    ],
  },
  {
    label: 'Sans',
    options: CUSTOM_FONTS.filter((f) => f.category === 'sans').map(({ id, label }) => ({
      id,
      label,
    })),
  },
  {
    label: 'Serif',
    options: CUSTOM_FONTS.filter((f) => f.category === 'serif').map(({ id, label }) => ({
      id,
      label,
    })),
  },
];

const CUSTOM_BY_ID = new Map(CUSTOM_FONTS.map((f) => [f.id, f]));

const BUILTIN_VARIANTS: Record<
  string,
  Record<'regular' | 'bold' | 'italic' | 'boldItalic', string>
> = {
  Helvetica: {
    regular: 'Helvetica',
    bold: 'Helvetica-Bold',
    italic: 'Helvetica-Oblique',
    boldItalic: 'Helvetica-BoldOblique',
  },
  'Times-Roman': {
    regular: 'Times-Roman',
    bold: 'Times-Bold',
    italic: 'Times-Italic',
    boldItalic: 'Times-BoldItalic',
  },
  Courier: {
    regular: 'Courier',
    bold: 'Courier-Bold',
    italic: 'Courier-Oblique',
    boldItalic: 'Courier-BoldOblique',
  },
};

/** PDF font family name for @react-pdf/renderer styles. */
export function getPdfFontVariant(
  familyId: string,
  variant: 'regular' | 'bold' | 'italic' | 'boldItalic',
): string {
  const builtin = BUILTIN_VARIANTS[familyId];
  if (builtin) return builtin[variant];

  if (CUSTOM_BY_ID.has(familyId)) {
    if (variant === 'regular') return familyId;
    if (variant === 'bold') return `${familyId}-Bold`;
    if (variant === 'italic') return `${familyId}-Italic`;
    return `${familyId}-BoldItalic`;
  }

  return BUILTIN_VARIANTS.Helvetica[variant];
}

/** Web-safe CSS font-family for HTML preview. */
export function getWebFontFamily(pdfFontId: string): string {
  const custom = CUSTOM_BY_ID.get(pdfFontId);
  if (custom) return custom.cssFamily;
  if (pdfFontId === 'Times-Roman') return "'Times New Roman', Times, serif";
  if (pdfFontId === 'Courier') return "Courier, 'Courier New', monospace";
  return 'Helvetica, Arial, sans-serif';
}

/** Google Fonts CSS URL for HTML preview of custom families. */
export function getPreviewFontsStylesheetUrl(): string {
  const families = [
    'Inter:ital,wght@0,400;0,700;1,400;1,700',
    'Roboto:ital,wght@0,400;0,700;1,400;1,700',
    'Open+Sans:ital,wght@0,400;0,700;1,400;1,700',
    'Lato:ital,wght@0,400;0,700;1,400;1,700',
    'Montserrat:ital,wght@0,400;0,700;1,400;1,700',
    'Source+Sans+3:ital,wght@0,400;0,700;1,400;1,700',
    'Nunito+Sans:ital,wght@0,400;0,700;1,400;1,700',
    'IBM+Plex+Sans:ital,wght@0,400;0,700;1,400;1,700',
    'DM+Sans:ital,wght@0,400;0,700;1,400;1,700',
    'Merriweather:ital,wght@0,400;0,700;1,400;1,700',
    'Source+Serif+4:ital,wght@0,400;0,700;1,400;1,700',
    'EB+Garamond:ital,wght@0,400;0,700;1,400;1,700',
    'Crimson+Pro:ital,wght@0,400;0,700;1,400;1,700',
    'Playfair+Display:ital,wght@0,400;0,700;1,400;1,700',
  ];
  return `https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join('&')}&display=swap`;
}
