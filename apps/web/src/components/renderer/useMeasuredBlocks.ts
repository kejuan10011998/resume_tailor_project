'use client';

import { useEffect, useState } from 'react';
import type { ResumeDocument, TemplateSchema } from '@/components/editor/types';
import type { Block, MeasuredBlock, Line } from 'layout';

function buildBlocks(schema: TemplateSchema, doc: ResumeDocument): Block[] {
  const blocks: Block[] = [];

  blocks.push({
    id: 'header-name',
    kind: 'section-heading',
    text: doc.header.fullName || '',
    flags: { splittable: false, keepWithNext: true },
  });

  if (doc.summary) {
    blocks.push({
      id: 'summary-heading',
      kind: 'section-heading',
      text: 'Summary',
      flags: { splittable: false, keepWithNext: true },
    });
    blocks.push({
      id: 'summary',
      kind: 'paragraph',
      text: doc.summary,
      flags: { splittable: true },
    });
  }

  if (doc.experience.length) {
    blocks.push({
      id: 'experience-heading',
      kind: 'section-heading',
      text: 'Experience',
      flags: { splittable: false, keepWithNext: true },
    });
    for (const e of doc.experience) {
      const title = `${e.role} — ${e.company}`;
      blocks.push({
        id: `${e.id}-title`,
        kind: 'section-heading',
        text: title,
        flags: { splittable: false, keepWithNext: true },
      });
      const plain = e.descriptionHtml?.replace(/<[^>]+>/g, ' ') ?? '';
      if (plain.trim()) {
        blocks.push({
          id: `${e.id}-body`,
          kind: 'paragraph',
          text: plain,
          flags: { splittable: true },
        });
      }
    }
  }

  // Education
  if (doc.education.length) {
    blocks.push({
      id: 'education-heading',
      kind: 'section-heading',
      text: 'Education',
      flags: { splittable: false, keepWithNext: true },
    });
    for (const ed of doc.education) {
      const title = `${ed.school}${ed.degree ? ` — ${ed.degree}` : ''}`;
      blocks.push({
        id: `${ed.id}-edu`,
        kind: 'paragraph',
        text: title,
        flags: { splittable: false },
      });
    }
  }

  const skillsFromEntries = (doc.skillEntries ?? [])
    .map((s) => s.skill?.trim())
    .filter((s): s is string => Boolean(s));
  const skillsFromCustomSections = (doc.customSections ?? [])
    .filter((s) => s.kind === 'skill')
    .map((s) => s.title?.trim())
    .filter((s): s is string => Boolean(s));
  const skills = [...skillsFromEntries, ...skillsFromCustomSections];

  if (skills.length) {
    blocks.push({
      id: 'skills-heading',
      kind: 'section-heading',
      text: 'Skills',
      flags: { splittable: false, keepWithNext: true },
    });
    blocks.push({
      id: 'skills-body',
      kind: 'paragraph',
      text: skills.join(', '),
      flags: { splittable: true },
    });
  }

  return blocks;
}

function measureLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  lineHeight: number
): Line[] {
  const words = text.split(/\s+/);
  const lines: Line[] = [];
  let current = '';

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    const width = ctx.measureText(next).width;
    if (width <= maxWidth) {
      current = next;
    } else {
      if (current) {
        lines.push({
          text: current,
          width: ctx.measureText(current).width,
          height: lineHeight,
        });
      }
      current = word;
    }
  }

  if (current) {
    lines.push({
      text: current,
      width: ctx.measureText(current).width,
      height: lineHeight,
    });
  }

  if (lines.length === 0) {
    lines.push({ text: '', width: 0, height: lineHeight });
  }

  return lines;
}

export function useMeasuredBlocks(
  schema: TemplateSchema,
  document: ResumeDocument,
  contentWidth: number
): MeasuredBlock[] | null {
  const [measured, setMeasured] = useState<MeasuredBlock[] | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!contentWidth) return;
    const blocks = buildBlocks(schema, document);

    const canvas = window.document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontSize = schema.style.fontSize || 11;
    const contentFontId = schema.style.fontFamilyContent ?? schema.style.fontFamily ?? 'Helvetica';
    const fontFamily = (() => {
      if (contentFontId === 'Times-Roman') return "'Times New Roman', Times, serif";
      if (contentFontId === 'Courier') return "Courier, 'Courier New', monospace";
      return "Helvetica, Arial, sans-serif";
    })();
    const lineHeightFactor = 1.4;
    const lineHeight = fontSize * lineHeightFactor;

    ctx.font = `${fontSize}px ${fontFamily}`;

    const result: MeasuredBlock[] = blocks.map((b) => {
      const lines = measureLines(ctx, b.text, contentWidth, lineHeight);
      const totalHeight = lines.reduce((sum, l) => sum + l.height, 0);
      return { id: b.id, kind: b.kind, flags: b.flags, lines, totalHeight };
    });

    setMeasured(result);
  }, [schema, document, contentWidth]);

  return measured;
}

