import type { LiveInsightView } from "./types";

export type PulseStanceFilter = "all" | "long" | "short" | "neutral";

export function formatInsightPrice(price: number): string {
  if (!Number.isFinite(price)) return "0.00";
  return price.toFixed(Math.abs(price) < 10 ? 5 : 2);
}

export function countInsightsByStance(
  insights: readonly LiveInsightView[],
): Record<PulseStanceFilter, number> {
  let longCount = 0;
  let shortCount = 0;
  let neutralCount = 0;
  for (const ins of insights) {
    if (ins.bias === "long") longCount++;
    else if (ins.bias === "short") shortCount++;
    else neutralCount++;
  }
  return {
    all: insights.length,
    long: longCount,
    short: shortCount,
    neutral: neutralCount,
  };
}

export function listDistinctInsightSymbols(
  insights: readonly LiveInsightView[],
): string[] {
  const seen = new Set<string>();
  for (const ins of insights) {
    const sym = ins.symbol.trim().toUpperCase();
    if (sym) seen.add(sym);
  }
  return Array.from(seen).sort();
}

export function filterLiveInsights(
  insights: readonly LiveInsightView[],
  opts: { stance?: PulseStanceFilter; symbol?: string },
): LiveInsightView[] {
  const stance = opts.stance ?? "all";
  const sym = (opts.symbol ?? "").trim().toUpperCase();
  return insights.filter((ins) => {
    if (stance !== "all" && ins.bias !== stance) return false;
    if (sym && ins.symbol.trim().toUpperCase() !== sym) return false;
    return true;
  });
}

export function formatSingleInsightMarkdown(ins: LiveInsightView): string {
  const stanceLabel =
    ins.bias === "long" ? "BULLISH/LONG" : ins.bias === "short" ? "BEARISH/SHORT" : "NEUTRAL";
  const toolsSuffix = ins.toolCalls.length > 0 ? ` · ${ins.toolCalls.length} tools` : "";
  const tokSuffix = ins.tokensUsed > 0 ? ` · ${ins.tokensUsed} tok` : "";
  return [
    `### ${ins.symbol.toUpperCase()} — ${stanceLabel} (${ins.confidence}%) @ $${formatInsightPrice(ins.price)}`,
    `- Time: ${ins.at}`,
    `- Model: ${ins.providerUsed} / ${ins.modelUsed}${tokSuffix}${toolsSuffix}`,
    "",
    ins.summary.trim(),
  ].join("\n");
}

export function formatLivePulseMarkdown(
  insights: readonly LiveInsightView[],
  title = "LuxAlgo-AI Live Pulse Brief",
): string {
  const counts = countInsightsByStance(insights);
  const header = [
    `# ${title}`,
    "",
    `Total: ${counts.all} (Bullish: ${counts.long} | Bearish: ${counts.short} | Neutral: ${counts.neutral})`,
  ];
  if (insights.length === 0) {
    return `${header.join("\n")}\n\n_No live pulse insights match the active filter._\n`;
  }
  const body = insights.map(formatSingleInsightMarkdown).join("\n\n---\n\n");
  return `${header.join("\n")}\n\n${body}\n`;
}

export function buildPulseExportFilename(now: Date = new Date()): string {
  const iso = now.toISOString().slice(0, 10);
  return `luxalgo-live-pulse-${iso}.md`;
}
