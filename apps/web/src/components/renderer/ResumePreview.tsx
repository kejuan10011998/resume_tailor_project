'use client';

import { useEffect, useRef, useState } from 'react';
import {
  User,
  Briefcase,
  BookOpen,
  GraduationCap,
  Star,
  Code2,
  Wrench,
  Folder,
  Award,
  Mail,
  Phone,
  MapPin,
  Globe,
  FileText,
  Lightbulb,
  Building2,
  Languages,
  FlaskConical,
  Rocket,
  Link as LinkIcon,
} from 'lucide-react';
import type { SectionIconId } from '@/lib/sectionIcons';
import { LayoutConfig, ResumeDocument, SectionConfig, TemplateSchema } from '@/components/editor/types';
import { getPreviewFontsStylesheetUrl, getWebFontFamily } from '@/lib/pdfFonts';
import { normalizeDescriptionHtmlForStorage } from '@/lib/normalizeDescriptionHtml';
import { summaryToDisplayHtml } from '@/lib/summaryHtml';
import { skillDescriptionPlainText } from '@/lib/skillDescriptionPlain';
import { buildContactLineItems, type ContactIconKind } from '@/lib/contactIcons';
import { resolveSectionHeadingIcon } from '@/lib/sectionIcons';

function ContactHtmlIcon({ kind, className }: { kind: ContactIconKind; className?: string }) {
  if (kind === 'email') return <Mail className={className} />;
  if (kind === 'phone') return <Phone className={className} />;
  if (kind === 'location') return <MapPin className={className} />;
  if (kind === 'website') return <Globe className={className} />;
  if (kind === 'github') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
        <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.71.5.1.68-.22.68-.49 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0112 6.84c.85 0 1.7.12 2.5.34 1.9-1.32 2.74-1.05 2.74-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.81 0 .27.18.59.69.49A10.03 10.03 0 0022 12.26C22 6.58 17.52 2 12 2z" />
      </svg>
    );
  }
  if (kind === 'linkedin') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
        <path d="M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-4 0v7h-4v-7a6 6 0 016-6zM2 9h4v12H2z" />
        <circle cx="4" cy="4" r="2" />
      </svg>
    );
  }
  if (kind === 'orcid') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="12" cy="12" r="10" />
        <path d="M8 16V8M8 12h4.5a2.5 2.5 0 010 5H8" />
      </svg>
    );
  }
  return <LinkIcon className={className} />;
}

const A4_WIDTH_PX = 794; // approx A4 at 96dpi, height is flexible

