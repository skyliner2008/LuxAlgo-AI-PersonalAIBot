import { countMemoryByCategory, type AgentMemoryEntry } from "./agentMemoryFilter.js";
import { evaluateRecency } from "./trackerRecency.js";

export type MemoryAuditTier = "empty" | "healthy" | "skewed" | "needs_prune";

export interface AgentMemoryAuditSummary {
  total: number;
  freshCount: number;
  agingCount: number;
  staleCount: number;
  unknownAgeCount: number;
  playbookCount: number;
  mistakeCount: number;
  regimeCount: number;
  skewedCategory: "playbook" | "mistake" | "regime" | null;
  uniqueSources: number;
  topSource: string | null;
  duplicatePairs: number;
  tier: MemoryAuditTier;
}

const MAX_DUP_SCAN = 200;
const DUP_JACCARD_THRESHOLD = 0.75;
const SKEW_SHARE_THRESHOLD = 0.75;
const SKEW_MIN_ENTRIES = 4;
const STALE_MEMORY_DAYS = 30;

function normalizeContentTokens(raw: string): { exact: string; tokens: Set<string> } {
  const exact = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = new Set<string>();
  if (exact.length > 0) {
    for (const part of exact.split(" ")) {
      if (part.length >= 2) tokens.add(part);
    }
  }
  return { exact, tokens };
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersect = 0;
  for (const tok of a) {
    if (b.has(tok)) intersect += 1;
  }
  const union = a.size + b.size - intersect;
  return union > 0 ? intersect / union : 0;
}

/**
 * Pure TS audit for Agent Playbook Memory evaluating recency (reusing `evaluateRecency`),
 * category balance (reusing `countMemoryByCategory`), source mix, and near-duplicate lessons.
 */
export function auditAgentMemory(
  items: readonly AgentMemoryEntry[],
  nowMs = Date.now(),
): AgentMemoryAuditSummary {
  if (items.length === 0) {
    return {
      total: 0,
      freshCount: 0,
      agingCount: 0,
      staleCount: 0,
      unknownAgeCount: 0,
      playbookCount: 0,
      mistakeCount: 0,
      regimeCount: 0,
      skewedCategory: null,
      uniqueSources: 0,
      topSource: null,
      duplicatePairs: 0,
      tier: "empty",
    };
  }

  let freshCount = 0;
  let agingCount = 0;
  let staleCount = 0;
  let unknownAgeCount = 0;
  const sourceCounts = new Map<string, number>();

  for (const item of items) {
    const rec = evaluateRecency(item.createdAt, nowMs);
    if (rec.ageDays === null) unknownAgeCount += 1;
    else if (rec.tier === "fresh" || rec.tier === "recent") freshCount += 1;
    else if (rec.ageDays > STALE_MEMORY_DAYS) staleCount += 1;
    else agingCount += 1;

    const src = (item.source ?? "").trim().toLowerCase();
    if (src.length > 0) {
      sourceCounts.set(src, (sourceCounts.get(src) ?? 0) + 1);
    }
  }

  const counts = countMemoryByCategory(items);
  const categorizedTotal = counts.playbook + counts.mistake + counts.regime;
  let skewedCategory: "playbook" | "mistake" | "regime" | null = null;
  if (categorizedTotal >= SKEW_MIN_ENTRIES) {
    if (counts.playbook / categorizedTotal >= SKEW_SHARE_THRESHOLD) skewedCategory = "playbook";
    else if (counts.mistake / categorizedTotal >= SKEW_SHARE_THRESHOLD) skewedCategory = "mistake";
    else if (counts.regime / categorizedTotal >= SKEW_SHARE_THRESHOLD) skewedCategory = "regime";
  }

  const topSourceEntry = Array.from(sourceCounts.entries()).sort(
    (a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]),
  )[0];

  // Near-duplicate detection within bounded window to keep UI memo instant
  const sample = items.slice(0, MAX_DUP_SCAN).map((item) => ({
    cat: item.category.trim().toLowerCase(),
    ...normalizeContentTokens(item.content ?? ""),
  }));
  let duplicatePairs = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const a = sample[i]!;
    if (a.exact.length < 4) continue;
    for (let j = i + 1; j < sample.length; j += 1) {
      const b = sample[j]!;
      if (a.cat !== b.cat || b.exact.length < 4) continue;
      if (a.exact === b.exact || jaccard(a.tokens, b.tokens) >= DUP_JACCARD_THRESHOLD) {
        duplicatePairs += 1;
      }
    }
  }

  const tier: MemoryAuditTier =
    staleCount > 0 || duplicatePairs > 0
      ? "needs_prune"
      : skewedCategory !== null
        ? "skewed"
        : "healthy";

  return {
    total: items.length,
    freshCount,
    agingCount,
    staleCount,
    unknownAgeCount,
    playbookCount: counts.playbook,
    mistakeCount: counts.mistake,
    regimeCount: counts.regime,
    skewedCategory,
    uniqueSources: sourceCounts.size,
    topSource: topSourceEntry?.[0] ?? null,
    duplicatePairs,
    tier,
  };
}
