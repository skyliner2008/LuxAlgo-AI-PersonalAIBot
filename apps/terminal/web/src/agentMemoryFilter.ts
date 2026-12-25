export type MemoryCategoryFilter = "all" | "playbook" | "mistake" | "regime";

export interface AgentMemoryEntry {
  id: string;
  createdAt: string;
  category: string;
  symbol?: string;
  content: string;
  source: string;
}

export function countMemoryByCategory(
  items: readonly AgentMemoryEntry[],
): Record<MemoryCategoryFilter, number> {
  const counts: Record<MemoryCategoryFilter, number> = {
    all: items.length,
    playbook: 0,
    mistake: 0,
    regime: 0,
  };
  for (const item of items) {
    const cat = item.category.trim().toLowerCase();
    if (cat === "playbook") counts.playbook += 1;
    else if (cat === "mistake") counts.mistake += 1;
    else if (cat === "regime") counts.regime += 1;
  }
  return counts;
}

export function filterAgentMemory<T extends AgentMemoryEntry>(
  items: readonly T[],
  category: MemoryCategoryFilter,
  rawQuery: string,
): T[] {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const filtered = items.filter((item) => {
    if (category !== "all" && item.category.trim().toLowerCase() !== category) {
      return false;
    }
    if (tokens.length === 0) return true;
    const haystack = `${item.category} ${item.symbol ?? ""} ${item.source} ${item.content}`.toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
  return [...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function formatMemoryBriefMarkdown(
  items: readonly AgentMemoryEntry[],
  headerTitle = "LuxAlgo-AI Agent Playbook Memory",
): string {
  const lines: string[] = [`# ${headerTitle}`, "", `Entries: ${items.length}`, ""];
  for (const m of items) {
    const symPart = m.symbol ? ` · ${m.symbol}` : "";
    lines.push(`- **[${m.category.toUpperCase()}]**${symPart} _(${m.source})_ — ${m.content}`);
  }
  return lines.join("\n");
}

export function buildMemoryExportFilename(nowIso = new Date().toISOString()): string {
  const day = /^\d{4}-\d{2}-\d{2}/.test(nowIso) ? nowIso.slice(0, 10) : "brief";
  return `luxalgo-agent-memory-${day}.md`;
}
