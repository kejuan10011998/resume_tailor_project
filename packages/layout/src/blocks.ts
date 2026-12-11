export type BlockKind =
  | 'section-heading'
  | 'paragraph'
  | 'bullet-item'
  | 'spacer';

export interface BlockFlags {
  splittable: boolean;
  keepWithNext?: boolean;
}

export interface Block {
  id: string;
  kind: BlockKind;
  text: string;
  flags: BlockFlags;
}

export interface Line {
  text: string;
  width: number;
  height: number;
}

export interface MeasuredBlock {
  id: string;
  kind: BlockKind;
  flags: BlockFlags;
  lines: Line[];
  totalHeight: number;
}

