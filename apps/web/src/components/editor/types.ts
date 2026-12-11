export type SectionType =
  | 'header'
  | 'experience'
  | 'education'
  | 'skills'
  | 'projects'
  | 'certifications'
  | 'summary'
  | 'custom';

export type SectionConfig = {
  id: string;
  type: SectionType;
  label: string;
  order: number;
  visible: boolean;
  fieldKey?: string;
  icon?: string;
};

export type TemplateStyle = {
  /** @deprecated Use fontFamilyHeader/fontFamilyContent. Fallback when those are missing. */
  fontFamily?: string;
  /** Font for headers: name, section titles, entry titles. See PDF_FONT_FAMILIES. */
  fontFamilyHeader?: string;
  /** Font for content: body, meta, descriptions. See PDF_FONT_FAMILIES. */
  fontFamilyContent?: string;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  /** Page/resume background color (hex). Default white. */
  backgroundColor?: string;
  spacing: number;
  layout: 'single-column' | 'two-column';
  lineHeight?: number;
  /** Personal details (header) block alignment */
  headerAlign?: 'left' | 'center' | 'right';
  /**
   * Legacy: no longer affects preview/export. Name size is derived from section headings
   * (name = section title + 3pt, headline = section + 1pt).
   */
  headerNameSize?: 'xs' | 's' | 'm' | 'l' | 'xl';
  /** Name: bold */
  headerNameBold?: boolean;
  /** Name: text color (hex) */
  headerNameColor?: string;
  /** Name: text transform */
  headerNameCase?: 'sentence' | 'uppercase' | 'lowercase';
  /**
   * Legacy: no longer affects preview/export. Headline size = section heading + 1pt.
   */
  headerTitleSize?: 's' | 'm' | 'l';
  /** Professional title: same line as name or below */
  headerTitlePosition?: 'same-line' | 'below';
  /** Professional title: normal or italic */
  headerTitleStyle?: 'normal' | 'italic';
  /** Professional title: text color (hex); falls back to primaryColor */
  headerTitleColor?: string;
  /** Professional title: text transform */
  headerTitleCase?: 'sentence' | 'uppercase' | 'lowercase';
  /** Contact row: single line or multi-line/grid */
  headerContactLayout?: 'single-line' | 'two-column';
  /** Contact items separator: bullet (•), bar (|), or icon */
  headerContactSeparator?: 'bullet' | 'bar' | 'icon';
  /** When separator is icon: style of the icon container */
  headerContactIconStyle?: 'plain' | 'solid-circle' | 'solid-rounded-square' | 'solid-square' | 'outlined-circle' | 'outlined-rounded-square' | 'outlined-square';
  /** Show icons next to contact items (when separator is icon) */
  headerContactShowIcons?: boolean;
  /** Contact icon size */
  headerContactIconSize?: 'xs' | 's' | 'm' | 'l' | 'xl';
  /** Custom separator character (e.g. " • " or " | "); used for bullet/bar */
  headerContactSeparatorChar?: string;
  sectionHeadingSize?: 's' | 'm' | 'l' | 'xl';
  sectionHeadingCase?: 'capitalize' | 'uppercase';
  sectionHeadingAlign?: 'left' | 'center' | 'right';
  sectionHeadingStyle?: 'plain' | 'underline' | 'rule' | 'outlined' | 'fill' | 'topBottomLine';
  /** For outlined/fill: full width (100%) or wrap content. Position applies in both cases. */
  sectionHeadingBoxWidth?: 'full' | 'wrap';
  educationTitleOrder?: 'degree-school' | 'school-degree';
  sectionIconMode?: 'none' | 'outline' | 'filled';
  /** Entry row: title/meta placement for experience, education, custom entries */
  entryLayout?: 'title-left-meta-right' | 'meta-left-title-right' | 'meta-stacked-left-title-right' | 'stacked';
  /** Dates, location, and other entry meta lines; falls back to secondaryColor */
  entryMetaColor?: string;
  /** Title and subtitle (e.g. role, company) text size for entries */
  entryTitleSize?: 's' | 'm' | 'l';
  /** Subtitle (e.g. company name) style */
  entrySubtitleStyle?: 'normal' | 'bold' | 'italic';
  /** Subtitle on same line as title or next line */
  entrySubtitlePlacement?: 'same-line' | 'next-line';
  /** Indent description body under the entry title */
  indentDescription?: boolean;
  /** Skills section: stacked list vs bordered category/tools table */
  skillLayout?: 'normal' | 'table';
};

export type LayoutConfig = {
  pageMargin: number; // px, left & right
  pageMarginTopBottom?: number; // px, top & bottom; falls back to pageMargin
  columnGap: number; // px
  leftColumnWidthPct: number; // 0-100 used when two-column
};

export type ResumeDocument = {
  header: {
    fullName: string;
    headline: string;
    email: string;
    phone?: string;
    location?: string;
    links?: string[];
  };
  summary?: string;
  experience: Array<{
    id: string;
    role: string;
    company: string;
    location?: string;
    start?: string;
    end?: string;
    /** FlowCV-style rich description (HTML from editor). */
    descriptionHtml?: string;
  }>;
  education: Array<{
    id: string;
    school: string;
    degree?: string;
    start?: string;
    end?: string;
    location?: string;
  }>;
  customSections?: Array<{
    id: string;
    sectionId: string;
    kind: 'normal' | 'skill';
    title: string;
    subtitle?: string;
    start?: string;
    end?: string;
    location?: string;
    descriptionHtml?: string;
    skillLevel?: string;
  }>;
  skillEntries?: Array<{
    id: string;
    skill: string;
    descriptionHtml?: string;
    level?: string;
  }>;
};

/** One segment of rich text for react-pdf (bold/italic). */
export type PdfSegment =
  | { type: 'text'; content: string }
  | { type: 'bold'; content: string }
  | { type: 'italic'; content: string }
  | { type: 'boldItalic'; content: string };

/** One paragraph block: optional alignment and one or more lines (each line = segments). */
export type PdfBlock = {
  align?: 'left' | 'center' | 'right' | 'justify';
  lines: PdfSegment[][];
  /** Prefix for the first line (e.g. "• " / "1. ") when sourced from a list item. */
  listMarker?: string;
};

/** Styled segments for PDF rendering; keyed by entry id (experience, customSection, skillEntry). */
export type DescriptionPdfSegments = Record<string, PdfSegment[]>;

/** Block structure (paragraphs + alignment + line breaks) for PDF; keyed by entry id. */
export type DescriptionPdfBlocks = Record<string, PdfBlock[]>;

export type TemplateSchema = {
  sections: SectionConfig[];
  style: TemplateStyle;
  layoutConfig?: Partial<LayoutConfig>;
  // Optional: persist editor preview content per-template
  document?: ResumeDocument;
  /** Parsed descriptionHtml per entry for react-pdf; key = experience/custom/skillEntry id */
  descriptionPdfSegments?: DescriptionPdfSegments;
  /** Block structure (paragraphs, alignment, line breaks) for styled PDF; key = entry id */
  descriptionPdfBlocks?: DescriptionPdfBlocks;
};

