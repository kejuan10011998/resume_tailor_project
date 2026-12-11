'use client';

import React, { useLayoutEffect, useRef } from 'react';
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  PDFViewer,
  Svg,
  Path,
  Circle,
  Rect,
} from '@react-pdf/renderer';
import type {
  ResumeDocument,
  TemplateSchema,
  SectionConfig,
  PdfSegment,
  PdfBlock,
} from '@/components/editor/types';
import { htmlToPdfSegments, htmlToPdfBlocks } from '@/lib/pdfSegments';
import { getPdfFontVariant } from '@/lib/pdfFonts';
import { registerPdfFonts } from '@/lib/pdfFontRegister';
import { summaryToDisplayHtml } from '@/lib/summaryHtml';
import { skillDescriptionPlainText } from '@/lib/skillDescriptionPlain';
import {
  buildContactLineItems,
  contactIconBoxPixelSize,
  contactIconPixelSize,
  type ContactIconKind,
  type ContactIconSize,
} from '@/lib/contactIcons';
import {
  resolveSectionHeadingIcon,
  SECTION_ICON_SVG,
  type SectionIconId,
  isSectionIconId,
} from '@/lib/sectionIcons';

// Ensure custom Design fonts are available for PDF preview/export.
registerPdfFonts();

function buildStyles(schema: TemplateSchema) {
  const style = schema.style;
  const baseSize = style.fontSize || 11;
  const layout = schema.layoutConfig ?? {};
  const marginH = typeof layout.pageMargin === 'number' ? layout.pageMargin : 32;
  const marginV =
    typeof layout.pageMarginTopBottom === 'number' ? layout.pageMarginTopBottom : marginH;
  const sectionSpacing = typeof style.spacing === 'number' ? style.spacing : 8;
  const lineHeight = typeof style.lineHeight === 'number' ? style.lineHeight : 1.4;

  const headerFamily = style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica';
  const contentFamily = style.fontFamilyContent ?? style.fontFamily ?? 'Helvetica';
  const headerFont = getPdfFontVariant(headerFamily, 'regular');
  const headerFontBold = getPdfFontVariant(headerFamily, 'bold');
  const headerFontItalic = getPdfFontVariant(headerFamily, 'italic');
  const contentFont = getPdfFontVariant(contentFamily, 'regular');
  const contentFontItalic = getPdfFontVariant(contentFamily, 'italic');
  const contentFontBold = getPdfFontVariant(contentFamily, 'bold');
  const contentFontBoldItalic = getPdfFontVariant(contentFamily, 'boldItalic');

  const sh = schema.style.sectionHeadingSize ?? 'm';
  const sectionHeadingFontSize =
    sh === 's' ? baseSize + 3 : sh === 'l' ? baseSize + 5 : sh === 'xl' ? baseSize + 6 : baseSize + 4;
  const headlineFontSize = sectionHeadingFontSize + 1;
  const nameFontSize = headlineFontSize + 2;

  return StyleSheet.create({
    viewer: {
      width: '100%',
      height: '100%',
    },
    page: {
      paddingTop: marginV,
      paddingBottom: marginV,
      paddingHorizontal: marginH + 8,
      backgroundColor: style.backgroundColor ?? '#ffffff',
      fontSize: baseSize,
      lineHeight,
      fontFamily: contentFont,
    },
    name: {
      fontFamily: style.headerNameBold !== false ? headerFontBold : headerFont,
      marginBottom: 4,
      /** +2 pt vs headline; headline is +1 pt vs section heading */
      fontSize: nameFontSize,
      color: style.headerNameColor ?? '#111827',
      textTransform: (style.headerNameCase ?? 'sentence') === 'uppercase' ? 'uppercase' : (style.headerNameCase ?? 'sentence') === 'lowercase' ? 'lowercase' : 'none',
    },
    headline: {
      /** +1 pt vs section heading */
      fontSize: headlineFontSize,
      fontFamily: style.headerTitleStyle === 'italic' ? headerFontItalic : headerFont,
      color: style.headerTitleColor ?? style.primaryColor,
      marginBottom: 4,
      textTransform: (style.headerTitleCase ?? 'sentence') === 'uppercase' ? 'uppercase' : (style.headerTitleCase ?? 'sentence') === 'lowercase' ? 'lowercase' : 'none',
    },
    meta: {
      fontSize: baseSize - 1,
      fontFamily: contentFont,
      color: style.secondaryColor || '#64748b',
      marginBottom: 12,
    },
    section: {
      marginBottom: sectionSpacing,
    },
    sectionTitle: {
      fontSize: sectionHeadingFontSize,
      fontFamily: headerFontBold,
      color: style.primaryColor,
      marginBottom: 4,
      textTransform: schema.style.sectionHeadingCase === 'capitalize' ? 'capitalize' : 'uppercase',
      textAlign: schema.style.sectionHeadingAlign ?? 'left',
    },
    paragraph: {
      fontSize: baseSize,
      fontFamily: contentFont,
      marginBottom: 2,
    },
    itemTitle: {
      fontSize:
        style.entryTitleSize === 's'
          ? baseSize
          : style.entryTitleSize === 'l'
          ? baseSize + 2
          : baseSize + 1,
      fontFamily: headerFontBold,
      marginBottom: 1,
    },
    itemSubtitle: {
      fontSize:
        style.entryTitleSize === 's'
          ? baseSize
          : style.entryTitleSize === 'l'
          ? baseSize + 2
          : baseSize + 1,
      fontWeight: style.entrySubtitleStyle === 'bold' ? 600 : 400,
      fontFamily:
        style.entrySubtitleStyle === 'italic' ? contentFontItalic : contentFont,
      color: style.secondaryColor || '#64748b',
    },
    itemMeta: {
      fontSize: baseSize - 1,
      fontFamily: contentFont,
      color: style.entryMetaColor ?? style.secondaryColor ?? '#64748b',
      marginBottom: 2,
    },
    bullet: {
      fontSize: baseSize,
      fontFamily: contentFont,
      marginLeft: 8,
    },
    descriptionLine: {
      fontSize: baseSize,
      fontFamily: contentFont,
      marginBottom: 2,
    },
    bold: {
      fontFamily: contentFontBold,
    },
    italic: {
      fontFamily: contentFontItalic,
    },
    boldItalic: {
      fontFamily: contentFontBoldItalic,
    },
  });
}

