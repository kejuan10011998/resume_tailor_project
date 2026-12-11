import { Document, Packer, Paragraph, TextRun } from 'docx';

export async function generateCoverLetterDocx(text: string): Promise<Uint8Array> {
  const t = String(text ?? '').replace(/\r\n/g, '\n').trim();
  const parasRaw = t ? t.split(/\n{2,}/g) : [];
  const paragraphs: Paragraph[] = [];

  for (const para of parasRaw) {
    const lines = para.split('\n');
    const runs: TextRun[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) runs.push(new TextRun({ text: '\n' }));
      runs.push(new TextRun({ text: lines[i] ?? '' }));
    }
    paragraphs.push(new Paragraph({ children: runs }));
  }

  if (paragraphs.length === 0) {
    paragraphs.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: paragraphs,
      },
    ],
  });

  const buf = await Packer.toBuffer(doc);
  return new Uint8Array(buf);
}