let previewFontsLinked = false;
function ensurePreviewFontsStylesheet() {
  if (typeof document === 'undefined' || previewFontsLinked) return;
  const href = getPreviewFontsStylesheetUrl();
  if (document.querySelector(`link[data-resume-fonts="1"]`)) {
    previewFontsLinked = true;
    return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-resume-fonts', '1');
  document.head.appendChild(link);
  previewFontsLinked = true;
}

function mergeLayoutConfig(partial?: Partial<LayoutConfig>): LayoutConfig {
  return {
    pageMargin: partial?.pageMargin ?? 32,
    columnGap: partial?.columnGap ?? 24,
    leftColumnWidthPct: partial?.leftColumnWidthPct ?? 62,
  };
}

const THUMBNAIL_SCALE = 0.32;
const THUMBNAIL_VIEW_WIDTH = Math.round(A4_WIDTH_PX * THUMBNAIL_SCALE);
const THUMBNAIL_VIEW_HEIGHT = 380;

export function ResumePreview({
  schema,
  document,
  thumbnail = false,
}: {
  schema: TemplateSchema;
  document: ResumeDocument;
  thumbnail?: boolean;
}) {
  const layoutConfig = mergeLayoutConfig(schema.layoutConfig);
  const style = schema.style;

  const fontHeader = getWebFontFamily(style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica');
  const fontContent = getWebFontFamily(style.fontFamilyContent ?? style.fontFamily ?? 'Helvetica');

  const visible = (type: SectionConfig['type']) =>
    schema.sections.some((s) => s.type === type && s.visible);

  const twoCol = style.layout === 'two-column';
  const leftColPct = Math.min(80, Math.max(45, layoutConfig.leftColumnWidthPct));
  const rightColPct = 100 - leftColPct;
  const customSections = schema.sections.filter((s) => s.type === 'custom' && s.visible);
  const iconForType = (type: SectionConfig['type']) =>
    resolveSectionHeadingIcon(
      schema.sections.find((s) => s.type === type),
      style.sectionIconMode,
      type,
    );
  const iconForSection = (section: SectionConfig) =>
    resolveSectionHeadingIcon(section, style.sectionIconMode, section.type);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    ensurePreviewFontsStylesheet();
  }, []);

  useEffect(() => {
    if (thumbnail) return;
    const panel = panelRef.current;
    if (!panel) return;

    const recompute = () => {
      const rect = panel.getBoundingClientRect();
      const usableWidth = Math.max(0, rect.width - 32);
      if (!usableWidth || !A4_WIDTH_PX) return;
      const nextScale = Math.min(usableWidth / A4_WIDTH_PX, 1);
      setScale(nextScale);
    };

    recompute();

    const handle = () => recompute();
    window.addEventListener('resize', handle);
    return () => {
      window.removeEventListener('resize', handle);
    };
  }, [thumbnail]);

  const effectiveScale = thumbnail ? THUMBNAIL_SCALE : scale;

  const paper = (
    <div
      className={thumbnail ? '' : 'rounded-xl shadow-[0_20px_60px_rgba(2,6,23,0.12)]'}
      style={{
        fontFamily: fontContent,
        fontSize: `${style.fontSize}px`,
        color: style.secondaryColor,
        backgroundColor: style.backgroundColor ?? '#ffffff',
        width: `${A4_WIDTH_PX}px`,
        minHeight: 'auto',
        ...(thumbnail ? { boxShadow: '0 4px 12px rgba(0,0,0,0.08)', borderRadius: 8 } : {}),
      }}
    >
              <div style={{ padding: `${layoutConfig.pageMargin}px` }}>
                {visible('header') && (() => {
                  const basePx = style.fontSize ?? 11;
                  const sh = style.sectionHeadingSize ?? 'm';
                  const sectionHeadingPx =
                    sh === 's' ? basePx + 3 : sh === 'l' ? basePx + 5 : sh === 'xl' ? basePx + 6 : basePx + 4;
                  const headlinePx = sectionHeadingPx + 1;
                  const namePx = headlinePx + 2;
                  const nameCase = style.headerNameCase ?? 'sentence';
                  const nameTransform = nameCase === 'uppercase' ? 'uppercase' : nameCase === 'lowercase' ? 'lowercase' : 'none';
                  const titleCase = style.headerTitleCase ?? 'sentence';
                  const titleTransform = titleCase === 'uppercase' ? 'uppercase' : titleCase === 'lowercase' ? 'lowercase' : 'none';
                  const titlePosition = style.headerTitlePosition ?? 'below';
                  const titleStyle = style.headerTitleStyle ?? 'normal';
                  const contactSep = style.headerContactSeparator ?? 'bullet';
                  const contactLayout = style.headerContactLayout ?? 'single-line';
                  const iconStyle = style.headerContactIconStyle ?? 'outlined-circle';
                  const headerSectionIcon = schema.sections.find(
                    (s) => s.type === 'header' || s.id === 'header',
                  )?.icon;
                  // Show contact icons when Design separator is "icon", or when Personal Details has a section icon.
                  const useContactIcons =
                    contactSep === 'icon' || Boolean(headerSectionIcon);
                  const showIcons =
                    useContactIcons && style.headerContactShowIcons !== false;
                  const iconSize = style.headerContactIconSize ?? 'm';
                  const iconSizeClass = iconSize === 'xs' ? 'h-3 w-3' : iconSize === 's' ? 'h-3.5 w-3.5' : iconSize === 'm' ? 'h-4 w-4' : iconSize === 'l' ? 'h-5 w-5' : 'h-6 w-6';
                  const iconBoxSize = iconSize === 'xs' ? 'h-5 w-5' : iconSize === 's' ? 'h-6 w-6' : iconSize === 'm' ? 'h-7 w-7' : iconSize === 'l' ? 'h-8 w-8' : 'h-9 w-9';
                  const contactItems = buildContactLineItems(document.header);
                  const sepChar = style.headerContactSeparatorChar ?? (contactSep === 'bar' ? ' | ' : ' • ');
                  const iconWrapperClass =
                    iconStyle === 'plain'
                      ? `inline-flex items-center justify-center ${iconBoxSize}`
                      : iconStyle === 'solid-circle'
                        ? `inline-flex ${iconBoxSize} items-center justify-center rounded-full bg-slate-300 text-slate-700`
                        : iconStyle === 'solid-rounded-square'
                          ? `inline-flex ${iconBoxSize} items-center justify-center rounded-md bg-slate-300 text-slate-700`
                          : iconStyle === 'solid-square'
                            ? `inline-flex ${iconBoxSize} items-center justify-center bg-slate-300 text-slate-700`
                            : iconStyle === 'outlined-circle'
                              ? `inline-flex ${iconBoxSize} items-center justify-center rounded-full border border-slate-400 text-slate-600`
                              : iconStyle === 'outlined-rounded-square'
                                ? `inline-flex ${iconBoxSize} items-center justify-center rounded-md border border-slate-400 text-slate-600`
                                : `inline-flex ${iconBoxSize} items-center justify-center border border-slate-400 text-slate-600`;
                  const formatName = (s: string) => (nameCase === 'sentence' ? s : nameCase === 'uppercase' ? s.toUpperCase() : s.toLowerCase());
                  const formatTitle = (s: string) => (titleCase === 'sentence' ? s : titleCase === 'uppercase' ? s.toUpperCase() : s.toLowerCase());
                  const isLinkKind = (kind: ContactIconKind) =>
                    kind === 'github' ||
                    kind === 'linkedin' ||
                    kind === 'orcid' ||
                    kind === 'website' ||
                    kind === 'link';
                  return (
                    <div
                      style={{
                        marginBottom: style.spacing * 2,
                        textAlign: style.headerAlign ?? 'left',
                        fontFamily: fontHeader,
                      }}
                    >
                      <div className={titlePosition === 'same-line' ? 'flex flex-wrap items-baseline gap-2' : ''}>
                        <div
                          className={style.headerNameBold !== false ? 'font-semibold' : 'font-normal'}
                          style={{
                            fontFamily: fontHeader,
                            fontSize: `${namePx}px`,
                            color: style.headerNameColor ?? '#111827',
                            textTransform: nameTransform,
                          }}
                        >
                          {formatName(document.header.fullName)}
                        </div>
                        {document.header.headline && (
                          <div
                            className={`${titleStyle === 'italic' ? 'italic' : ''} ${titlePosition === 'same-line' ? '' : 'mt-1'}`}
                            style={{
                              fontSize: `${headlinePx}px`,
                              color: style.headerTitleColor ?? style.primaryColor,
                              fontFamily: fontHeader,
                              textTransform: titleTransform,
                            }}
                          >
                            {formatTitle(document.header.headline)}
                          </div>
                        )}
                      </div>
                      {contactItems.length > 0 && (
                        <div
                          className={`mt-2 text-xs text-slate-500 ${
                            contactLayout === 'two-column'
                              ? 'grid grid-cols-2 gap-x-4 gap-y-1'
                              : showIcons
                                ? 'flex flex-nowrap items-center gap-x-2 overflow-hidden'
                                : 'flex flex-wrap items-center gap-x-2 gap-y-1'
                          }`}
                          style={{ fontFamily: fontContent }}
                        >
                          {contactItems.map((item, i) => (
                            <span
                              key={i}
                              className={`inline-flex items-center gap-1.5 ${
                                contactLayout === 'single-line' && showIcons ? 'min-w-0 shrink' : ''
                              }`}
                            >
                              {showIcons ? (
                                <span className={`${iconWrapperClass} shrink-0`}>
                                  <ContactHtmlIcon kind={item.kind} className={iconSizeClass} />
                                </span>
                              ) : null}
                              {isLinkKind(item.kind) ? (
                                <a
                                  href={item.value}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`text-slate-600 hover:underline ${
                                    contactLayout === 'single-line' && showIcons
                                      ? 'truncate'
                                      : 'truncate max-w-[200px]'
                                  }`}
                                  title={item.value}
                                >
                                  {item.value.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                                </a>
                              ) : (
                                item.value
                              )}
                              {contactLayout === 'single-line' && !showIcons && i < contactItems.length - 1 ? sepChar : null}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div
                  className={twoCol ? 'grid grid-cols-12' : 'space-y-6'}
                  style={twoCol ? { columnGap: `${layoutConfig.columnGap}px` } : undefined}
                >
                  <div
                    className={twoCol ? 'col-span-12' : ''}
                    style={
                      twoCol
                        ? { gridColumn: `span 12 / span 12` }
                        : undefined
                    }
                  />

                  {twoCol ? (
                    <>
                      <div
                        className="space-y-6"
                        style={{ width: `${leftColPct}%` }}
                      >
                        {visible('summary') && document.summary && (
                          <SectionHeading
                            label="Profile"
                            color={style.primaryColor}
                            style={style}
                            icon={iconForType('summary')}
                          >
                            <div
                              className="resume-preview-html prose prose-sm mt-2 max-w-none text-slate-700"
                              dangerouslySetInnerHTML={{
                                __html: summaryToDisplayHtml(document.summary),
                              }}
                            />
                          </SectionHeading>
                        )}

                        {visible('experience') && (
                          <SectionHeading
                            label="Professional Experience"
                            color={style.primaryColor}
                            style={style}
                            icon={iconForType('experience')}
                          >
                            <ExperienceList document={document} style={style} />
                          </SectionHeading>
                        )}
                      </div>

                      <div className="space-y-6" style={{ width: `${rightColPct}%` }}>
                        {visible('skills') && (
                          <SectionHeading
                            label="Skills"
                            color={style.primaryColor}
                            style={style}
                            icon={iconForType('skills')}
                          >
                            <SkillsList document={document} style={style} />
                          </SectionHeading>
                        )}

                        {visible('education') && (
                          <SectionHeading
                            label="Education"
                            color={style.primaryColor}
                            style={style}
                            icon={iconForType('education')}
                          >
                            <EducationList document={document} style={style} />
                          </SectionHeading>
                        )}

                        {customSections.map((section) => (
                          <SectionHeading
                            key={section.id}
                            label={section.label}
                            color={style.primaryColor}
                            style={style}
                            icon={iconForSection(section)}
                          >
                            <CustomSectionList
                              section={section}
                              document={document}
                              style={style}
                            />
                          </SectionHeading>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="space-y-6">
                      {visible('summary') && document.summary && (
                        <SectionHeading
                          label="Profile"
                          color={style.primaryColor}
                          style={style}
                          icon={iconForType('summary')}
                        >
                          <div
                            className="resume-preview-html prose prose-sm mt-2 max-w-none text-slate-700"
                            dangerouslySetInnerHTML={{
                              __html: summaryToDisplayHtml(document.summary),
                            }}
                          />
                        </SectionHeading>
                      )}

                      {visible('experience') && (
                        <SectionHeading
                          label="Professional Experience"
                          color={style.primaryColor}
                          style={style}
                          icon={iconForType('experience')}
                        >
                          <ExperienceList document={document} style={style} />
                        </SectionHeading>
                      )}

                      {visible('skills') && (
                        <SectionHeading
                          label="Skills"
                          color={style.primaryColor}
                          style={style}
                          icon={iconForType('skills')}
                        >
                          <SkillsList document={document} style={style} />
                        </SectionHeading>
                      )}

                      {visible('education') && (
                        <SectionHeading
                          label="Education"
                          color={style.primaryColor}
                          style={style}
                          icon={iconForType('education')}
                        >
                          <EducationList document={document} style={style} />
                        </SectionHeading>
                      )}

                      {customSections.map((section) => (
                        <SectionHeading
                          key={section.id}
                          label={section.label}
                          color={style.primaryColor}
                          style={style}
                          icon={iconForSection(section)}
                        >
                          <CustomSectionList
                            section={section}
                            document={document}
                            style={style}
                          />
                        </SectionHeading>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
  );

  if (thumbnail) {
    return (
      <div
        className="overflow-hidden rounded-lg bg-slate-100"
        style={{ width: THUMBNAIL_VIEW_WIDTH, height: THUMBNAIL_VIEW_HEIGHT }}
      >
        <div style={{ transform: `scale(${THUMBNAIL_SCALE})`, transformOrigin: 'top left' }}>
          {paper}
        </div>
      </div>
    );
  }

  return (
    <div ref={panelRef} className="rounded-2xl bg-slate-50 p-4">
      <div className="mx-auto flex w-full max-w-full flex-col items-center">
        <div className="my-4 flex justify-center">
          <div
            style={{
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'top center',
            }}
          >
            {paper}
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionHeading({
  label,
  color,
  children,
  style,
  icon,
}: {
  label: string;
  color: string;
  children: React.ReactNode;
  style: TemplateSchema['style'];
  icon?: string;
}) {
  const size = style.sectionHeadingSize ?? 'm';
  const fontSize =
    size === 's' ? 10 : size === 'm' ? 11 : size === 'l' ? 12 : 13;
  const textTransform = style.sectionHeadingCase === 'capitalize' ? 'capitalize' : 'uppercase';
  const iconMode = style.sectionIconMode ?? 'outline';
  const align = style.sectionHeadingAlign ?? 'left';
  const textColor = style.sectionHeadingStyle === 'fill' ? '#fff' : color;
  const headerFont = getWebFontFamily(style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica');
  const iconPx = Math.round(fontSize);
  const iconCls = 'shrink-0';
  const SectionLucide = ({ id }: { id: string }) => {
    const props = { className: iconCls, size: iconPx, strokeWidth: 2 };
    switch (id as SectionIconId) {
      case 'user':
        return <User {...props} />;
      case 'briefcase':
        return <Briefcase {...props} />;
      case 'book':
        return <BookOpen {...props} />;
      case 'graduation':
        return <GraduationCap {...props} />;
      case 'star':
        return <Star {...props} />;
      case 'code':
        return <Code2 {...props} />;
      case 'wrench':
        return <Wrench {...props} />;
      case 'folder':
        return <Folder {...props} />;
      case 'award':
        return <Award {...props} />;
      case 'mail':
        return <Mail {...props} />;
      case 'phone':
        return <Phone {...props} />;
      case 'globe':
        return <Globe {...props} />;
      case 'file-text':
        return <FileText {...props} />;
      case 'lightbulb':
        return <Lightbulb {...props} />;
      case 'building':
        return <Building2 {...props} />;
      case 'languages':
        return <Languages {...props} />;
      case 'flask':
        return <FlaskConical {...props} />;
      case 'rocket':
        return <Rocket {...props} />;
      default:
        return <Star {...props} />;
    }
  };
  const headingContent = (
    <div
      className="flex items-center gap-1.5 font-semibold uppercase tracking-wide leading-none"
      style={{
        fontFamily: headerFont,
        color: textColor,
        fontSize,
        textTransform,
        justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
        lineHeight: 1.15,
        minHeight: Math.round(fontSize * 1.15),
      }}
    >
      {icon && iconMode !== 'none' && (
        <span
          className={
            iconMode === 'filled'
              ? 'inline-flex shrink-0 items-center justify-center rounded-full bg-slate-900 text-white'
              : 'inline-flex shrink-0 items-center justify-center'
          }
          style={{
            width: Math.round(fontSize * 1.15),
            height: Math.round(fontSize * 1.15),
          }}
        >
          <SectionLucide id={icon} />
        </span>
      )}
      <span className="leading-none" style={{ lineHeight: 1.15 }}>
        {label}
      </span>
    </div>
  );

  const borderColor = color; 
  const boxWidth = style.sectionHeadingBoxWidth ?? 'wrap';
  const wrapperClass = align === 'center' ? 'flex justify-center' : align === 'right' ? 'flex justify-end' : 'flex justify-start';
  return (
    <section>
      {style.sectionHeadingStyle === 'rule' ? (
        <div className="space-y-1">
          {headingContent}
          <div className="h-px w-full bg-slate-300" />
        </div>
      ) : style.sectionHeadingStyle === 'underline' ? (
        <div className="inline-block">
          <div className="border-b-2 pb-0.5" style={{ borderColor }}>
            {headingContent}
          </div>
        </div>
      ) : style.sectionHeadingStyle === 'outlined' ? (
        <div className={boxWidth === 'wrap' ? wrapperClass : 'w-full'}>
          <div
            className={`border px-2 py-1 mb-1 ${boxWidth === 'full' ? 'w-full' : 'inline-block'}`}
            style={{ borderColor }}
          >
            {headingContent}
          </div>
        </div>
      ) : style.sectionHeadingStyle === 'fill' ? (
        <div className={boxWidth === 'wrap' ? wrapperClass : 'w-full'}>
          <div
            className={`px-2 py-1 mb-1 ${boxWidth === 'full' ? 'w-full' : 'inline-block'}`}
            style={{ backgroundColor: borderColor }}
          >
            {headingContent}
          </div>
        </div>
      ) : style.sectionHeadingStyle === 'topBottomLine' ? (
        <div className="mb-1 flex flex-col content-center">
          <div className="h-px w-full shrink-0" style={{ backgroundColor: borderColor }} />
          <div
            className={`flex w-full shrink-0 items-center py-2 ${
              align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start'
            }`}
          >
            {headingContent}
          </div>
          <div className="h-px w-full shrink-0" style={{ backgroundColor: borderColor }} />
        </div>
      ) : (
        headingContent
      )}
      {children}
    </section>
  );
}

function ExperienceList({ document, style }: { document: ResumeDocument; style?: TemplateSchema['style'] }) {
  const headerFont = style ? getWebFontFamily(style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica') : undefined;
  const metaColor = style?.entryMetaColor ?? style?.secondaryColor ?? '#64748b';
  return (
    <div className="mt-2 space-y-3">
      {document.experience.map((e) => (
        <div key={e.id}>
          <div className="flex items-baseline justify-between gap-3">
            <div className="font-semibold text-slate-900" style={headerFont ? { fontFamily: headerFont } : undefined}>
              {e.role} •{' '}
              <span className="font-medium text-slate-700">{e.company}</span>
            </div>
            <div className="text-xs" style={{ color: metaColor }}>
              {[e.start, e.end].filter(Boolean).join(' — ')}
            </div>
          </div>
          {e.location && (
            <div className="text-xs" style={{ color: metaColor }}>{e.location}</div>
          )}
          {e.descriptionHtml ? (
            <div
              className="resume-preview-html mt-2 text-sm text-slate-700 whitespace-pre-wrap"
              style={{ tabSize: 4 }}
              dangerouslySetInnerHTML={{
                __html: normalizeDescriptionHtmlForStorage(e.descriptionHtml),
              }}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SkillsList({ document, style }: { document: ResumeDocument; style?: TemplateSchema['style'] }) {
  const headerFont = style ? getWebFontFamily(style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica') : undefined;
  const contentFont = style ? getWebFontFamily(style.fontFamilyContent ?? style.fontFamily ?? 'Helvetica') : undefined;
  const metaColor = style?.entryMetaColor ?? style?.secondaryColor ?? '#64748b';
  const skillLayout = style?.skillLayout ?? 'normal';
  const entries = document.skillEntries;
  if (entries && entries.length) {
    if (skillLayout === 'table') {
      return (
        <table
          className="mt-2 w-full border-collapse border border-black text-sm text-slate-900"
          style={contentFont ? { fontFamily: contentFont } : undefined}
        >
          <thead>
            <tr>
              <th
                className="w-[28%] border border-black px-2 py-2 text-left align-top font-bold"
                style={headerFont ? { fontFamily: headerFont } : undefined}
              >
                Category
              </th>
              <th
                className="border border-black px-2 py-2 text-left align-top font-bold"
                style={headerFont ? { fontFamily: headerFont } : undefined}
              >
                Technologies and Tools
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td
                  className="border border-black px-2 py-2 align-top font-bold"
                  style={headerFont ? { fontFamily: headerFont } : undefined}
                >
                  {e.skill}
                </td>
                <td className="border border-black px-2 py-2 align-top font-normal">
                  {[
                    skillDescriptionPlainText(e.descriptionHtml),
                    e.level ? `(Level: ${e.level})` : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    return (
      <div className="mt-1.5 space-y-1 text-sm leading-snug text-slate-700">
        {entries.map((e) => (
          <div key={e.id}>
            <div
              className="font-semibold leading-snug text-slate-900"
              style={headerFont ? { fontFamily: headerFont } : undefined}
            >
              {e.skill}
            </div>
            {e.descriptionHtml ? (
              <div
                className="resume-preview-html mt-0.5 whitespace-pre-wrap text-sm leading-snug text-slate-700"
                dangerouslySetInnerHTML={{
                  __html: normalizeDescriptionHtmlForStorage(e.descriptionHtml),
                }}
              />
            ) : null}
            {e.level && (
              <div className="mt-0.5 text-xs leading-snug" style={{ color: metaColor }}>
                Level: {e.level}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {(document.skillEntries ?? []).map((e) => (
        <span
          key={e.id}
          className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700"
        >
          {e.skill}
        </span>
      ))}
    </div>
  );
}

function CustomSectionList({
  section,
  document,
  style,
}: {
  section: SectionConfig;
  document: ResumeDocument;
  style?: TemplateSchema['style'];
}) {
  const entries = (document.customSections ?? []).filter(
    (e) => e.sectionId === section.id
  );
  if (!entries.length) return null;

  const headerFont = style ? getWebFontFamily(style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica') : undefined;
  const metaColor = style?.entryMetaColor ?? style?.secondaryColor ?? '#64748b';
  const isSkill = section.fieldKey === 'skill';

  if (isSkill) {
    return (
      <div className="mt-2 space-y-2 text-sm text-slate-700">
        {entries.map((e) => (
          <div key={e.id}>
            <div className="font-semibold text-slate-900" style={headerFont ? { fontFamily: headerFont } : undefined}>{e.title}</div>
            {e.descriptionHtml ? (
              <div
                className="resume-preview-html mt-1 whitespace-pre-wrap text-sm text-slate-700"
                dangerouslySetInnerHTML={{
                  __html: normalizeDescriptionHtmlForStorage(e.descriptionHtml),
                }}
              />
            ) : null}
            {e.skillLevel && (
              <div className="mt-0.5 text-xs" style={{ color: metaColor }}>
                Level: {e.skillLevel}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2 text-sm text-slate-700">
      {entries.map((e) => (
        <div key={e.id}>
          <div className="font-semibold text-slate-900" style={headerFont ? { fontFamily: headerFont } : undefined}>{e.title}</div>
          {e.subtitle && <div className="text-slate-700">{e.subtitle}</div>}
          {(e.start || e.end || e.location) && (
            <div className="text-xs" style={{ color: metaColor }}>
              {[e.start, e.end, e.location].filter(Boolean).join(' — ')}
            </div>
          )}
          {e.descriptionHtml ? (
            <div
              className="resume-preview-html mt-1 whitespace-pre-wrap text-sm text-slate-700"
              dangerouslySetInnerHTML={{
                __html: normalizeDescriptionHtmlForStorage(e.descriptionHtml),
              }}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function EducationList({
  document,
  style,
}: {
  document: ResumeDocument;
  style: TemplateSchema['style'];
}) {
  const order: 'degree-school' | 'school-degree' = style.educationTitleOrder ?? 'degree-school';
  const headerFont = getWebFontFamily(style.fontFamilyHeader ?? style.fontFamily ?? 'Helvetica');
  const metaColor = style.entryMetaColor ?? style.secondaryColor ?? '#64748b';
  return (
    <div className="mt-2 space-y-2 text-sm text-slate-700">
      {document.education.map((ed) => (
        <div key={ed.id}>
          {order === 'degree-school' ? (
            <>
              {ed.degree && <div className="font-semibold text-slate-900" style={{ fontFamily: headerFont }}>{ed.degree}</div>}
              <div className="text-slate-700">{ed.school}</div>
            </>
          ) : (
            <>
              <div className="font-semibold text-slate-900" style={{ fontFamily: headerFont }}>{ed.school}</div>
              {ed.degree && <div className="text-slate-700">{ed.degree}</div>}
            </>
          )}
          <div className="text-xs" style={{ color: metaColor }}>
            {[ed.start, ed.end, ed.location].filter(Boolean).join(' — ')}
          </div>
        </div>
      ))}
    </div>
  );
}