/** Vector contact icons — standard PDF fonts lack emoji glyphs. */
function ContactPdfGlyph({
  kind,
  color = '#64748b',
  size = 10,
}: {
  kind: ContactIconKind;
  color?: string;
  size?: number;
}) {
  if (kind === 'email') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Rect x="2" y="4" width="20" height="16" rx="2" stroke={color} strokeWidth={2} fill="none" />
        <Path d="M22 7L12 13 2 7" stroke={color} strokeWidth={2} fill="none" />
      </Svg>
    );
  }
  if (kind === 'phone') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.81.36 1.6.7 2.35a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.73-1.27a2 2 0 0 1 2.11-.45c.75.34 1.54.57 2.35.7A2 2 0 0 1 22 16.92z"
          stroke={color}
          strokeWidth={2}
          fill="none"
        />
      </Svg>
    );
  }
  if (kind === 'location') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"
          stroke={color}
          strokeWidth={2}
          fill="none"
        />
        <Circle cx="12" cy="10" r="3" stroke={color} strokeWidth={2} fill="none" />
      </Svg>
    );
  }
  if (kind === 'github') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.71.5.1.68-.22.68-.49 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0112 6.84c.85 0 1.7.12 2.5.34 1.9-1.32 2.74-1.05 2.74-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.81 0 .27.18.59.69.49A10.03 10.03 0 0022 12.26C22 6.58 17.52 2 12 2z"
          fill={color}
        />
      </Svg>
    );
  }
  if (kind === 'linkedin') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-4 0v7h-4v-7a6 6 0 016-6zM2 9h4v12H2z"
          fill={color}
        />
        <Circle cx="4" cy="4" r="2" fill={color} />
      </Svg>
    );
  }
  if (kind === 'orcid') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth={2} fill="none" />
        <Path d="M8 16V8M8 12h4.5a2.5 2.5 0 010 5H8" stroke={color} strokeWidth={2} fill="none" />
      </Svg>
    );
  }
  if (kind === 'website') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth={2} fill="none" />
        <Path d="M2 12h20M12 2a15 15 0 010 20M12 2a15 15 0 000 20" stroke={color} strokeWidth={2} fill="none" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"
        stroke={color}
        strokeWidth={2}
        fill="none"
      />
      <Path
        d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"
        stroke={color}
        strokeWidth={2}
        fill="none"
      />
    </Svg>
  );
}

