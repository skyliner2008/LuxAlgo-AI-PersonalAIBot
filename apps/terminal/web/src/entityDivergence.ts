export type SignalStance = "bull" | "bear" | "neutral" | "none";
export type ConfluenceVerdict =
  | "aligned_bull"
  | "aligned_bear"
  | "divergent"
  | "mixed"
  | "insufficient";

export interface EntityDivergenceInput {
  symbol?: string;
  whaleNetFlow?: ReadonlyArray<{ underlying?: string; netPremium?: number }>;
  tvRating?: string | null;
  congress?: ReadonlyArray<{ side?: string | null }>;
  insiders?: ReadonlyArray<{ code?: string | null }>;
}

export interface EntityDivergenceResult {
  whale: SignalStance;
  tvTa: SignalStance;
  gov: SignalStance;
  activeSources: number;
  bullSources: number;
  bearSources: number;
  govBuyCount: number;
  govSellCount: number;
  verdict: ConfluenceVerdict;
}

function bareTicker(sym: string | undefined): string {
  if (!sym) return "";
  const u = sym.trim().toUpperCase();
  const idx = u.lastIndexOf(":");
  return idx >= 0 ? u.slice(idx + 1) : u;
}

function resolveWhaleStance(
  symbol: string | undefined,
  rows: EntityDivergenceInput["whaleNetFlow"],
): SignalStance {
  if (!rows || rows.length === 0) return "none";
  const target = bareTicker(symbol);
  const matched = target
    ? rows.find((r) => bareTicker(r.underlying) === target && typeof r.netPremium === "number" && Number.isFinite(r.netPremium))
    : undefined;
  let net: number;
  if (matched && typeof matched.netPremium === "number") {
    net = matched.netPremium;
  } else {
    const valid = rows.filter((r) => typeof r.netPremium === "number" && Number.isFinite(r.netPremium));
    if (valid.length === 0) return "none";
    net = valid.reduce((sum, r) => sum + (r.netPremium ?? 0), 0);
  }
  if (net > 1e-6) return "bull";
  if (net < -1e-6) return "bear";
  return "neutral";
}

function resolveTvStance(rating: string | null | undefined): SignalStance {
  if (!rating || !rating.trim()) return "none";
  const norm = rating.trim().toUpperCase();
  if (norm === "STRONG_BUY" || norm === "BUY") return "bull";
  if (norm === "STRONG_SELL" || norm === "SELL") return "bear";
  if (norm === "NEUTRAL") return "neutral";
  return "none";
}

function resolveGovStance(
  congress: EntityDivergenceInput["congress"],
  insiders: EntityDivergenceInput["insiders"],
): { stance: SignalStance; buyCount: number; sellCount: number } {
  let buyCount = 0;
  let sellCount = 0;
  for (const c of congress ?? []) {
    const s = (c?.side ?? "").trim().toLowerCase();
    if (s.includes("buy") || s.includes("purchase")) buyCount += 1;
    else if (s.includes("sell") || s.includes("sale")) sellCount += 1;
  }
  for (const ins of insiders ?? []) {
    const code = (ins?.code ?? "").trim().toUpperCase();
    if (code === "P") buyCount += 1;
    else if (code === "S") sellCount += 1;
  }
  if (buyCount === 0 && sellCount === 0) {
    return { stance: "none", buyCount: 0, sellCount: 0 };
  }
  if (buyCount > sellCount) return { stance: "bull", buyCount, sellCount };
  if (sellCount > buyCount) return { stance: "bear", buyCount, sellCount };
  return { stance: "neutral", buyCount, sellCount };
}

/**
 * Reconciles Whale net-flow bias, TradingView TA rating, and Congress/Insider activity
 * into a single ALIGNED / DIVERGENT / MIXED confluence verdict.
 */
export function evaluateEntityDivergence(input: EntityDivergenceInput): EntityDivergenceResult {
  const whale = resolveWhaleStance(input.symbol, input.whaleNetFlow);
  const tvTa = resolveTvStance(input.tvRating);
  const govRes = resolveGovStance(input.congress, input.insiders);
  const gov = govRes.stance;

  const list: SignalStance[] = [whale, tvTa, gov];
  const activeSources = list.filter((s) => s !== "none").length;
  const bullSources = list.filter((s) => s === "bull").length;
  const bearSources = list.filter((s) => s === "bear").length;

  const verdict: ConfluenceVerdict =
    activeSources < 2
      ? "insufficient"
      : bullSources > 0 && bearSources > 0
        ? "divergent"
        : bullSources >= 2
          ? "aligned_bull"
          : bearSources >= 2
            ? "aligned_bear"
            : "mixed";

  return {
    whale,
    tvTa,
    gov,
    activeSources,
    bullSources,
    bearSources,
    govBuyCount: govRes.buyCount,
    govSellCount: govRes.sellCount,
    verdict,
  };
}
