/** Server accepts client-built export folder names; clamp and strip path/separator abuse. */
export function normalizeExportFolderName(input: string | undefined | null): string | null {
  if (typeof input !== 'string') return null;
  const t = input.trim();
  if (!t) return null;
  const noDots = t.replace(/^\.+/, '').replace(/\.{2,}/g, '_');
  const noSep = noDots.replace(/[/\\]+/g, '_');
  const bad = /[\s:*?"<>|]+/g;
  let s = noSep.replace(bad, '_').replace(/_+/g, '_').slice(0, 180).replace(/_$/, '');
  if (!s) return null;
  return s;
}
