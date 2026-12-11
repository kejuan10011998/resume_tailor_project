import { TemplateSchema, ResumeDocument, LayoutConfig } from '@/components/editor/types';
import { layoutSections, LayoutResult, LayoutSectionInput } from 'layout';

function mergeLayoutConfig(partial?: Partial<LayoutConfig>): LayoutConfig {
  return {
    pageMargin: partial?.pageMargin ?? 32,
    columnGap: partial?.columnGap ?? 24,
    leftColumnWidthPct: partial?.leftColumnWidthPct ?? 62,
  };
}

function estimateSectionHeight(
  kind: string,
  doc: ResumeDocument
): number {
  switch (kind) {
    case 'header':
      return 180;
    case 'summary': {
      const base = 140;
      const extra = Math.min(260, (doc.summary?.length ?? 0) / 120 * 24);
      return base + extra;
    }
    case 'experience': {
      const base = 220;
      const perItem = 160;
      return base + doc.experience.length * perItem;
    }
    case 'education': {
      const base = 140;
      const perItem = 100;
      return base + doc.education.length * perItem;
    }
    case 'skills': {
      const base = 140;
      const perSkill = 20;
      const skillCount =
        (doc.skillEntries?.length ?? 0) +
        (doc.customSections?.filter((s) => s.kind === 'skill').length ?? 0);
      return base + Math.min(400, skillCount * perSkill);
    }
    default:
      return 80;
  }
}

export function computeSectionLayout(schema: TemplateSchema, document: ResumeDocument): {
  layout: LayoutResult;
  sectionPageIndex: Map<string, number>;
} {
  const orderedSections = [...schema.sections].sort((a, b) => a.order - b.order);
  const layoutConfig = mergeLayoutConfig(schema.layoutConfig);

  const inputs: LayoutSectionInput[] = [];
  for (const s of orderedSections) {
    if (!s.visible) continue;
    const kind = s.type;
    const estimatedHeight = estimateSectionHeight(kind, document);
    inputs.push({
      id: s.id,
      kind,
      estimatedHeight,
    });
  }

  const layout = layoutSections(inputs, {
    pageSize: 'A4',
    dpi: 96,
    marginTop: layoutConfig.pageMargin,
    marginBottom: layoutConfig.pageMargin,
  });

  const sectionPageIndex = new Map<string, number>();
  for (const page of layout.pages) {
    for (const section of page.sections) {
      sectionPageIndex.set(section.id, page.pageIndex);
    }
  }

  return { layout, sectionPageIndex };
}

