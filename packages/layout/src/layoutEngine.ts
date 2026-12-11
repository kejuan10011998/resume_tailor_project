import {
  LayoutEngineOptions,
  LayoutResult,
  LayoutSectionInput,
  LayoutSectionPlacement,
  LayoutPage,
} from './types.js';

const MM_PER_INCH = 25.4;

function pageSizeToPixels(pageSize: 'A4', dpi: number): { width: number; height: number } {
  // A4: 210mm × 297mm
  const widthMm = 210;
  const heightMm = 297;
  const width = Math.round((widthMm / MM_PER_INCH) * dpi);
  const height = Math.round((heightMm / MM_PER_INCH) * dpi);
  return { width, height };
}

/**
 * Very small, section-level paginator.
 *
 * - Treats each logical section as a vertical block with a known approximate height.
 * - Stacks sections top-down, inserting page breaks when they no longer fit.
 * - Does NOT attempt line-level or column-level layout; renderers are free to
 *   decide how to arrange content inside each section's vertical slice.
 *
 * This keeps preview, PDF, and DOCX aligned at section boundaries while keeping
 * the implementation simple and fast.
 */
export function layoutSections(
  sections: LayoutSectionInput[],
  options: LayoutEngineOptions
): LayoutResult {
  const dpi = options.dpi ?? 96;
  const pageSize: 'A4' = options.pageSize ?? 'A4';
  const { width, height } = pageSizeToPixels(pageSize, dpi);

  const marginTop = options.marginTop;
  const marginBottom = options.marginBottom;

  const contentTop = marginTop;
  const contentBottom = height - marginBottom;

  const pages: LayoutPage[] = [];
  let currentPageIndex = 0;
  let currentY = contentTop;
  let currentSections: LayoutSectionPlacement[] = [];

  for (const section of sections) {
    const estimatedHeight = Math.max(0, section.estimatedHeight);
    const wouldOverflow = currentY + estimatedHeight > contentBottom;

    if (currentSections.length > 0 && wouldOverflow) {
      pages.push({
        pageIndex: currentPageIndex,
        width,
        height,
        sections: currentSections,
      });
      currentPageIndex += 1;
      currentY = contentTop;
      currentSections = [];
    }

    const placement: LayoutSectionPlacement = {
      ...section,
      pageIndex: currentPageIndex,
      y: currentY,
    };
    currentSections.push(placement);
    currentY += estimatedHeight;
  }

  if (currentSections.length > 0 || pages.length === 0) {
    pages.push({
      pageIndex: currentPageIndex,
      width,
      height,
      sections: currentSections,
    });
  }

  return { pages };
}

