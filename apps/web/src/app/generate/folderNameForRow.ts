/**
 * Build a safe folder name for ZIP export: index, company, job id, title, location/work type, salary.
 * Isolated in a .ts file to avoid regex with angle brackets confusing the JSX parser in workspace.tsx.
 */
export type RowForFolderName = {
  id: string;
  company?: string | null;
  title?: string | null;
  location?: string | null;
  workModel?: string | null;
  jobType?: string | null;
  salaryText?: string | null;
};

const BAD_CHARS = new RegExp('[\\s\\\\/:*?"<>|]+', 'g');

function sanitize(s: string, max = 40): string {
  return (
    s
      .replace(BAD_CHARS, '_')
      .replace(/_+/g, '_')
      .slice(0, max)
      .replace(/_$/, '') || '_'
  );
}

export function folderNameForRow(
  row: RowForFolderName,
  tableIndex: number,
  totalRowsForPadding?: number,
): string {
  const pad = Math.max(
    2,
    String(Math.max(totalRowsForPadding ?? tableIndex, tableIndex, 1)).length,
  );
  const indexPrefix = String(Math.max(1, tableIndex)).padStart(pad, '0');
  const company = sanitize(row.company ?? 'Company');
  const jobId = (row.id ?? '').slice(0, 12);
  const title = sanitize(row.title ?? 'Job', 50);
  const locationOrWork = [row.location, row.workModel, row.jobType].filter(Boolean).join(' ') || '—';
  const loc = sanitize(locationOrWork, 30);
  const salary = sanitize(row.salaryText ?? '—', 25);
  const parts = [company, jobId, title, loc, salary].filter(Boolean);
  const base = parts.join('_').slice(0, 140);
  return `${indexPrefix}_${base}_${(row.id ?? '').slice(0, 8)}`;
}
