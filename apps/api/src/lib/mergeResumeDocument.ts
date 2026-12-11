type ResumeDoc = Record<string, any>;

function isObj(v: unknown): v is Record<string, any> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function mergeArrayById<T extends { id: string }>(base: T[] | undefined, patch: T[] | undefined): T[] | undefined {
  if (!patch) return base;
  if (!Array.isArray(patch)) return base;
  const baseArr = Array.isArray(base) ? base : [];
  const baseById = new Map(baseArr.map((e) => [e.id, e]));
  const out: T[] = [];
  for (const p of patch) {
    if (!p || typeof p !== 'object' || typeof (p as any).id !== 'string') continue;
    const b = baseById.get((p as any).id);
    out.push(b ? ({ ...b, ...p } as T) : (p as T));
  }
  // keep any base entries not mentioned in patch
  const patchIds = new Set(out.map((e) => e.id));
  for (const b of baseArr) {
    if (!b || typeof b !== 'object' || typeof (b as any).id !== 'string') continue;
    if (patchIds.has((b as any).id)) continue;
    out.push(b);
  }
  return out;
}

/**
 * Accept either a full resume document or a partial tailoring patch and merge onto base.
 * Used for exporting history rows where older data may have stored partial JSON.
 */
export function mergeResumeDocumentOrPatch(baseDocRaw: unknown, docOrPatchRaw: unknown): ResumeDoc {
  const base = (isObj(baseDocRaw) ? baseDocRaw : {}) as ResumeDoc;
  const patch = (isObj(docOrPatchRaw) ? docOrPatchRaw : {}) as ResumeDoc;

  // If the provided object looks like a full doc, prefer it.
  const looksFull =
    isObj(patch.header) && Array.isArray(patch.experience) && Array.isArray(patch.education);
  if (looksFull) return patch;

  const merged: ResumeDoc = {
    ...base,
    ...patch,
    header: isObj(base.header) || isObj(patch.header) ? { ...(base.header ?? {}), ...(patch.header ?? {}) } : patch.header ?? base.header,
  };

  merged.experience = mergeArrayById(base.experience, patch.experience) ?? base.experience;
  merged.education = Array.isArray(patch.education) ? patch.education : base.education;
  merged.skillEntries = mergeArrayById(base.skillEntries, patch.skillEntries) ?? base.skillEntries;
  merged.customSections = mergeArrayById(base.customSections, patch.customSections) ?? base.customSections;

  return merged;
}

