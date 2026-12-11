import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Tab,
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  LineRuleType,
  ShadingType,
  TabStopType,
  TabStopPosition,
  Table,
  TableRow,
  TableCell,
  WidthType,
} from 'docx';
import type { Resume, Template } from 'database';
import { htmlToPdfBlocks, type PdfSegment } from '../lib/descriptionHtml.js';
import { skillDescriptionPlainText } from '../lib/skillDescriptionPlain.js';
import { buildContactLineItems, contactIconGlyph } from '../lib/contactIcons.js';

type ResumeEntity = Resume & { template: Pick<Template, 'name'> | null };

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

type ResumeHeader = {
  fullName: string;
  headline: string;
  email: string;
  phone?: string;
  location?: string;
  links?: string[];
};

type ResumeExperience = {
  id: string;
  role: string;
  company: string;
  location?: string;
  start?: string;
  end?: string;
  descriptionHtml?: string;
};

type ResumeEducation = {
  id: string;
  school: string;
  degree?: string;
  start?: string;
  end?: string;
};

type ResumeSkillEntry = {
  id: string;
  skill: string;
  descriptionHtml?: string;
  level?: string;
};

type ResumeDocumentLike = {
  header: ResumeHeader;
  summary?: string;
  experience: ResumeExperience[];
  education: ResumeEducation[];
  skillEntries?: ResumeSkillEntry[];
};

/** Map our font family id to Word font name. */
function toDocxFontFamily(fontId: string | undefined): string {
  if (!fontId || typeof fontId !== 'string') return 'Calibri';
  if (fontId === 'Times-Roman') return 'Times New Roman';
  if (fontId === 'Courier') return 'Courier New';
  return fontId === 'Helvetica' ? 'Helvetica' : 'Calibri';
}

/** Map PdfBlock[] to docx Paragraph[] with bold/italic, alignment, font, and line spacing. */
function blocksToParagraphs(
  blocks: ReturnType<typeof htmlToPdfBlocks>,
  opts?: {
    listMarker?: string;
    indent?: boolean;
    fontSizeHalfPoints?: number;
    font?: string;
    spacing?: { line?: number; after?: number; lineRule?: (typeof LineRuleType)[keyof typeof LineRuleType] };
  }
): Paragraph[] {
  const listMarker = opts?.listMarker ?? '';
  const indent = opts?.indent ?? false;
  const size = opts?.fontSizeHalfPoints ?? 22;
  const font = opts?.font;
  const spacing = opts?.spacing;
  const out: Paragraph[] = [];
  for (const block of blocks) {
    const alignment =
      block.align === 'center'
        ? AlignmentType.CENTER
        : block.align === 'right'
          ? AlignmentType.RIGHT
          : block.align === 'justify'
            ? AlignmentType.JUSTIFIED
            : undefined;
    const blockMarker = block.listMarker ?? listMarker;
    const isList = Boolean(block.listMarker || listMarker);
    // List items: keep line spacing, nearly zero paragraph gap
    const paraSpacing = isList
      ? {
          line: spacing?.line,
          lineRule: spacing?.lineRule,
          after: Math.min(40, Math.round((spacing?.after ?? 60) * 0.25)),
        }
      : spacing;
    let firstLine = true;
    for (const line of block.lines) {
      const runs = line.map((seg: PdfSegment) => {
        const bold = seg.type === 'bold' || seg.type === 'boldItalic';
        const italics = seg.type === 'italic' || seg.type === 'boldItalic';
        return new TextRun({ text: seg.content, bold, italics, size, font });
      });
      const children =
        firstLine && blockMarker
          ? [new TextRun({ text: blockMarker, size, font }), ...runs]
          : runs;
      firstLine = false;
      out.push(
        new Paragraph({
          children,
          alignment,
          indent: indent || block.listMarker ? { left: indent ? 360 : 180 } : undefined,
          spacing: paraSpacing,
        })
      );
    }
  }
  return out;
}

