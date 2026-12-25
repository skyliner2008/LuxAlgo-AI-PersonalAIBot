export interface CustomPineScript {
  id: string;
  name: string;
  source: string;
  updatedAt: number;
}

export type PineScriptValidationError =
  | "empty_name"
  | "name_too_long"
  | "empty_source"
  | "too_large"
  | "limit_reached"
  | "duplicate_name"
  | "not_found";

export const PINE_LIBRARY_STORAGE_KEY = "luxalgo_pine_custom_lib_v1";
export const MAX_CUSTOM_PINE_SCRIPTS = 20;
export const MAX_PINE_SCRIPT_NAME_LEN = 48;
export const MAX_PINE_SCRIPT_BYTES = 128 * 1024;

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function slugifyPineId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `custom-${slug || "script"}`;
}

export function validatePineScriptInput(
  name: string,
  source: string,
): { ok: true; name: string; source: string } | { ok: false; reason: PineScriptValidationError } {
  const cleanName = name.trim();
  if (!cleanName) return { ok: false, reason: "empty_name" };
  if (cleanName.length > MAX_PINE_SCRIPT_NAME_LEN) return { ok: false, reason: "name_too_long" };
  if (!source.trim()) return { ok: false, reason: "empty_source" };
  if (utf8ByteLength(source) > MAX_PINE_SCRIPT_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true, name: cleanName, source };
}

function makeUniqueCustomId(list: readonly CustomPineScript[], name: string): string {
  const base = slugifyPineId(name);
  const existingIds = new Set(list.map((s) => s.id));
  if (!existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

export function upsertCustomPineScript(
  list: readonly CustomPineScript[],
  input: { id?: string; name: string; source: string; now?: number },
):
  | { ok: true; scripts: CustomPineScript[]; saved: CustomPineScript }
  | { ok: false; reason: PineScriptValidationError } {
  const checked = validatePineScriptInput(input.name, input.source);
  if (!checked.ok) return checked;

  const now = input.now ?? Date.now();
  const nameLower = checked.name.toLowerCase();
  const existingIdx = list.findIndex(
    (item) => (input.id && item.id === input.id) || item.name.trim().toLowerCase() === nameLower,
  );

  if (existingIdx >= 0) {
    const existing = list[existingIdx]!;
    const updated: CustomPineScript = {
      id: existing.id,
      name: checked.name,
      source: checked.source,
      updatedAt: now,
    };
    const rest = list.filter((item) => item.id !== existing.id);
    return {
      ok: true,
      scripts: [updated, ...rest],
      saved: updated,
    };
  }

  if (list.length >= MAX_CUSTOM_PINE_SCRIPTS) {
    return { ok: false, reason: "limit_reached" };
  }

  const created: CustomPineScript = {
    id: makeUniqueCustomId(list, checked.name),
    name: checked.name,
    source: checked.source,
    updatedAt: now,
  };
  return {
    ok: true,
    scripts: [created, ...list],
    saved: created,
  };
}

export function renameCustomPineScript(
  list: readonly CustomPineScript[],
  id: string,
  newName: string,
  now = Date.now(),
):
  | { ok: true; scripts: CustomPineScript[]; updated: CustomPineScript }
  | { ok: false; reason: PineScriptValidationError } {
  const cleanName = newName.trim();
  if (!cleanName) return { ok: false, reason: "empty_name" };
  if (cleanName.length > MAX_PINE_SCRIPT_NAME_LEN) return { ok: false, reason: "name_too_long" };

  const target = list.find((s) => s.id === id);
  if (!target) return { ok: false, reason: "not_found" };

  const dup = list.some(
    (s) => s.id !== id && s.name.trim().toLowerCase() === cleanName.toLowerCase(),
  );
  if (dup) return { ok: false, reason: "duplicate_name" };

  const updated: CustomPineScript = { ...target, name: cleanName, updatedAt: now };
  return {
    ok: true,
    scripts: [updated, ...list.filter((s) => s.id !== id)],
    updated,
  };
}

export function deleteCustomPineScript(
  list: readonly CustomPineScript[],
  id: string,
): CustomPineScript[] {
  return list.filter((s) => s.id !== id);
}

export function parseStoredPineLibrary(raw: string | null | undefined): CustomPineScript[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seenIds = new Set<string>();
    const valid: CustomPineScript[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.id !== "string" || typeof obj.name !== "string" || typeof obj.source !== "string") {
        continue;
      }
      const id = obj.id.trim();
      const name = obj.name.trim().slice(0, MAX_PINE_SCRIPT_NAME_LEN);
      if (!id || !name || !obj.source.trim() || seenIds.has(id)) continue;
      if (utf8ByteLength(obj.source) > MAX_PINE_SCRIPT_BYTES) continue;
      const updatedAt =
        typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
      seenIds.add(id);
      valid.push({ id, name, source: obj.source, updatedAt });
    }
    return valid
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CUSTOM_PINE_SCRIPTS);
  } catch {
    return [];
  }
}

export function loadCustomPineLibrary(): CustomPineScript[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    return parseStoredPineLibrary(window.localStorage.getItem(PINE_LIBRARY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveCustomPineLibrary(scripts: readonly CustomPineScript[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(
      PINE_LIBRARY_STORAGE_KEY,
      JSON.stringify(scripts.slice(0, MAX_CUSTOM_PINE_SCRIPTS)),
    );
  } catch {
    // ignore storage quota / privacy mode errors
  }
}