function ContactPdfIcon({
  kind,
  color = '#64748b',
  iconSize = 'm',
  iconStyle = 'outlined-circle',
}: {
  kind: ContactIconKind;
  color?: string;
  iconSize?: ContactIconSize;
  iconStyle?: TemplateSchema['style']['headerContactIconStyle'];
}) {
  const glyphSize = contactIconPixelSize(iconSize);
  const box = contactIconBoxPixelSize(iconSize);
  const glyph = <ContactPdfGlyph kind={kind} color={color} size={glyphSize} />;
  if (!iconStyle || iconStyle === 'plain') {
    return <View style={{ width: box, height: box, justifyContent: 'center', alignItems: 'center' }}>{glyph}</View>;
  }
  const isSolid = iconStyle.startsWith('solid');
  const isCircle = iconStyle.endsWith('circle');
  const isRounded = iconStyle.includes('rounded');
  return (
    <View
      style={{
        width: box,
        height: box,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: isSolid ? '#cbd5e1' : 'transparent',
        borderWidth: isSolid ? 0 : 1,
        borderColor: '#94a3b8',
        borderRadius: isCircle ? box / 2 : isRounded ? 4 : 0,
      }}
    >
      <ContactPdfGlyph kind={kind} color={isSolid ? '#334155' : color} size={glyphSize} />
    </View>
  );
}

function SectionPdfGlyph({
  icon,
  color,
  size,
  strokeWidth = 2,
}: {
  icon: SectionIconId;
  color: string;
  size: number;
  strokeWidth?: number;
}) {
  const spec = SECTION_ICON_SVG[icon] ?? SECTION_ICON_SVG.star;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {(spec.fillPaths ?? []).map((d, i) => (
        <Path key={`f-${i}`} d={d} fill={color} stroke="none" />
      ))}
      {(spec.circles ?? []).map((c, i) => (
        <Circle
          key={`c-${i}`}
          cx={c.cx}
          cy={c.cy}
          r={c.r}
          stroke={color}
          strokeWidth={strokeWidth}
          fill="none"
        />
      ))}
      {spec.paths.map((d, i) => (
        <Path key={`p-${i}`} d={d} stroke={color} strokeWidth={strokeWidth} fill="none" />
      ))}
    </Svg>
  );
}