type ExportSchemaStyle = {
  primaryColor?: string;
  secondaryColor?: string;
  /** Dates, location, etc.; falls back to secondaryColor */
  entryMetaColor?: string;
  backgroundColor?: string;
  spacing?: number;
  fontSize?: number;
  lineHeight?: number;
  fontFamily?: string;
  fontFamilyHeader?: string;
  fontFamilyContent?: string;
  sectionHeadingCase?: 'uppercase' | 'capitalize';
  sectionHeadingAlign?: 'left' | 'center' | 'right';
  sectionHeadingStyle?: 'plain' | 'underline' | 'rule' | 'outlined' | 'fill' | 'topBottomLine';
  sectionHeadingSize?: 's' | 'm' | 'l' | 'xl';
  headerAlign?: 'left' | 'center' | 'right';
  headerNameSize?: 'xs' | 's' | 'm' | 'l' | 'xl';
  headerNameBold?: boolean;
  headerTitleSize?: 's' | 'm' | 'l';
  headerTitlePosition?: 'same-line' | 'below';
  headerTitleStyle?: 'normal' | 'italic';
  headerContactSeparator?: 'bullet' | 'bar' | 'icon';
  headerContactShowIcons?: boolean;
  entryLayout?: 'title-left-meta-right' | 'meta-left-title-right' | 'meta-stacked-left-title-right' | 'stacked';
  entryTitleSize?: 's' | 'm' | 'l';
  entrySubtitleStyle?: 'normal' | 'bold' | 'italic';
  entrySubtitlePlacement?: 'same-line' | 'next-line';
  indentDescription?: boolean;
  skillLayout?: 'normal' | 'table';
};
type ExportSchema = {
  style?: ExportSchemaStyle;
  sections?: Array<{ id?: string; type?: string; icon?: string }>;
  layoutConfig?: {
    pageMargin?: number;
    pageMarginTopBottom?: number;
  };
};

