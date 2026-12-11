import type { MeasuredBlock } from './blocks.js';

export interface BlockPageSize {
  width: number;
  height: number;
  marginTop: number;
  marginBottom: number;
}

export interface PlacedLine {
  blockId: string;
  lineIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageLayout {
  pageIndex: number;
  lines: PlacedLine[];
}

export interface PaginateOptions {
  widowLines?: number;
  orphanLines?: number;
}

export interface PaginateResult {
  pages: PageLayout[];
}

export function paginateBlocks(
  blocks: MeasuredBlock[],
  pageSize: BlockPageSize,
  opts: PaginateOptions = {}
): PaginateResult {
  const widow = opts.widowLines ?? 2;
  const orphan = opts.orphanLines ?? 2;

  const pages: PageLayout[] = [];
  let pageIndex = 0;
  let y = pageSize.marginTop;
  const maxY = pageSize.height - pageSize.marginBottom;
  let current: PageLayout = { pageIndex, lines: [] };

  const pushPage = () => {
    pages.push(current);
    pageIndex += 1;
    y = pageSize.marginTop;
    current = { pageIndex, lines: [] };
  };

  const placeLine = (block: MeasuredBlock, li: number) => {
    const line = block.lines[li];
    current.lines.push({
      blockId: block.id,
      lineIndex: li,
      x: 0,
      y,
      width: line.width,
      height: line.height,
    });
    y += line.height;
  };

  for (const block of blocks) {
    const remainingHeight = maxY - y;

    if (!block.flags.splittable) {
      if (block.totalHeight <= remainingHeight || current.lines.length === 0) {
        for (let li = 0; li < block.lines.length; li++) {
          placeLine(block, li);
        }
      } else {
        pushPage();
        for (let li = 0; li < block.lines.length; li++) {
          placeLine(block, li);
        }
      }
      continue;
    }

    let start = 0;
    while (start < block.lines.length) {
      let h = 0;
      const linesToFit: number[] = [];
      for (let li = start; li < block.lines.length; li++) {
        const line = block.lines[li];
        if (h + line.height > maxY - y) break;
        h += line.height;
        linesToFit.push(li);
      }

      if (linesToFit.length === 0) {
        if (current.lines.length > 0) {
          pushPage();
          continue;
        }
        placeLine(block, start);
        start += 1;
        continue;
      }

      const remainingLines = block.lines.length - (start + linesToFit.length);

      if (
        linesToFit.length < orphan &&
        remainingLines > 0 &&
        current.lines.length > 0
      ) {
        pushPage();
        continue;
      }

      if (remainingLines > 0 && remainingLines < widow) {
        const canPull = widow - remainingLines;
        if (linesToFit.length - canPull >= orphan) {
          linesToFit.splice(linesToFit.length - canPull, canPull);
        }
      }

      for (const li of linesToFit) {
        placeLine(block, li);
      }
      start += linesToFit.length;

      if (start < block.lines.length) {
        pushPage();
      }
    }
  }

  pages.push(current);
  return { pages };
}

