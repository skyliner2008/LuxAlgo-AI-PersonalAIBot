import type { Timeframe } from "@luxalgo-ai/shared";

export const TIMEFRAME_HOTKEYS: Record<string, Timeframe> = {
  "1": "1m",
  "2": "5m",
  "3": "15m",
  "4": "1h",
  "5": "4h",
  "6": "1d",
};

export type PaletteItemKind = "symbol" | "tab" | "timeframe" | "action";

export interface PaletteCommandItem {
  id: string;
  kind: PaletteItemKind;
  title: string;
  subtitle: string;
  keywords?: string;
  shortcut?: string;
  badge?: string;
}

export type GlobalHotkeyAction =
  | { kind: "toggle_palette" }
  | { kind: "timeframe"; timeframe: Timeframe }
  | { kind: "open_diagnostics" }
  | { kind: "open_alerts" }
  | null;

export interface HotkeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean } | null;
}

export function isEditableTarget(
  target: { tagName?: string; isContentEditable?: boolean } | null | undefined,
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function resolveGlobalHotkey(
  ev: HotkeyEventLike,
  options?: { paletteOpen?: boolean; modalBlocking?: boolean },
): GlobalHotkeyAction {
  const key = ev.key.toLowerCase();
  const hasMod = Boolean(ev.ctrlKey || ev.metaKey);

  // Ctrl+K / Cmd+K toggles the command palette even while typing in an input.
  if (hasMod && !ev.altKey && key === "k") {
    return { kind: "toggle_palette" };
  }

  // Never hijack plain keystrokes while typing or while another modal is open.
  if (options?.paletteOpen || options?.modalBlocking || hasMod || ev.altKey || isEditableTarget(ev.target)) {
    return null;
  }

  const tf = TIMEFRAME_HOTKEYS[ev.key];
  if (tf) {
    return { kind: "timeframe", timeframe: tf };
  }

  if (!ev.shiftKey && key === "d") {
    return { kind: "open_diagnostics" };
  }

  if (!ev.shiftKey && key === "a") {
    return { kind: "open_alerts" };
  }

  return null;
}

export function filterAndRankPaletteItems(
  items: PaletteCommandItem[],
  rawQuery: string,
  limit = 24,
): PaletteCommandItem[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return items.slice(0, limit);

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: PaletteCommandItem; score: number; idx: number }> = [];

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx]!;
    const titleLower = item.title.toLowerCase();
    const subLower = item.subtitle.toLowerCase();
    const kwLower = (item.keywords ?? "").toLowerCase();
    const haystack = `${titleLower} ${subLower} ${kwLower}`;

    if (!tokens.every((tok) => haystack.includes(tok))) continue;

    let score = 0;
    if (titleLower === q) score += 100;
    else if (titleLower.startsWith(q)) score += 60;
    else if (titleLower.includes(q)) score += 35;

    for (const tok of tokens) {
      if (titleLower === tok) score += 40;
      else if (titleLower.startsWith(tok)) score += 20;
      else if (titleLower.includes(tok)) score += 10;
      else if (kwLower.includes(tok)) score += 5;
      else if (subLower.includes(tok)) score += 3;
    }

    if (item.kind === "symbol") score += 2;
    else if (item.kind === "action") score += 1;

    scored.push({ item, score, idx });
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, limit).map((s) => s.item);
}