/** Return 6-char hex for docx (no #). */
function hexToDocxColor(hex: string | undefined): string | undefined {
  if (!hex || typeof hex !== 'string') return undefined;
  const m = hex.replace(/^#/, '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(m)) return m.toUpperCase();
  return undefined;
}

type DocxAlignment = (typeof AlignmentType)[keyof typeof AlignmentType];

function getSectionAlignment(schema: ExportSchema | null): DocxAlignment | undefined {
  const align = schema?.style?.sectionHeadingAlign ?? 'left';
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  return AlignmentType.LEFT;
}

function applySectionHeadingCase(
  text: string,
  headingCase: 'uppercase' | 'capitalize' | undefined,
): string {
  if (headingCase === 'capitalize') {
    return text.replace(/\b\w/g, (m) => m.toUpperCase());
  }
  return text.toUpperCase();
}

type BorderSide = { style: (typeof BorderStyle)[keyof typeof BorderStyle]; color?: string; size?: number };

function getSectionTitleFormat(
  sectionHeadingStyle: 'plain' | 'underline' | 'rule' | 'outlined' | 'fill' | 'topBottomLine' | undefined,
  primaryHex: string | undefined
): {
  border?: { top?: BorderSide; bottom?: BorderSide; left?: BorderSide; right?: BorderSide };
  shading?: { fill: string; type: (typeof ShadingType)[keyof typeof ShadingType] };
  sectionTitleTextColor?: string;
} | undefined {
  if (sectionHeadingStyle === 'plain' || !sectionHeadingStyle) return undefined;
  const color = primaryHex ?? '2563EB';
  const side = (sz: number) => ({ style: BorderStyle.SINGLE, color, size: sz });
  if (sectionHeadingStyle === 'underline') {
    return { border: { bottom: { style: BorderStyle.SINGLE, color, size: 12 } } };
  }
  if (sectionHeadingStyle === 'rule') {
    return { border: { bottom: { style: BorderStyle.SINGLE, color: 'CBD5E1', size: 6 } } };
  }
  if (sectionHeadingStyle === 'outlined') {
    const s = side(6);
    return { border: { top: s, bottom: s, left: s, right: s } };
  }
  if (sectionHeadingStyle === 'fill') {
    return {
      shading: { fill: color, type: ShadingType.SOLID },
      sectionTitleTextColor: 'FFFFFF',
    };
  }
  if (sectionHeadingStyle === 'topBottomLine') {
    const s = side(6);
    return { border: { top: s, bottom: s } };
  }
  return undefined;
}

export async function generateResumeDocx(resume: ResumeEntity): Promise<Uint8Array> {
  const docJson = (resume.document as unknown) as ResumeDocumentLike | null;
  const schema = (resume.templateSnapshot as ExportSchema | null) ?? {};
  const style = schema?.style ?? {};
  const sectionAlignment = getSectionAlignment(schema);
  const primaryColor = hexToDocxColor(style.primaryColor);
  const secondaryColor = hexToDocxColor(style.secondaryColor);
  const entryMetaColor = hexToDocxColor(style.entryMetaColor ?? style.secondaryColor);
  const baseSize = style.fontSize || 11;
  const bodySize = Math.max(16, Math.round(baseSize * 2));
  const metaSize = Math.max(14, Math.round((baseSize - 1) * 2));
  const sectionHeadingCase = style.sectionHeadingCase;
  const sectionHeadingStyle = style.sectionHeadingStyle ?? 'plain';
  const sectionTitleFormat = getSectionTitleFormat(sectionHeadingStyle, primaryColor);
  const descIndent = !!style.indentDescription;
  const shSize = style.sectionHeadingSize ?? 'm';
  const sectionTitleSize = Math.max(
    20,
    Math.round(
      (shSize === 's'
        ? baseSize + 3
        : shSize === 'l'
          ? baseSize + 5
          : shSize === 'xl'
            ? baseSize + 6
            : baseSize + 4) * 2,
    ),
  );
  const entryTitleSize =
    style.entryTitleSize === 's'
      ? Math.max(16, Math.round(baseSize * 2))
      : style.entryTitleSize === 'l'
        ? Math.max(20, Math.round((baseSize + 2) * 2))
        : Math.max(18, Math.round((baseSize + 1) * 2));
  const layout = schema.layoutConfig ?? {};
  const marginH = typeof layout.pageMargin === 'number' ? layout.pageMargin : 32;
  const marginV =
    typeof layout.pageMarginTopBottom === 'number' ? layout.pageMarginTopBottom : marginH;
  const lineHeight = typeof style.lineHeight === 'number' ? style.lineHeight : 1.15;
  const sectionSpacing = typeof style.spacing === 'number' ? style.spacing : 8;

  const toTwip = (pt: number) => Math.max(0, Math.round(pt * 20));
  const pageMarginTwip = {
    top: toTwip(marginV),
    bottom: toTwip(marginV),
    left: toTwip(marginH),
    right: toTwip(marginH),
  };
  const defaultLineTwip = Math.max(240, Math.round(lineHeight * 240));
  const defaultAfterTwip = toTwip(sectionSpacing * 0.6);
  const defaultParagraphSpacing: { line: number; lineRule: (typeof LineRuleType)[keyof typeof LineRuleType]; after: number } = {
    line: defaultLineTwip,
    lineRule: LineRuleType.AT_LEAST,
    after: defaultAfterTwip,
  };

  const headerFont = toDocxFontFamily(style.fontFamilyHeader ?? style.fontFamily);
  const contentFont = toDocxFontFamily(style.fontFamilyContent ?? style.fontFamily);
  /** Headline = section + 1pt; name = headline + 2pt (sizes in half-points: +1pt → +2) */
  const headlineSizeHalfPoints = Math.max(18, sectionTitleSize + 2);
  const nameSizeHalfPoints = Math.max(20, headlineSizeHalfPoints + 4);
  const headerAlignOption = style.headerAlign ?? 'left';
  const headerAlignment =
    headerAlignOption === 'center' ? AlignmentType.CENTER : headerAlignOption === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
  const headerNameBold = style.headerNameBold !== false;
  const headerTitleItalic = (style.headerTitleStyle ?? 'normal') === 'italic';
  const headerTitlePosition = style.headerTitlePosition ?? 'below';
  const metaSeparator =
    style.headerContactSeparator === 'bar' ? ' | ' : ' • ';
  const paragraphs: (Paragraph | Table)[] = [];

  if (docJson) {
    const d = docJson;
    const headerSectionIcon = (schema.sections ?? []).find(
      (s) => s.type === 'header' || s.id === 'header',
    )?.icon;
    const useContactIcons =
      (style.headerContactSeparator === 'icon' || Boolean(headerSectionIcon)) &&
      style.headerContactShowIcons !== false;

    // Header
    const nameRun = new TextRun({
      text: d.header.fullName || '',
      bold: headerNameBold,
      size: nameSizeHalfPoints,
      font: headerFont,
    });
    if (headerTitlePosition === 'same-line' && d.header.headline) {
      paragraphs.push(
        new Paragraph({
          spacing: defaultParagraphSpacing,
          alignment: headerAlignment,
          children: [
            nameRun,
            new TextRun({ text: ' ', font: headerFont }),
            new TextRun({
              text: d.header.headline,
              italics: headerTitleItalic,
              size: headlineSizeHalfPoints,
              color: primaryColor,
              font: headerFont,
            }),
          ],
        }),
      );
    } else {
      paragraphs.push(
        new Paragraph({
          spacing: defaultParagraphSpacing,
          alignment: headerAlignment,
          children: [nameRun],
        }),
      );
      if (d.header.headline) {
        paragraphs.push(
          new Paragraph({
            spacing: defaultParagraphSpacing,
            alignment: headerAlignment,
            children: [
              new TextRun({
                text: d.header.headline,
                italics: headerTitleItalic,
                size: headlineSizeHalfPoints,
                color: primaryColor,
                font: headerFont,
              }),
            ],
          }),
        );
      }
    }
    const contactParts = buildContactLineItems(d.header);
    const meta = useContactIcons
      ? contactParts.map((c) => `${contactIconGlyph(c.kind)}${c.value}`).join('  ')
      : contactParts.map((c) => c.value).join(metaSeparator);
    if (meta) {
      paragraphs.push(
        new Paragraph({
          spacing: defaultParagraphSpacing,
          alignment: headerAlignment,
          children: [new TextRun({ text: meta, size: metaSize, color: secondaryColor, font: contentFont })],
        }),
      );
    }
    paragraphs.push(new Paragraph({ text: '', spacing: defaultParagraphSpacing }));

    // Profile (Summary)
    if (d.summary) {
      paragraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: defaultParagraphSpacing,
          children: [
            new TextRun({
              text: applySectionHeadingCase('Profile', sectionHeadingCase),
              bold: true,
              size: sectionTitleSize,
              color: sectionTitleFormat?.sectionTitleTextColor ?? primaryColor,
              font: headerFont,
            }),
          ],
          alignment: sectionAlignment,
          border: sectionTitleFormat?.border,
          shading: sectionTitleFormat?.shading,
        }),
      );
      paragraphs.push(
        ...(() => {
          const decodedSummary = decodeEntities(String(d.summary));
          const asHtml = /<\/?[a-z][\s\S]*>/i.test(decodedSummary)
            ? decodedSummary
            : `<p>${String(decodedSummary)
                .trim()
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/\n/g, '<br />')}</p>`;
          const blocks = htmlToPdfBlocks(asHtml);
          if (blocks.length === 0) {
            return [
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: [new TextRun({ text: String(d.summary), size: bodySize, font: contentFont })],
              }),
            ];
          }
          return blocksToParagraphs(blocks, {
            fontSizeHalfPoints: bodySize,
            font: contentFont,
            spacing: defaultParagraphSpacing,
          });
        })(),
      );
      paragraphs.push(new Paragraph({ text: '', spacing: defaultParagraphSpacing }));
    }

    // Professional Experience (mirror exportPdf.ts layout so company + meta/dates/location stay visible)
    const entryLayout = style.entryLayout ?? 'stacked';

    if (d.experience?.length) {
      paragraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: defaultParagraphSpacing,
          children: [
            new TextRun({
              text: applySectionHeadingCase('Professional Experience', sectionHeadingCase),
              bold: true,
              size: sectionTitleSize,
              color: sectionTitleFormat?.sectionTitleTextColor ?? primaryColor,
              font: headerFont,
            }),
          ],
          alignment: sectionAlignment,
          border: sectionTitleFormat?.border,
          shading: sectionTitleFormat?.shading,
        }),
      );
      const subtitleBold = style.entrySubtitleStyle === 'bold';
      const subtitleItalic = style.entrySubtitleStyle === 'italic';
      const sameLine = (style.entrySubtitlePlacement ?? 'same-line') === 'same-line';

      const companyRuns = (company: string) => [
        new TextRun({
          text: company,
          bold: subtitleBold,
          italics: subtitleItalic,
          size: entryTitleSize,
          color: secondaryColor ?? '000000',
          font: headerFont,
        }),
      ];

      for (const e of d.experience) {
        const role = e.role || '';
        const company = e.company || '';
        const titleStr = sameLine ? (company ? `${role} — ${company}` : role) : role;
        const dates = [e.start, e.end].filter(Boolean).join(' — ');
        const metaParts = [dates, e.location].filter(Boolean);
        const metaStr = metaParts.join(' • ');

        if (entryLayout === 'stacked') {
          paragraphs.push(
            new Paragraph({
              spacing: defaultParagraphSpacing,
              children: [
                new TextRun({
                  text: titleStr,
                  bold: true,
                  size: entryTitleSize,
                  font: headerFont,
                }),
              ],
            }),
          );
          if (!sameLine && company) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: companyRuns(company),
              }),
            );
          }
          if (metaStr) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: [
                  new TextRun({
                    text: metaStr,
                    size: metaSize,
                    color: entryMetaColor,
                    font: contentFont,
                  }),
                ],
              }),
            );
          }
        } else if (entryLayout === 'title-left-meta-right') {
          if (titleStr || metaStr) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
                children: [
                  new TextRun({
                    text: titleStr,
                    bold: true,
                    size: entryTitleSize,
                    font: headerFont,
                  }),
                  new TextRun({ children: [new Tab()], font: headerFont }),
                  new TextRun({
                    text: metaStr,
                    size: metaSize,
                    color: entryMetaColor,
                    font: contentFont,
                  }),
                ],
              }),
            );
          }
          if (!sameLine && company) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: companyRuns(company),
              }),
            );
          }
        } else if (entryLayout === 'meta-left-title-right') {
          if (titleStr || metaStr) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
                children: [
                  new TextRun({
                    text: metaStr,
                    size: metaSize,
                    color: entryMetaColor,
                    font: contentFont,
                  }),
                  new TextRun({ children: [new Tab()], font: headerFont }),
                  new TextRun({
                    text: titleStr,
                    bold: true,
                    size: entryTitleSize,
                    font: headerFont,
                  }),
                ],
              }),
            );
          }
          if (!sameLine && company) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: companyRuns(company),
              }),
            );
          }
        } else {
          // meta-stacked-left-title-right
          if (metaStr) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: [
                  new TextRun({
                    text: metaStr,
                    size: metaSize,
                    color: entryMetaColor,
                    font: contentFont,
                  }),
                ],
              }),
            );
          }
          paragraphs.push(
            new Paragraph({
              spacing: defaultParagraphSpacing,
              children: [
                new TextRun({
                  text: titleStr,
                  bold: true,
                  size: entryTitleSize,
                  font: headerFont,
                }),
              ],
            }),
          );
          if (!sameLine && company) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: companyRuns(company),
              }),
            );
          }
        }

        if (e.descriptionHtml) {
          const blocks = htmlToPdfBlocks(e.descriptionHtml);
          if (blocks.length > 0) {
            paragraphs.push(
              ...blocksToParagraphs(blocks, {
                indent: descIndent,
                fontSizeHalfPoints: bodySize,
                font: contentFont,
                spacing: defaultParagraphSpacing,
              }),
            );
          }
        }
        paragraphs.push(new Paragraph({ text: '', spacing: defaultParagraphSpacing }));
      }
    }

    // Education
    if (d.education?.length) {
      paragraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: defaultParagraphSpacing,
          children: [
            new TextRun({
              text: applySectionHeadingCase('Education', sectionHeadingCase),
              bold: true,
              size: sectionTitleSize,
              color: sectionTitleFormat?.sectionTitleTextColor ?? primaryColor,
              font: headerFont,
            }),
          ],
          alignment: sectionAlignment,
          border: sectionTitleFormat?.border,
          shading: sectionTitleFormat?.shading,
        }),
      );
      for (const ed of d.education) {
        const line = `${ed.school}${ed.degree ? ` — ${ed.degree}` : ''}`;
        paragraphs.push(
          new Paragraph({
            spacing: defaultParagraphSpacing,
            children: [
              new TextRun({ text: line, bold: true, size: bodySize, font: headerFont }),
            ],
          }),
        );
        const dates = [ed.start, ed.end].filter(Boolean).join(' — ');
        if (dates) {
          paragraphs.push(
            new Paragraph({
              spacing: defaultParagraphSpacing,
              children: [
                new TextRun({
                  text: dates,
                  size: metaSize,
                  color: entryMetaColor,
                  font: contentFont,
                }),
              ],
            }),
          );
        }
      }
      paragraphs.push(new Paragraph({ text: '', spacing: defaultParagraphSpacing }));
    }

    // Skills
    if (d.skillEntries?.length) {
      paragraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: defaultParagraphSpacing,
          children: [
            new TextRun({
              text: applySectionHeadingCase('Skills', sectionHeadingCase),
              bold: true,
              size: sectionTitleSize,
              color: sectionTitleFormat?.sectionTitleTextColor ?? primaryColor,
              font: headerFont,
            }),
          ],
          alignment: sectionAlignment,
          border: sectionTitleFormat?.border,
          shading: sectionTitleFormat?.shading,
        }),
      );
      const skillLayout = style.skillLayout ?? 'normal';
      if (skillLayout === 'table') {
        const grid = {
          top: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
          bottom: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
          left: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
          right: { style: BorderStyle.SINGLE, size: 1, color: '000000' },
        };
        const tableRows: TableRow[] = [
          new TableRow({
            children: [
              new TableCell({
                borders: grid,
                width: { size: 28, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    spacing: defaultParagraphSpacing,
                    children: [
                      new TextRun({
                        text: 'Category',
                        bold: true,
                        size: metaSize,
                        font: headerFont,
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                borders: grid,
                width: { size: 72, type: WidthType.PERCENTAGE },
                children: [
                  new Paragraph({
                    spacing: defaultParagraphSpacing,
                    children: [
                      new TextRun({
                        text: 'Technologies and Tools',
                        bold: true,
                        size: metaSize,
                        font: headerFont,
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          ...d.skillEntries.map(
            (s) =>
              new TableRow({
                children: [
                  new TableCell({
                    borders: grid,
                    children: [
                      new Paragraph({
                        spacing: defaultParagraphSpacing,
                        children: [
                          new TextRun({
                            text: s.skill,
                            bold: true,
                            size: bodySize,
                            font: headerFont,
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    borders: grid,
                    children: [
                      new Paragraph({
                        spacing: defaultParagraphSpacing,
                        children: [
                          new TextRun({
                            text: (() => {
                              let right = skillDescriptionPlainText(s.descriptionHtml);
                              if (s.level) {
                                right = right ? `${right} (Level: ${s.level})` : `Level: ${s.level}`;
                              }
                              return right;
                            })(),
                            size: metaSize,
                            font: contentFont,
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
          ),
        ];
        paragraphs.push(
          new Table({
            rows: tableRows,
            width: { size: 100, type: WidthType.PERCENTAGE },
          }),
        );
        paragraphs.push(new Paragraph({ text: '', spacing: defaultParagraphSpacing }));
      } else {
        for (const s of d.skillEntries) {
          paragraphs.push(
            new Paragraph({
              spacing: defaultParagraphSpacing,
              children: [
                new TextRun({ text: s.skill, bold: true, size: bodySize, font: headerFont }),
              ],
            }),
          );
          if (s.descriptionHtml) {
            const blocks = htmlToPdfBlocks(s.descriptionHtml);
            if (blocks.length > 0) {
              paragraphs.push(
                ...blocksToParagraphs(blocks, {
                  indent: descIndent,
                  fontSizeHalfPoints: bodySize,
                  font: contentFont,
                  spacing: defaultParagraphSpacing,
                }),
              );
            }
          }
          if (s.level) {
            paragraphs.push(
              new Paragraph({
                spacing: defaultParagraphSpacing,
                children: [
                  new TextRun({
                    text: `Level: ${s.level}`,
                    size: metaSize,
                    color: entryMetaColor,
                    font: contentFont,
                  }),
                ],
              }),
            );
          }
        }
      }
    }
  } else {
    paragraphs.push(
      new Paragraph({
        spacing: defaultParagraphSpacing,
        children: [
          new TextRun({
            text: 'No resume content saved yet.',
            size: 24,
            font: contentFont,
          }),
        ],
      }),
    );
  }

  const docBackground = hexToDocxColor(style.backgroundColor ?? '#ffffff');
  const doc = new Document({
    background: docBackground ? { color: docBackground } : undefined,
    sections: [
      {
        properties: {
          page: {
            margin: pageMarginTwip,
          },
        },
        children: paragraphs,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  return new Uint8Array(buffer);
}

