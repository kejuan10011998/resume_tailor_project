import { PDFDocument, StandardFonts, rgb, type PDFFont, type RGB } from 'pdf-lib';
import type { Resume, Template } from 'database';
import { htmlToPdfBlocks, type PdfBlock, type PdfSegment } from '../lib/descriptionHtml.js';
import { buildContactLineItems, contactIconAsciiPrefix } from '../lib/contactIcons.js';
import { skillDescriptionPlainText } from '../lib/skillDescriptionPlain.js';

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

type ResumeEntity = Resume & { template: Pick<Template, 'name'> | null };

/** Minimal schema from templateSnapshot for styling (match preview). */
type ExportSchemaStyle = {
  primaryColor?: string;
  secondaryColor?: string;
  /** Dates, location, etc.; falls back to secondaryColor */
  entryMetaColor?: string;
  backgroundColor?: string;
  fontSize?: number;
  fontFamily?: string;
  fontFamilyHeader?: string;
  fontFamilyContent?: string;
  sectionHeadingSize?: 's' | 'm' | 'l' | 'xl';
  sectionHeadingAlign?: 'left' | 'center' | 'right';
  sectionHeadingStyle?: 'plain' | 'underline' | 'rule' | 'outlined' | 'fill' | 'topBottomLine';
  sectionHeadingBoxWidth?: 'full' | 'wrap';
  headerAlign?: 'left' | 'center' | 'right';
  headerNameSize?: 'xs' | 's' | 'm' | 'l' | 'xl';
  headerNameBold?: boolean;
  headerTitleSize?: 's' | 'm' | 'l';
  headerTitleStyle?: 'normal' | 'italic';
  headerContactSeparator?: 'bullet' | 'bar' | 'icon';
  headerContactShowIcons?: boolean;
  spacing?: number;
  lineHeight?: number;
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
  layoutConfig?: { pageMargin?: number; pageMarginTopBottom?: number };
};

/** Map stored font family id to pdf-lib StandardFonts key (regular/bold/italic/boldItalic). */
function getPdfLibFontKey(
  familyId: string,
  variant: 'regular' | 'bold' | 'italic' | 'boldItalic'
): keyof typeof StandardFonts {
  const base = familyId === 'Times-Roman' ? 'TimesRoman' : familyId === 'Courier' ? 'Courier' : 'Helvetica';
  if (variant === 'regular') return base as keyof typeof StandardFonts;
  if (variant === 'bold') return (base === 'TimesRoman' ? 'TimesBold' : base === 'Courier' ? 'CourierBold' : 'HelveticaBold') as keyof typeof StandardFonts;
  if (variant === 'italic') return (base === 'TimesRoman' ? 'TimesItalic' : base === 'Courier' ? 'CourierOblique' : 'HelveticaOblique') as keyof typeof StandardFonts;
  return (base === 'TimesRoman' ? 'TimesBoldItalic' : base === 'Courier' ? 'CourierBoldOblique' : 'HelveticaBoldOblique') as keyof typeof StandardFonts;
}

