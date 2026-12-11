export type PageSize = 'A4';

export interface LayoutSectionInput {
  /** Stable section id from the template schema (e.g. 'header', 'summary', etc). */
  id: string;
  /** Arbitrary label/kind, useful for debugging and downstream renderers. */
  kind: string;
  /**
   * Estimated height of this section's content area in layout units (px @ dpi).
   * This is used only for pagination; renderers are free to lay out content
   * however they like within that vertical slice.
   */
  estimatedHeight: number;
}

export interface LayoutEngineOptions {
  pageSize?: PageSize;
  /** Layout DPI. We treat 96 as 1 CSS px == 1 layout unit. */
  dpi?: number;
  /** Top margin in layout units. */
  marginTop: number;
  /** Bottom margin in layout units. */
  marginBottom: number;
}

export interface LayoutSectionPlacement extends LayoutSectionInput {
  pageIndex: number;
  /** Top Y coordinate of the section content box on its page. */
  y: number;
}

export interface LayoutPage {
  pageIndex: number;
  width: number;
  height: number;
  sections: LayoutSectionPlacement[];
}

export interface LayoutResult {
  pages: LayoutPage[];
}

