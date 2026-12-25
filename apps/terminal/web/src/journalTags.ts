export const PRESET_SETUP_TAGS: readonly string[] = [
  "SMC OB",
  "Liquidity Sweep",
  "FVG",
  "Breakout",
  "Pullback",
  "News",
];

export const MAX_TAG_LENGTH = 28;
export const MAX_TAGS_PER_TRADE = 8;

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TAG_LENGTH);
}

export function normalizeTagList(tags: readonly string[] | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = normalizeTag(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_TAGS_PER_TRADE) break;
  }
  return out;
}

export function getTradeTags(trade: { annotations?: { tags?: string[] } }): string[] {
  return normalizeTagList(trade.annotations?.tags);
}

export function toggleTag(tags: readonly string[] | undefined, tag: string): string[] {
  const clean = normalizeTag(tag);
  const current = normalizeTagList(tags);
  if (!clean) return current;
  const key = clean.toLowerCase();
  const exists = current.some((t) => t.toLowerCase() === key);
  if (exists) {
    return current.filter((t) => t.toLowerCase() !== key);
  }
  if (current.length >= MAX_TAGS_PER_TRADE) {
    return current;
  }
  return [...current, clean];
}

export function addCustomTag(
  tags: readonly string[] | undefined,
  raw: string,
): { ok: true; tags: string[] } | { ok: false; reason: "empty" | "duplicate" | "limit" } {
  const clean = normalizeTag(raw);
  if (!clean) return { ok: false, reason: "empty" };
  const current = normalizeTagList(tags);
  if (current.some((t) => t.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, reason: "duplicate" };
  }
  if (current.length >= MAX_TAGS_PER_TRADE) {
    return { ok: false, reason: "limit" };
  }
  return { ok: true, tags: [...current, clean] };
}

export function countTradesByTag(
  trades: ReadonlyArray<{ annotations?: { tags?: string[] } }>,
): Array<{ tag: string; count: number }> {
  const map = new Map<string, { tag: string; count: number }>();
  for (const tr of trades) {
    const tags = getTradeTags(tr);
    for (const tag of tags) {
      const key = tag.toLowerCase();
      const prev = map.get(key);
      if (prev) prev.count += 1;
      else map.set(key, { tag, count: 1 });
    }
  }
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.tag.localeCompare(b.tag),
  );
}

export function filterTradesByTag<T extends { annotations?: { tags?: string[] } }>(
  trades: readonly T[],
  tag: string | null,
): T[] {
  const clean = tag ? normalizeTag(tag).toLowerCase() : "";
  if (!clean) return [...trades];
  return trades.filter((tr) =>
    getTradeTags(tr).some((t) => t.toLowerCase() === clean),
  );
}