function hexToRgb(hex: string): RGB {
  const m = hex.replace(/^#/, '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return rgb(0, 0, 0);
  return rgb(
    parseInt(m[1], 16) / 255,
    parseInt(m[2], 16) / 255,
    parseInt(m[3], 16) / 255
  );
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

export async function generateResumePdf(resume: ResumeEntity): Promise<Uint8Array> {
  const docJson = (resume.document as unknown) as ResumeDocumentLike | null;
  if (!docJson) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('No resume content saved yet.', {
      x: 50,
      y: page.getHeight() - 80,
      size: 14,
      font,
    });
    return pdf.save();
  }

  const schema = (resume.templateSnapshot as ExportSchema | null) ?? {};
  const style = schema.style ?? {};
  const layout = schema.layoutConfig ?? {};
  const marginH = typeof layout.pageMargin === 'number' ? layout.pageMargin : 50;
  const marginV =
    typeof layout.pageMarginTopBottom === 'number' ? layout.pageMarginTopBottom : marginH;
  const fontSize = typeof style.fontSize === 'number' ? style.fontSize : 11;
  const lineHeight = (typeof style.lineHeight === 'number' ? style.lineHeight : 1.4) * fontSize;
  const sectionSpacing = (typeof style.spacing === 'number' ? style.spacing : 8) * 1.5;
  const sectionHeadingAlign = style.sectionHeadingAlign ?? 'left';
  const sectionHeadingStyle = style.sectionHeadingStyle ?? 'plain';
  const sectionHeadingBoxWidth = style.sectionHeadingBoxWidth ?? 'wrap';
  const shSize = style.sectionHeadingSize ?? 'm';
  const sectionTitleSize =
    shSize === 's' ? fontSize + 3 : shSize === 'l' ? fontSize + 5 : shSize === 'xl' ? fontSize + 6 : fontSize + 4;

  const primaryColor = style.primaryColor ? hexToRgb(style.primaryColor) : rgb(0, 0, 0);
  const secondaryColor = style.secondaryColor ? hexToRgb(style.secondaryColor) : rgb(0.39, 0.45, 0.55);
  const entryMetaColor = style.entryMetaColor ? hexToRgb(style.entryMetaColor) : secondaryColor;
  const pageBgRgb = style.backgroundColor ? hexToRgb(style.backgroundColor) : rgb(1, 1, 1);

  const headerFamily = style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica';
  const contentFamily = style.fontFamilyContent ?? style.fontFamily ?? 'Helvetica';

  const headerAlign = style.headerAlign ?? 'left';
  const headerNameBold = style.headerNameBold !== false;
  const headerTitleStyle = style.headerTitleStyle ?? 'normal';
  const headerContactSep = style.headerContactSeparator ?? 'bullet';

  const pdfDoc = await PDFDocument.create();
  const fontHeader = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(headerFamily, 'regular')]);
  const fontHeaderBold = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(headerFamily, 'bold')]);
  const fontHeaderItalic = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(headerFamily, 'italic')]);
  const font = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(contentFamily, 'regular')]);
  const fontBold = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(contentFamily, 'bold')]);
  const fontItalic = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(contentFamily, 'italic')]);
  const fontBoldItalic = await pdfDoc.embedFont(StandardFonts[getPdfLibFontKey(contentFamily, 'boldItalic')]);

  const fonts: Record<PdfSegment['type'], PDFFont> = {
    text: font,
    bold: fontBold,
    italic: fontItalic,
    boldItalic: fontBoldItalic,
  };

  const drawPageBackground = (p: typeof page) => {
    p.drawRectangle({
      x: 0,
      y: 0,
      width: p.getWidth(),
      height: p.getHeight(),
      color: pageBgRgb,
    });
  };

  let page = pdfDoc.addPage();
  drawPageBackground(page);
  const maxWidth = page.getWidth() - marginH * 2;
  let y = page.getHeight() - marginV;

  const ensureSpace = (needed: number) => {
    if (y - needed < marginV) {
      page = pdfDoc.addPage();
      drawPageBackground(page);
      y = page.getHeight() - marginV;
    }
  };

  const drawLine = (
    text: string,
    size = fontSize,
    useFont: PDFFont = font,
    color?: RGB,
    lineAlign?: 'left' | 'center' | 'right'
  ) => {
    ensureSpace(lineHeight);
    if (!text) {
      y -= lineHeight;
      return;
    }
    const align = lineAlign ?? 'left';
    let x = marginH;
    if (align === 'center' || align === 'right') {
      const w = useFont.widthOfTextAtSize(text, size);
      if (align === 'center') x = marginH + (maxWidth - w) / 2;
      else x = marginH + maxWidth - w;
    }
    page.drawText(text, {
      x,
      y,
      size,
      font: useFont,
      color: color ?? rgb(0, 0, 0),
    });
    y -= lineHeight;
  };

  /** Draw text at x, do not advance y (caller must y -= lineHeight after). */
  const drawTextAt = (x: number, text: string, size = fontSize, useFont: PDFFont = font, color?: RGB) => {
    if (!text) return;
    ensureSpace(lineHeight);
    page.drawText(text, {
      x,
      y,
      size,
      font: useFont,
      color: color ?? rgb(0, 0, 0),
    });
  };

  const drawWrapped = (
    text: string,
    size = fontSize,
    useFont: PDFFont = font,
    color?: RGB
  ) => {
    if (!text) return;
    const textColor = color ?? rgb(0, 0, 0);
    const words = text.split(/\s+/);
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      const width = useFont.widthOfTextAtSize(next, size);
      if (width <= maxWidth) {
        current = next;
      } else {
        if (current) {
          ensureSpace(lineHeight);
          page.drawText(current, { x: marginH, y, size, font: useFont, color: textColor });
          y -= lineHeight;
        }
        current = word;
      }
    }
    if (current) {
      ensureSpace(lineHeight);
      page.drawText(current, { x: marginH, y, size, font: useFont, color: textColor });
      y -= lineHeight;
    }
  };

  const bodyColor = rgb(0, 0, 0);

  /** Draw styled blocks (paragraphs with alignment and bold/italic); uses body color. */
  const drawStyledBlocks = (
    blocks: PdfBlock[],
    size = fontSize,
    opts?: { listMarker?: string; indent?: boolean }
  ) => {
    const defaultListMarker = opts?.listMarker ?? '';
    const indentPx = opts?.indent ? 12 : 0;
    const baseX = marginH + indentPx;
    const innerMaxWidth = maxWidth - indentPx;
    for (const block of blocks) {
      const listMarker = block.listMarker ?? defaultListMarker;
      // Extra left indent for list items so markers sit clearly before body text
      const listIndent = block.listMarker ? 10 : 0;
      const blockBaseX = baseX + listIndent;
      const blockInnerMax = innerMaxWidth - listIndent;
      let firstLineOfBlock = true;
      for (const line of block.lines) {
        const runWidth = (seg: PdfSegment) => fonts[seg.type].widthOfTextAtSize(seg.content, size);
        const lineWidth = line.reduce((sum, seg) => sum + runWidth(seg), 0);
        const markerWidth = listMarker ? fonts.text.widthOfTextAtSize(listMarker, size) : 0;
        const totalWidth = lineWidth + markerWidth;
        const align = block.align ?? 'left';
        let startX = blockBaseX;
        if (align === 'center' && totalWidth <= blockInnerMax) {
          startX = blockBaseX + (blockInnerMax - totalWidth) / 2;
        } else if (align === 'right' && totalWidth <= blockInnerMax) {
          startX = blockBaseX + blockInnerMax - totalWidth;
        }
        if (firstLineOfBlock && listMarker) {
          ensureSpace(lineHeight);
          page.drawText(listMarker, { x: startX, y, size, font: fonts.text, color: bodyColor });
          startX += markerWidth;
        }
        if (firstLineOfBlock) firstLineOfBlock = false;
        let x = startX;
        for (let i = 0; i < line.length; i++) {
          const seg = line[i];
          if (!seg.content) continue;
          const useFont = fonts[seg.type];
          const segWidth = useFont.widthOfTextAtSize(seg.content, size);
          if (segWidth > blockInnerMax) {
            // Preserve space runs (split(/\s+/) would collapse multiple spaces)
            const tokens = seg.content.match(/\S+|\s+/g) ?? [];
            for (const token of tokens) {
              if (!token) continue;
              const w = useFont.widthOfTextAtSize(token, size);
              if (x + w > blockBaseX + blockInnerMax && x > blockBaseX) {
                y -= lineHeight;
                x = blockBaseX;
                ensureSpace(lineHeight);
              }
              ensureSpace(lineHeight);
              page.drawText(token, { x, y, size, font: useFont, color: bodyColor });
              x += w;
            }
            continue;
          }
          if (x + segWidth > blockBaseX + blockInnerMax && x > startX) {
            y -= lineHeight;
            x = blockBaseX;
            ensureSpace(lineHeight);
          }
          ensureSpace(lineHeight);
          page.drawText(seg.content, { x, y, size, font: useFont, color: bodyColor });
          x += segWidth;
        }
        y -= lineHeight;
      }
      // Tight gap between list items; slightly more between plain paragraphs
      y -= block.listMarker ? lineHeight * 0.12 : lineHeight * 0.35;
    }
  };

  const d = docJson;

  const ruleColor = rgb(0.8, 0.83, 0.88); // #cbd5e1

  const drawSectionTitle = (text: string) => {
    // Match ResumePdfPreview: paddingVertical 4, paddingHorizontal 8 on the heading box.
    const padV = 4;
    const padH = 8;
    const lhFactor = typeof style.lineHeight === 'number' ? style.lineHeight : 1.4;
    ensureSpace(lineHeight + sectionSpacing + (sectionHeadingStyle === 'outlined' || sectionHeadingStyle === 'fill' || sectionHeadingStyle === 'topBottomLine' ? padV * 2 : 0));
    y -= sectionSpacing;
    const titleSize = sectionTitleSize;
    /** Section titles use titleSize, not body fontSize — fill/outlined boxes must use the same scale or the bar misaligns. */
    const titleLineHeight = titleSize * lhFactor;
    const width = fontHeaderBold.widthOfTextAtSize(text, titleSize);
    let x = marginH;
    if (sectionHeadingAlign === 'center' && width <= maxWidth) {
      x = marginH + (maxWidth - width) / 2;
    } else if (sectionHeadingAlign === 'right' && width <= maxWidth) {
      x = marginH + maxWidth - width;
    }
    /** Bottom edge (min Y) of fill/outlined heading box — used to advance cursor past the bar. */
    let headingBoxBottomY: number | undefined;

    /** Match ResumePdfPreview: equal gap between rules and title (py-2 + leading-none in HTML preview). */
    const topBottomRuleGap = 4;
    const ascApprox = titleSize * 0.72;
    const descApprox = titleSize * 0.22;
    if (sectionHeadingStyle === 'topBottomLine') {
      const lineYAbove = y + ascApprox + topBottomRuleGap;
      page.drawLine({
        start: { x: marginH, y: lineYAbove },
        end: { x: marginH + maxWidth, y: lineYAbove },
        thickness: 1,
        color: primaryColor,
      });
    }
    if (sectionHeadingStyle === 'outlined' || sectionHeadingStyle === 'fill') {
      const boxH = titleLineHeight + padV * 2;
      const boxY = y - titleLineHeight + padV;
      headingBoxBottomY = boxY;
      const boxX = sectionHeadingBoxWidth === 'full' ? marginH : x - padH;
      const boxW = sectionHeadingBoxWidth === 'full' ? maxWidth : width + padH * 2;
      if (sectionHeadingStyle === 'fill') {
        page.drawRectangle({
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          color: primaryColor,
        });
      } else {
        page.drawRectangle({
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          borderColor: primaryColor,
          borderWidth: 1,
        });
      }
    }
    ensureSpace(lineHeight);
    const textColor = sectionHeadingStyle === 'fill' ? rgb(1, 1, 1) : primaryColor;
    page.drawText(text, {
      x,
      y,
      size: titleSize,
      font: fontHeaderBold,
      color: textColor,
    });
    if (sectionHeadingStyle === 'underline') {
      const lineY = y - 2;
      page.drawLine({
        start: { x: marginH, y: lineY },
        end: { x: marginH + maxWidth, y: lineY },
        thickness: 2,
        color: primaryColor,
      });
    } else if (sectionHeadingStyle === 'rule') {
      const lineY = y - 4;
      page.drawLine({
        start: { x: marginH, y: lineY },
        end: { x: marginH + maxWidth, y: lineY },
        thickness: 1,
        color: ruleColor,
      });
    } else if (sectionHeadingStyle === 'topBottomLine') {
      const lineYBelow = y - descApprox - topBottomRuleGap;
      page.drawLine({
        start: { x: marginH, y: lineYBelow },
        end: { x: marginH + maxWidth, y: lineYBelow },
        thickness: 1,
        color: primaryColor,
      });
    }
    // Fill/outlined boxes extend below the title baseline. Advancing by body `lineHeight` only
    // leaves the next baseline *inside* the bar (pdf-lib Y-up: box bottom is min Y). Match
    // ResumePdfPreview `marginBottom: 4` and clear body ascenders below the box.
    if (headingBoxBottomY !== undefined) {
      const headingMarginBottom = 4;
      y = headingBoxBottomY - headingMarginBottom - fontSize;
    } else {
      y -= lineHeight;
    }
  };

  // Header: name / headline sizes follow section heading (see ResumePdfPreview): headline = section + 1pt, name = headline + 2pt
  const headlineSize = sectionTitleSize + 1;
  const nameSize = headlineSize + 2;
  const headlineFont = headerTitleStyle === 'italic' ? fontHeaderItalic : fontHeader;
  const nameFont = headerNameBold ? fontHeaderBold : fontHeader;

  drawLine(d.header.fullName || '', nameSize, nameFont, bodyColor, headerAlign);
  drawLine(d.header.headline || '', headlineSize, headlineFont, primaryColor, headerAlign);
  const headerSectionIcon = (schema.sections ?? []).find(
    (s) => s.type === 'header' || s.id === 'header',
  )?.icon;
  const useContactIcons =
    (headerContactSep === 'icon' || Boolean(headerSectionIcon)) &&
    style.headerContactShowIcons !== false;
  const contactParts = buildContactLineItems(d.header);
  const metaSep = headerContactSep === 'bar' ? ' | ' : ' • ';
  const meta = useContactIcons
    ? contactParts.map((c) => `${contactIconAsciiPrefix(c.kind)}${c.value}`).join('  ')
    : contactParts.map((c) => c.value).join(metaSep);
  drawLine(meta, fontSize - 1, font, secondaryColor, headerAlign);
  drawLine('', fontSize, font);

  // Profile (Summary)
  if (d.summary) {
    drawSectionTitle('Profile');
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
    if (blocks.length > 0) {
      drawStyledBlocks(blocks, fontSize);
    } else {
      drawWrapped(String(d.summary), fontSize, font, bodyColor);
    }
    drawLine('');
  }

  // Professional Experience
  const entryLayout = style.entryLayout ?? 'stacked';
  const entryTitleSize =
    style.entryTitleSize === 's' ? fontSize : style.entryTitleSize === 'l' ? fontSize + 2 : fontSize + 1;
  const entrySubtitleStyle = style.entrySubtitleStyle ?? 'normal';
  const entrySubtitleFont =
    entrySubtitleStyle === 'bold' ? fontBold : entrySubtitleStyle === 'italic' ? fontItalic : font;
  const sameLine = (style.entrySubtitlePlacement ?? 'same-line') === 'same-line';
  const descIndent = !!style.indentDescription;

  if (d.experience?.length) {
    drawSectionTitle('Professional Experience');
    for (const e of d.experience) {
      const role = e.role || '';
      const company = e.company || '';
      const titleStr = sameLine ? (company ? `${role} — ${company}` : role) : role;
      const dates = [e.start, e.end].filter(Boolean).join(' — ');
      const metaParts = [dates, e.location].filter(Boolean);
      const metaStr = metaParts.join(' • ');

      if (entryLayout === 'stacked') {
        drawLine(titleStr, entryTitleSize, fontHeaderBold, bodyColor);
        if (!sameLine && company) drawLine(company, entryTitleSize, entrySubtitleFont, secondaryColor);
        if (metaStr) drawLine(metaStr, fontSize - 1, font, entryMetaColor);
      } else if (entryLayout === 'title-left-meta-right') {
        ensureSpace(lineHeight);
        drawTextAt(marginH, titleStr, entryTitleSize, fontHeaderBold, bodyColor);
        if (metaStr) {
          const metaW = font.widthOfTextAtSize(metaStr, fontSize - 1);
          drawTextAt(marginH + maxWidth - metaW, metaStr, fontSize - 1, font, entryMetaColor);
        }
        y -= lineHeight;
        if (!sameLine && company) drawLine(company, entryTitleSize, entrySubtitleFont, secondaryColor);
      } else if (entryLayout === 'meta-left-title-right') {
        ensureSpace(lineHeight);
        if (metaStr) drawTextAt(marginH, metaStr, fontSize - 1, font, entryMetaColor);
        const titleW = fontHeaderBold.widthOfTextAtSize(titleStr, entryTitleSize);
        drawTextAt(marginH + maxWidth - titleW, titleStr, entryTitleSize, fontHeaderBold, bodyColor);
        y -= lineHeight;
        if (!sameLine && company) drawLine(company, entryTitleSize, entrySubtitleFont, secondaryColor);
      } else {
        // meta-stacked-left-title-right
        if (metaStr) drawLine(metaStr, fontSize - 1, font, entryMetaColor);
        drawLine(titleStr, entryTitleSize, fontHeaderBold, bodyColor);
        if (!sameLine && company) drawLine(company, entryTitleSize, entrySubtitleFont, secondaryColor);
      }

      if (e.descriptionHtml) {
        const blocks = htmlToPdfBlocks(e.descriptionHtml);
        if (blocks.length > 0) {
          drawStyledBlocks(blocks, fontSize, { indent: descIndent });
        }
      }
      drawLine('');
    }
  }

  // Education
  if (d.education?.length) {
    drawSectionTitle('Education');
    for (const ed of d.education) {
      const line = `${ed.school}${ed.degree ? ` — ${ed.degree}` : ''}`;
      drawLine(line, fontSize, fontHeaderBold, bodyColor);
      const dates = [ed.start, ed.end].filter(Boolean).join(' — ');
      if (dates) drawLine(dates, fontSize - 1, font, entryMetaColor);
    }
    drawLine('');
  }

  // Skills
  if (d.skillEntries?.length) {
    drawSectionTitle('Skills');
    const skillLayout = style.skillLayout ?? 'normal';

    const wrapToWidth = (text: string, maxInnerW: number, useFont: PDFFont, size: number): string[] => {
      const t = text.trim();
      if (!t) return [''];
      const words = t.split(/\s+/);
      const lines: string[] = [];
      let cur = '';
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (useFont.widthOfTextAtSize(next, size) <= maxInnerW) cur = next;
        else {
          if (cur) lines.push(cur);
          cur = w;
        }
      }
      if (cur) lines.push(cur);
      return lines.length ? lines : [''];
    };

    if (skillLayout === 'table') {
      const col1W = maxWidth * 0.28;
      const pad = 6;
      const inner1 = Math.max(20, col1W - pad * 2);
      const inner2 = Math.max(40, maxWidth - col1W - pad * 2);
      const cellFs = Math.max(8, fontSize - 1);
      const borderRgb = rgb(0, 0, 0);
      const tableTopY = y;
      const rowDividerYs: number[] = [y];

      type RowSpec = {
        left: string;
        right: string;
        leftFont: PDFFont;
        rightFont: PDFFont;
        size: number;
      };
      const rows: RowSpec[] = [
        {
          left: 'Category',
          right: 'Technologies and Tools',
          leftFont: fontHeaderBold,
          rightFont: fontHeaderBold,
          size: fontSize,
        },
        ...d.skillEntries!.map((s) => {
          let right = skillDescriptionPlainText(s.descriptionHtml);
          if (s.level) {
            right = right ? `${right} (Level: ${s.level})` : `Level: ${s.level}`;
          }
          return {
            left: s.skill,
            right,
            leftFont: fontBold,
            rightFont: font,
            size: cellFs,
          };
        }),
      ];

      for (const row of rows) {
        const linesL = wrapToWidth(row.left, inner1, row.leftFont, row.size);
        const linesR = wrapToWidth(row.right, inner2, row.rightFont, row.size);
        const n = Math.max(linesL.length, linesR.length);
        for (let i = 0; i < n; i++) {
          ensureSpace(lineHeight);
          const tL = linesL[i] ?? '';
          const tR = linesR[i] ?? '';
          if (tL) {
            page.drawText(tL, {
              x: marginH + pad,
              y,
              size: row.size,
              font: row.leftFont,
              color: bodyColor,
            });
          }
          if (tR) {
            page.drawText(tR, {
              x: marginH + col1W + pad,
              y,
              size: row.size,
              font: row.rightFont,
              color: bodyColor,
            });
          }
          y -= lineHeight;
        }
        rowDividerYs.push(y);
        y -= 2;
      }

      const tableBottomY = y;
      const h = tableTopY - tableBottomY;
      if (h > 0) {
        page.drawRectangle({
          x: marginH,
          y: tableBottomY,
          width: maxWidth,
          height: h,
          borderColor: borderRgb,
          borderWidth: 1,
        });
        page.drawLine({
          start: { x: marginH + col1W, y: tableBottomY },
          end: { x: marginH + col1W, y: tableTopY },
          thickness: 1,
          color: borderRgb,
        });
        for (let i = 1; i < rowDividerYs.length; i++) {
          const yy = rowDividerYs[i];
          page.drawLine({
            start: { x: marginH, y: yy },
            end: { x: marginH + maxWidth, y: yy },
            thickness: 1,
            color: borderRgb,
          });
        }
      }
      drawLine('');
    } else {
      for (const s of d.skillEntries) {
        drawLine(s.skill, fontSize, fontHeaderBold, bodyColor);
        if (s.descriptionHtml) {
          const blocks = htmlToPdfBlocks(s.descriptionHtml);
          if (blocks.length > 0) {
            drawStyledBlocks(blocks, fontSize, { indent: descIndent });
          }
        }
        if (s.level) {
          drawLine(`Level: ${s.level}`, fontSize - 1, font, entryMetaColor);
        }
        drawLine('');
      }
    }
  }

  const pdfBytes = await pdfDoc.save();
  return pdfBytes;
}

