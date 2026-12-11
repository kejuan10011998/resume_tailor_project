# Resume style sync – Editor, Preview, PDF, DOCX

This doc is the **single reference** for which styles exist and where they are implemented. When you add or change a style, implement it in all listed places and update this table.

---

## Inline styles (description / rich text from editor)

These come from `descriptionHtml` (TipTap/RichTextEditor). Parsing is shared; rendering must exist in all three outputs.

| Style | Editor (HTML) | Parser (segments/blocks) | Preview (react-pdf) | PDF export | DOCX export |
|-------|----------------|---------------------------|----------------------|------------|--------------|
| **Bold** | `<strong>`, `<b>` | `PdfSegment.type: 'bold'` | `ResumePdfPreview` styles.bold (Helvetica-Bold) | `exportPdf.ts` fontBold, drawStyledBlocks | `blocksToParagraphs` TextRun `bold: true` |
| **Italic** | `<em>`, `<i>` | `PdfSegment.type: 'italic'` | styles.italic (Helvetica-Oblique) | fontItalic in drawStyledBlocks | TextRun `italics: true` |
| **Bold+Italic** | nested tags | `type: 'boldItalic'` | styles.boldItalic | fontBoldItalic | bold + italics |
| **Underline** | `<u>` (TipTap) | Not yet in parser | Not yet | Not yet | TextRun `underline` (if supported) |
| **Paragraph align** | `<p style="text-align: center">` etc. | `PdfBlock.align` | renderPdfBlocks block.align → textAlign | drawStyledBlocks startX by align | blocksToParagraphs alignment |
| **Line break** | `<br>` | Blocks: split line by `<br>` | One Text per line in block | Same block/line structure | One Paragraph per line |

**Parser locations (keep in sync):**

- Web: `apps/web/src/lib/pdfSegments.ts` — `htmlToPdfSegments`, `htmlToPdfBlocks`
- API: `apps/api/src/lib/descriptionHtml.ts` — same functions, same segment/block types

**When adding a new inline style (e.g. underline):**

1. Add segment type in `PdfSegment` (web: `apps/web/src/components/editor/types.ts`, API: `descriptionHtml.ts`).
2. Parse the tag in `htmlToPdfSegments` and, if needed, in `htmlToPdfBlocks` (web + API).
3. **Preview**: In `ResumePdfPreview.tsx`, add a style (e.g. `underline`) and use it in `renderPdfSegments` / `renderPdfBlocks`.
4. **PDF**: In `exportPdf.ts`, add font or decoration for that style and use it in `drawStyledBlocks` (and in `fonts` map if it’s a segment type).
5. **DOCX**: In `exportDocx.ts`, in `blocksToParagraphs`, set the corresponding TextRun option (e.g. `underline: true`).

---

## Template / section-level styles (from schema / templateSnapshot)

These come from the template schema (saved in `resume.templateSnapshot`). Preview reads schema from props; PDF/DOCX read it from `resume.templateSnapshot`.

| Style | Schema path | Preview | PDF export | DOCX export |
|-------|-------------|---------|------------|-------------|
| **Page margin** | `layoutConfig.pageMargin` | buildStyles in ResumePdfPreview | margin in exportPdf | (N/A) |
| **Font size** | `style.fontSize` | buildStyles | fontSize variable | size in TextRun |
| **Line height** | `style.lineHeight` | buildStyles | lineHeight | (N/A) |
| **Primary color** | `style.primaryColor` | sectionTitle, headline, etc. | primaryColor, section titles, headline, meta | (optional: run color) |
| **Secondary color** | `style.secondaryColor` | header meta, itemSubtitle, company | subtitle lines, header contact | secondary on subtitles |
| **Entry meta color** | `style.entryMetaColor` (fallback: secondaryColor) | itemMeta, HTML preview meta lines | dates, location, education dates, level | dates, location, level |
| **Section heading align** | `style.sectionHeadingAlign` | sectionTitle textAlign | drawSectionTitle startX | sectionAlignment |
| **Section heading size** | `style.sectionHeadingSize` | sectionTitle fontSize | sectionTitleSize | (size 24 for headings) |
| **Section heading style** | `style.sectionHeadingStyle` (plain/underline/rule) | renderHeading in ResumePdfPreview | (optional: underline/rule in PDF) | (optional) |
| **Spacing** | `style.spacing` | section marginBottom | sectionSpacing | (paragraph spacing) |
| **Name (header)** | — | `sectionHeadingFontSize + 3` (pt) | `sectionTitleSize + 3` | derived from section title half-points |
| **Headline** | — | `sectionHeadingFontSize + 1` (pt) | `sectionTitleSize + 1` | `sectionTitleSize + 2` half-points |
| **Meta (contact)** | — | secondaryColor | secondaryColor | size 18 |
| **Section titles** | — | bold, primaryColor, align | fontBold, primaryColor, drawSectionTitle | bold, sectionAlignment |
| **Item titles** (role, company, school, skill) | — | itemTitle (bold) | fontBold, bodyColor | bold, size 22 |
| **Dates / location / level** | — | itemMeta (`entryMetaColor` ?? secondary) | `entryMetaColor` ?? secondaryColor | `entryMetaColor` ?? secondaryColor |
| **Skill layout** | `style.skillLayout` (`normal` \| `table`) | SkillsList / skills case in ResumePdfPreview | Skills section in exportPdf | Skills section in exportDocx (Table vs paragraphs) |

**File list for template/section styles:**

- Preview: `apps/web/src/components/renderer/ResumePdfPreview.tsx` (buildStyles, renderHeading, etc.), `ResumePreview.tsx` for HTML preview.
- PDF: `apps/api/src/services/exportPdf.ts` (schema read at top, drawSectionTitle, drawLine/drawWrapped colors and fonts).
- DOCX: `apps/api/src/services/exportDocx.ts` (schema, sectionAlignment, bold/size for headings and items).

---

## Sync checklist when adding a new style

1. **Define** the style (inline segment type or schema field).
2. **Editor**: Emit it (HTML or schema) from `RichTextEditor` or template editor.
3. **Preview**: Implement in `ResumePdfPreview.tsx` and/or `ResumePreview.tsx`.
4. **PDF**: Implement in `exportPdf.ts`; if inline, extend `descriptionHtml.ts` and segment drawing.
5. **DOCX**: Implement in `exportDocx.ts`; if inline, extend `descriptionHtml.ts` and `blocksToParagraphs`.
6. **Update this doc** with the new row in the right table and any new files.

Keeping this list and the three implementations in sync ensures the preview and downloaded PDF/DOCX always match the editable design.