function SectionPdfIcon({
  icon,
  color = '#334155',
  size = 11,
  filled = false,
  lineHeight = 14,
}: {
  icon?: string;
  color?: string;
  size?: number;
  filled?: boolean;
  /** Match heading line box so icon centers with title text. */
  lineHeight?: number;
}) {
  if (!icon || !isSectionIconId(icon)) return null;
  const glyphSize = Math.min(size, lineHeight);
  const box = Math.max(lineHeight, glyphSize);

  if (!filled) {
    return (
      <View
        style={{
          width: box,
          height: box,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <SectionPdfGlyph icon={icon} color={color} size={glyphSize} strokeWidth={2} />
      </View>
    );
  }

  return (
    <View
      style={{
        width: box,
        height: box,
        borderRadius: box / 2,
        backgroundColor: color,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <SectionPdfGlyph icon={icon} color="#ffffff" size={Math.max(8, glyphSize - 3)} strokeWidth={2} />
    </View>
  );
}

function renderPdfSegments(
  segments: PdfSegment[],
  styles: ReturnType<typeof buildStyles>,
  baseStyle: 'paragraph' | 'bullet',
  fallbackHtml?: string
) {
  const styleMap = {
    text: undefined,
    bold: styles.bold,
    italic: styles.italic,
    boldItalic: styles.boldItalic,
  };
  if (segments.length > 0) {
    return (
      <Text style={styles[baseStyle]}>
        {segments.map((seg, idx) => {
          if (!seg.content) return null;
          const segStyle = styleMap[seg.type];
          return (
            <Text key={idx} style={segStyle}>
              {seg.content}
            </Text>
          );
        })}
      </Text>
    );
  }
  if (fallbackHtml && fallbackHtml.replace(/<[^>]+>/g, ' ').trim()) {
    return (
      <Text style={styles[baseStyle]}>
        {fallbackHtml.replace(/<[^>]+>/g, ' ').trim()}
      </Text>
    );
  }
  return null;
}

function renderPdfBlocks(
  blocks: PdfBlock[],
  styles: ReturnType<typeof buildStyles>,
  fallbackHtml?: string,
  options?: { listMarker?: string; indent?: boolean }
) {
  const listMarker = options?.listMarker ?? '';
  const indent = options?.indent ?? false;
  if (!blocks.length) {
    if (fallbackHtml && fallbackHtml.replace(/<[^>]+>/g, ' ').trim()) {
      return (
        <View style={indent ? { marginLeft: 12 } : undefined}>
          <Text style={styles.paragraph}>
            {listMarker}
            {fallbackHtml.replace(/<[^>]+>/g, ' ').trim()}
          </Text>
        </View>
      );
    }
    return null;
  }
  const styleMap = {
    text: undefined,
    bold: styles.bold,
    italic: styles.italic,
    boldItalic: styles.boldItalic,
  };
  return (
    <View style={indent ? { marginLeft: 12 } : undefined}>
      {blocks.map((block, bi) => {
        const blockMarker = block.listMarker ?? listMarker;
        const isList = Boolean(block.listMarker || listMarker);
        // List items: tight gap (~same as line height). Plain paragraphs: slight air.
        const blockGap = isList ? 1 : 2;
        return (
          <View key={bi} style={{ marginBottom: bi === blocks.length - 1 ? 0 : blockGap }}>
            {block.lines.map((segments, li) => (
              <Text
                key={li}
                style={[
                  styles.descriptionLine,
                  {
                    marginBottom: li === block.lines.length - 1 ? 0 : isList ? 0 : 2,
                    ...(block.align ? { textAlign: block.align } : {}),
                  },
                ]}
              >
                {li === 0 && blockMarker ? (
                  <Text style={{ fontFamily: 'Helvetica' }}>{blockMarker}</Text>
                ) : null}
                {segments.map((seg, si) => {
                  if (!seg.content) return null;
                  const segStyle = styleMap[seg.type];
                  return (
                    <Text key={si} style={segStyle}>
                      {seg.content}
                    </Text>
                  );
                })}
              </Text>
            ))}
          </View>
        );
      })}
    </View>
  );
}

export function ResumePdfDocument({
  schema,
  document,
}: {
  schema: TemplateSchema;
  document: ResumeDocument;
}) {
  const styles = buildStyles(schema);
  const d = document;

  const isVisible = (type: SectionConfig['type']) =>
    schema.sections.some((s) => s.type === type && s.visible);

  const iconMode = schema.style.sectionIconMode ?? 'outline';
  const sectionIconId = (type: SectionConfig['type'] | string) => {
    const cfg =
      schema.sections.find((s) => s.type === type) ||
      schema.sections.find((s) => s.id === type);
    return resolveSectionHeadingIcon(cfg, iconMode, type);
  };

  const headingTitle = (text: string, iconId?: string, colorOverride?: string) => {
    const baseSize = schema.style.fontSize || 11;
    const sh = schema.style.sectionHeadingSize ?? 'm';
    const titleSize =
      sh === 's' ? baseSize + 3 : sh === 'l' ? baseSize + 5 : sh === 'xl' ? baseSize + 6 : baseSize + 4;
    const lineBox = Math.round(titleSize * 1.15);
    return (
      <View
        wrap={false}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          marginBottom: 0,
          minHeight: lineBox,
        }}
      >
        {iconId ? (
          <SectionPdfIcon
            icon={iconId}
            color={colorOverride ?? schema.style.primaryColor ?? '#334155'}
            size={titleSize}
            lineHeight={lineBox}
            filled={iconMode === 'filled'}
          />
        ) : null}
        <Text
          style={[
            styles.sectionTitle,
            {
              marginBottom: 0,
              lineHeight: 1.15,
              ...(colorOverride ? { color: colorOverride } : {}),
            },
          ]}
        >
          {text}
        </Text>
      </View>
    );
  };

  /** Keep heading (icon + title + rules) on one page; avoid orphan icons. */
  const wrapHeading = (node: React.ReactNode) => (
    <View wrap={false} minPresenceAhead={48} style={{ marginBottom: 4 }}>
      {node}
    </View>
  );

  const renderHeading = (text: string, typeForIcon?: SectionConfig['type'] | string) => {
    const iconId = typeForIcon ? sectionIconId(typeForIcon) : undefined;
    const styleKind = schema.style.sectionHeadingStyle ?? 'plain';
    const primaryColor = schema.style.primaryColor;
    if (styleKind === 'underline') {
      return wrapHeading(
        <View
          style={{
            borderBottomWidth: 2,
            borderBottomColor: primaryColor,
            paddingBottom: 2,
          }}
        >
          {headingTitle(text, iconId)}
        </View>,
      );
    }
    if (styleKind === 'rule') {
      return wrapHeading(
        <View>
          {headingTitle(text, iconId)}
          <View
            style={{
              borderBottomWidth: 1,
              borderBottomColor: '#cbd5e1',
              marginTop: 2,
            }}
          />
        </View>,
      );
    }
    const boxWidth = schema.style.sectionHeadingBoxWidth ?? 'wrap';
    const align = schema.style.sectionHeadingAlign ?? 'left';
    const justifyContent = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
    if (styleKind === 'outlined') {
      const box = (
        <View
          style={{
            borderWidth: 1,
            borderColor: primaryColor,
            paddingVertical: 4,
            paddingHorizontal: 8,
            ...(boxWidth === 'full' ? { alignSelf: 'stretch' as const } : {}),
          }}
        >
          {headingTitle(text, iconId)}
        </View>
      );
      return wrapHeading(
        boxWidth === 'wrap' ? (
          <View style={{ flexDirection: 'row', width: '100%', justifyContent }}>{box}</View>
        ) : (
          box
        ),
      );
    }
    if (styleKind === 'fill') {
      const box = (
        <View
          style={{
            backgroundColor: primaryColor,
            paddingVertical: 4,
            paddingHorizontal: 8,
            ...(boxWidth === 'full' ? { alignSelf: 'stretch' as const } : {}),
          }}
        >
          {headingTitle(text, iconId, '#fff')}
        </View>
      );
      return wrapHeading(
        boxWidth === 'wrap' ? (
          <View style={{ flexDirection: 'row', width: '100%', justifyContent }}>{box}</View>
        ) : (
          box
        ),
      );
    }
    if (styleKind === 'topBottomLine') {
      const pad = 4;
      return wrapHeading(
        <View>
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: primaryColor,
              marginBottom: pad,
            }}
          />
          {headingTitle(text, iconId)}
          <View
            style={{
              borderBottomWidth: 1,
              borderBottomColor: primaryColor,
              marginTop: pad,
            }}
          />
        </View>,
      );
    }
    return wrapHeading(headingTitle(text, iconId));
  };

  const contactSep = schema.style.headerContactSeparator ?? 'bullet';
  const metaSep = schema.style.headerContactSeparatorChar ?? (contactSep === 'bar' ? ' | ' : ' • ');
  const headerSectionIcon = schema.sections.find(
    (s) => s.type === 'header' || s.id === 'header',
  )?.icon;
  const useContactIcons =
    (contactSep === 'icon' || Boolean(headerSectionIcon)) &&
    schema.style.headerContactShowIcons !== false;
  const contactItems = buildContactLineItems(d.header);
  const contactIconSize = (schema.style.headerContactIconSize ?? 'm') as ContactIconSize;
  const contactIconStyle = schema.style.headerContactIconStyle ?? 'outlined-circle';
  const contactLayout = schema.style.headerContactLayout ?? 'single-line';
  const contactSingleLine = contactLayout !== 'two-column';
  /** Strip protocol so icon+URL rows fit on one line more often. */
  const contactDisplayValue = (kind: ContactIconKind, value: string) => {
    if (
      kind === 'github' ||
      kind === 'linkedin' ||
      kind === 'orcid' ||
      kind === 'website' ||
      kind === 'link'
    ) {
      return value.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    }
    return value;
  };
  const meta = useContactIcons
    ? ''
    : contactItems.map((c) => c.value).join(metaSep);

  const BUILTIN_TYPES = new Set<SectionConfig['type']>([
    'header',
    'summary',
    'experience',
    'education',
    'skills',
  ]);
  const orderedSections = [...schema.sections]
    .filter((s) => s.visible)
    .sort((a, b) => a.order - b.order);
  const seenIds = new Set<string>();
  const seenBuiltinTypes = new Set<SectionConfig['type']>();
  const uniqueOrderedSections = orderedSections.filter((s) => {
    if (seenIds.has(s.id)) return false;
    if (BUILTIN_TYPES.has(s.type)) {
      if (seenBuiltinTypes.has(s.type)) return false;
      seenBuiltinTypes.add(s.type);
    }
    seenIds.add(s.id);
    return true;
  });

  const renderSectionContent = (section: SectionConfig) => {
    switch (section.type) {
      case 'header': {
        const titlePos = schema.style.headerTitlePosition ?? 'below';
        const align = schema.style.headerAlign ?? 'left';
        const textAlign = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
        return (
          <View style={{ width: '100%' }}>
            {titlePos === 'same-line' && d.header.headline ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8, marginBottom: 4, justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start' }}>
                <Text style={[styles.name, { textAlign }]}>{d.header.fullName}</Text>
                <Text style={[styles.headline, { textAlign }]}>{d.header.headline}</Text>
              </View>
            ) : (
              <>
                <Text style={[styles.name, { textAlign }]}>{d.header.fullName}</Text>
                {d.header.headline ? <Text style={[styles.headline, { textAlign }]}>{d.header.headline}</Text> : null}
              </>
            )}
            {useContactIcons && contactItems.length > 0 ? (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: contactSingleLine ? 'nowrap' : 'wrap',
                  flexGrow: 0,
                  gap: contactSingleLine ? 6 : 8,
                  marginTop: 4,
                  marginBottom: 12,
                  width: '100%',
                  justifyContent:
                    align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                {contactItems.map((item, i) => (
                  <View
                    key={`${item.kind}-${i}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                      flexShrink: contactSingleLine ? 1 : 0,
                      maxWidth: contactSingleLine ? '100%' : undefined,
                    }}
                  >
                    <ContactPdfIcon
                      kind={item.kind}
                      color={schema.style.secondaryColor ?? '#64748b'}
                      iconSize={contactIconSize}
                      iconStyle={contactIconStyle}
                    />
                    <Text
                      style={{
                        fontSize: (schema.style.fontSize || 11) - 1,
                        fontFamily: getPdfFontVariant(
                          schema.style.fontFamilyContent ?? schema.style.fontFamily ?? 'Helvetica',
                          'regular',
                        ),
                        color: schema.style.secondaryColor || '#64748b',
                        flexShrink: 1,
                      }}
                      wrap={!contactSingleLine}
                    >
                      {contactDisplayValue(item.kind, item.value)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : meta ? (
              <Text style={[styles.meta, { textAlign }]}>{meta}</Text>
            ) : null}
          </View>
        );
      }
      case 'summary':
        if (!d.summary) return null;
        {
          const summaryHtml = summaryToDisplayHtml(d.summary);
          const summaryBlocks = htmlToPdfBlocks(summaryHtml);
          return (
            <View style={styles.section}>
              {renderHeading('Profile', 'summary')}
              <View style={{ marginTop: 4 }}>
                {renderPdfBlocks(summaryBlocks, styles, summaryHtml)}
              </View>
            </View>
          );
        }
      case 'experience':
        if (!d.experience.length) return null;
        return (
          <View style={styles.section}>
            {renderHeading('Professional Experience', 'experience')}
            {d.experience.map((e) => {
              const dates = [e.start, e.end].filter(Boolean).join(' — ');
              const meta = [dates, e.location].filter(Boolean).join(' • ');
              const layout = schema.style.entryLayout ?? 'stacked';
              const sameLine = (schema.style.entrySubtitlePlacement ?? 'same-line') === 'same-line';
              const titleBlock = (
                <View>
                  {sameLine ? (
                    <Text style={styles.itemTitle}>
                      {e.role}
                      {e.company ? (
                        <>
                          {' — '}
                          <Text style={styles.itemSubtitle}>{e.company}</Text>
                        </>
                      ) : null}
                    </Text>
                  ) : (
                    <>
                      <Text style={styles.itemTitle}>{e.role}</Text>
                      {e.company ? (
                        <Text style={[styles.itemSubtitle, { marginBottom: 0 }]}>{e.company}</Text>
                      ) : null}
                    </>
                  )}
                </View>
              );
              const metaBlock =
                meta ? <Text style={styles.itemMeta}>{meta}</Text> : null;
              const descOptions = { indent: !!schema.style.indentDescription };
              return (
                <View key={e.id} style={{ marginBottom: 4 }}>
                  {layout === 'stacked' && (
                    <>
                      {titleBlock}
                      {metaBlock}
                    </>
                  )}
                  {layout === 'title-left-meta-right' && (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 2 }}>
                      {titleBlock}
                      {metaBlock}
                    </View>
                  )}
                  {layout === 'meta-left-title-right' && (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 2 }}>
                      {metaBlock}
                      {titleBlock}
                    </View>
                  )}
                  {layout === 'meta-stacked-left-title-right' && (
                    <View style={{ flexDirection: 'row', gap: 12, marginBottom: 2 }}>
                      <View style={{ minWidth: 80 }}>{metaBlock}</View>
                      <View style={{ flex: 1 }}>{titleBlock}</View>
                    </View>
                  )}
                  {(e.descriptionHtml ||
                    schema.descriptionPdfBlocks?.[e.id]?.length ||
                    (schema.descriptionPdfSegments && schema.descriptionPdfSegments[e.id])) ? (
                    (() => {
                      const blocks =
                        (e.descriptionHtml != null && e.descriptionHtml !== '')
                          ? htmlToPdfBlocks(e.descriptionHtml)
                          : (schema.descriptionPdfBlocks?.[e.id] ?? []);
                      if (blocks.length > 0)
                        return renderPdfBlocks(blocks, styles, e.descriptionHtml ?? undefined, descOptions);
                      const segments =
                        (e.descriptionHtml != null && e.descriptionHtml !== '')
                          ? htmlToPdfSegments(e.descriptionHtml)
                          : (schema.descriptionPdfSegments?.[e.id] ?? []);
                      return renderPdfSegments(
                        segments,
                        styles,
                        'paragraph',
                        e.descriptionHtml ?? undefined
                      );
                    })()
                  ) : null}
                </View>
              );
            })}
          </View>
        );
      case 'education':
        if (!d.education.length) return null;
        return (
          <View style={styles.section}>
            {renderHeading('Education', 'education')}
            {d.education.map((ed) => {
              const dates = [ed.start, ed.end, ed.location].filter(Boolean).join(' — ');
              const order: 'degree-school' | 'school-degree' =
                schema.style.educationTitleOrder ?? 'degree-school';
              const titleText =
                order === 'degree-school'
                  ? `${ed.degree ?? ''}${ed.degree && ed.school ? ' — ' : ''}${ed.school}`
                  : `${ed.school}${ed.degree ? ` — ${ed.degree}` : ''}`;
              return (
                <View key={ed.id} style={{ marginBottom: 4 }}>
                  <Text style={styles.itemTitle}>{titleText}</Text>
                  {dates ? <Text style={styles.itemMeta}>{dates}</Text> : null}
                </View>
              );
            })}
          </View>
        );
      case 'skills':
        if (!(d.skillEntries?.length ?? 0)) return null;
        {
          const skillLayout = schema.style.skillLayout ?? 'normal';
          const tableBorder = '#000000';
          const cellPad = 6;
          if (skillLayout === 'table') {
            return (
              <View style={styles.section}>
                {renderHeading('Skills', 'skills')}
                <View style={{ borderWidth: 1, borderColor: tableBorder, borderStyle: 'solid' }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      borderBottomWidth: 1,
                      borderBottomColor: tableBorder,
                      borderBottomStyle: 'solid',
                    }}
                  >
                    <View
                      style={{
                        width: '28%',
                        borderRightWidth: 1,
                        borderRightColor: tableBorder,
                        borderRightStyle: 'solid',
                        padding: cellPad,
                      }}
                    >
                      <Text style={[styles.itemTitle, { marginBottom: 0 }]}>Category</Text>
                    </View>
                    <View style={{ width: '72%', padding: cellPad }}>
                      <Text style={[styles.itemTitle, { marginBottom: 0 }]}>Technologies and Tools</Text>
                    </View>
                  </View>
                  {d.skillEntries!.map((e, idx) => (
                    <View
                      key={e.id}
                      style={{
                        flexDirection: 'row',
                        borderBottomWidth: idx < d.skillEntries!.length - 1 ? 1 : 0,
                        borderBottomColor: tableBorder,
                        borderBottomStyle: 'solid',
                      }}
                    >
                      <View
                        style={{
                          width: '28%',
                          borderRightWidth: 1,
                          borderRightColor: tableBorder,
                          borderRightStyle: 'solid',
                          padding: cellPad,
                        }}
                      >
                        <Text style={[styles.itemTitle, { marginBottom: 0 }]}>{e.skill}</Text>
                      </View>
                      <View style={{ width: '72%', padding: cellPad }}>
                        <Text style={[styles.paragraph, { marginBottom: 0 }]}>
                          {[
                            skillDescriptionPlainText(e.descriptionHtml),
                            e.level ? `(Level: ${e.level})` : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            );
          }
          return (
            <View style={styles.section}>
              {renderHeading('Skills', 'skills')}
              {d.skillEntries!.map((e, idx) => (
                <View
                  key={e.id}
                  style={{ marginBottom: idx === d.skillEntries!.length - 1 ? 0 : 2 }}
                >
                  <Text style={[styles.itemTitle, { marginBottom: 1 }]}>{e.skill}</Text>
                  {(e.descriptionHtml ||
                    schema.descriptionPdfBlocks?.[e.id]?.length ||
                    (schema.descriptionPdfSegments && schema.descriptionPdfSegments[e.id])) ? (
                    (() => {
                      const blocks =
                        (e.descriptionHtml != null && e.descriptionHtml !== '')
                          ? htmlToPdfBlocks(e.descriptionHtml)
                          : (schema.descriptionPdfBlocks?.[e.id] ?? []);
                      if (blocks.length > 0)
                        return renderPdfBlocks(blocks, styles, e.descriptionHtml ?? undefined, {
                          indent: !!schema.style.indentDescription,
                        });
                      const segments =
                        (e.descriptionHtml != null && e.descriptionHtml !== '')
                          ? htmlToPdfSegments(e.descriptionHtml)
                          : (schema.descriptionPdfSegments?.[e.id] ?? []);
                      return renderPdfSegments(
                        segments,
                        styles,
                        'paragraph',
                        e.descriptionHtml ?? undefined
                      );
                    })()
                  ) : null}
                  {e.level ? (
                    <Text style={styles.itemMeta}>Level: {e.level}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          );
        }
      case 'custom': {
        const entries = (d.customSections ?? []).filter(
          (e) => e.sectionId === section.id
        );
        if (!entries.length) return null;
        const isSkill = section.fieldKey === 'skill';
        return (
          <View key={section.id} style={styles.section}>
            {renderHeading(section.label, section.id)}
            {entries.map((e) => {
              const dates =
                !isSkill &&
                [e.start, e.end, e.location].filter(Boolean).join(' — ');
              return (
                <View key={e.id} style={{ marginBottom: 4 }}>
                  <Text style={styles.itemTitle}>{e.title}</Text>
                  {e.subtitle && !isSkill ? (
                    <Text style={styles.itemMeta}>{e.subtitle}</Text>
                  ) : null}
                  {dates ? (
                    <Text style={styles.itemMeta}>{dates}</Text>
                  ) : null}
                  {(e.descriptionHtml ||
                    schema.descriptionPdfBlocks?.[e.id]?.length ||
                    (schema.descriptionPdfSegments && schema.descriptionPdfSegments[e.id])) ? (
                    (() => {
                      const blocks =
                        (e.descriptionHtml != null && e.descriptionHtml !== '')
                          ? htmlToPdfBlocks(e.descriptionHtml)
                          : (schema.descriptionPdfBlocks?.[e.id] ?? []);
                      if (blocks.length > 0)
                        return renderPdfBlocks(blocks, styles, e.descriptionHtml ?? undefined, {
                          indent: !!schema.style.indentDescription,
                        });
                      const segments =
                        (e.descriptionHtml != null && e.descriptionHtml !== '')
                          ? htmlToPdfSegments(e.descriptionHtml)
                          : (schema.descriptionPdfSegments?.[e.id] ?? []);
                      return renderPdfSegments(
                        segments,
                        styles,
                        'paragraph',
                        e.descriptionHtml ?? undefined
                      );
                    })()
                  ) : null}
                  {isSkill && e.skillLevel ? (
                    <Text style={styles.itemMeta}>
                      Level: {e.skillLevel}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        );
      }
      default:
        return null;
    }
  };

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {uniqueOrderedSections.map((section) => (
          <React.Fragment key={section.id}>
            {renderSectionContent(section)}
          </React.Fragment>
        ))}
      </Page>
    </Document>
  );
}

export function ResumePdfPreview({
  schema,
  document,
}: {
  schema: TemplateSchema;
  document: ResumeDocument;
}) {
  const styles = buildStyles(schema);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef(0);

  // PDFViewer caches its iframe document; remount when Design/contact settings
  // that affect header icons change so the preview actually updates.
  const pdfViewerKey = [
    schema.style.headerContactSeparator ?? 'bullet',
    schema.style.headerContactShowIcons === false ? '0' : '1',
    schema.style.headerContactIconStyle ?? 'outlined-circle',
    schema.style.headerContactIconSize ?? 'm',
    schema.style.headerContactLayout ?? 'single-line',
    schema.style.headerContactSeparatorChar ?? '',
    schema.style.sectionIconMode ?? 'outline',
    schema.style.primaryColor ?? '',
    schema.style.fontFamily ?? '',
    schema.style.fontFamilyHeader ?? '',
    schema.style.fontFamilyContent ?? '',
    schema.sections.map((s) => `${s.id}:${s.icon ?? ''}`).join(','),
    document.header.email ?? '',
    document.header.phone ?? '',
    document.header.location ?? '',
    (document.header.links ?? []).join('|'),
  ].join('::');

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = scrollRef.current;
  });

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: 700, overflowY: 'auto' }}
      onScroll={() => {
        const el = containerRef.current;
        if (!el) return;
        scrollRef.current = el.scrollTop;
      }}
    >
      <PDFViewer key={pdfViewerKey} style={styles.viewer}>
        <ResumePdfDocument schema={schema} document={document} />
      </PDFViewer>
    </div>
  );
}

