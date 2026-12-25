export interface WhaleNetFlowRow {
  underlying: string;
  events: number;
  callBuyPremium: number;
  callSellPremium: number;
  putBuyPremium: number;
  putSellPremium: number;
  netPremium: number;
  callNet: number;
  putNet: number;
}

export type NetFlowBias = "bullish" | "bearish" | "neutral";
export type NetFlowSortMode = "absNet" | "netDesc" | "netAsc" | "events";

export interface NormalizedNetFlowRow extends WhaleNetFlowRow {
  bias: NetFlowBias;
  callGross: number;
  putGross: number;
  grossPremium: number;
}

export interface WhaleNetFlowTotals {
  underlyings: number;
  events: number;
  netPremium: number;
  callNet: number;
  putNet: number;
  grossPremium: number;
  bullishCount: number;
  bearishCount: number;
  neutralCount: number;
  maxAbsNet: number;
}

function safeNum(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function normalizeWhaleNetFlowRows(rows: ReadonlyArray<Partial<WhaleNetFlowRow>>): NormalizedNetFlowRow[] {
  const out: NormalizedNetFlowRow[] = [];
  for (const r of rows) {
    const underlying = typeof r.underlying === "string" ? r.underlying.trim().toUpperCase() : "";
    if (!underlying) continue;
    const callBuyPremium = safeNum(r.callBuyPremium);
    const callSellPremium = safeNum(r.callSellPremium);
    const putBuyPremium = safeNum(r.putBuyPremium);
    const putSellPremium = safeNum(r.putSellPremium);
    const callNet = typeof r.callNet === "number" && Number.isFinite(r.callNet)
      ? r.callNet
      : callBuyPremium - callSellPremium;
    const putNet = typeof r.putNet === "number" && Number.isFinite(r.putNet)
      ? r.putNet
      : putBuyPremium - putSellPremium;
    const netPremium = typeof r.netPremium === "number" && Number.isFinite(r.netPremium)
      ? r.netPremium
      : callNet - putNet;
    const callGross = Math.max(0, callBuyPremium) + Math.max(0, callSellPremium);
    const putGross = Math.max(0, putBuyPremium) + Math.max(0, putSellPremium);
    const events = Math.max(0, Math.round(safeNum(r.events)));
    const bias: NetFlowBias = netPremium > 0 ? "bullish" : netPremium < 0 ? "bearish" : "neutral";
    out.push({
      underlying,
      events,
      callBuyPremium,
      callSellPremium,
      putBuyPremium,
      putSellPremium,
      netPremium,
      callNet,
      putNet,
      bias,
      callGross,
      putGross,
      grossPremium: callGross + putGross,
    });
  }
  return out;
}

export function sortWhaleNetFlow(
  rows: ReadonlyArray<Partial<WhaleNetFlowRow>>,
  sort: NetFlowSortMode = "absNet",
): NormalizedNetFlowRow[] {
  const list = normalizeWhaleNetFlowRows(rows);
  list.sort((a, b) => {
    if (sort === "netDesc") return b.netPremium - a.netPremium || b.events - a.events || a.underlying.localeCompare(b.underlying);
    if (sort === "netAsc") return a.netPremium - b.netPremium || b.events - a.events || a.underlying.localeCompare(b.underlying);
    if (sort === "events") return b.events - a.events || Math.abs(b.netPremium) - Math.abs(a.netPremium) || a.underlying.localeCompare(b.underlying);
    return Math.abs(b.netPremium) - Math.abs(a.netPremium) || b.events - a.events || a.underlying.localeCompare(b.underlying);
  });
  return list;
}

export function summarizeWhaleNetFlow(rows: ReadonlyArray<Partial<WhaleNetFlowRow>>): WhaleNetFlowTotals {
  const list = normalizeWhaleNetFlowRows(rows);
  let events = 0;
  let netPremium = 0;
  let callNet = 0;
  let putNet = 0;
  let grossPremium = 0;
  let bullishCount = 0;
  let bearishCount = 0;
  let neutralCount = 0;
  let maxAbsNet = 0;
  for (const r of list) {
    events += r.events;
    netPremium += r.netPremium;
    callNet += r.callNet;
    putNet += r.putNet;
    grossPremium += r.grossPremium;
    if (r.bias === "bullish") bullishCount++;
    else if (r.bias === "bearish") bearishCount++;
    else neutralCount++;
    const abs = Math.abs(r.netPremium);
    if (abs > maxAbsNet) maxAbsNet = abs;
  }
  return {
    underlyings: list.length,
    events,
    netPremium,
    callNet,
    putNet,
    grossPremium,
    bullishCount,
    bearishCount,
    neutralCount,
    maxAbsNet,
  };
}

export function formatCompactSignedUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) < 0.5) return "$0";
  const sign = value > 0 ? "+" : "-";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  return `${sign}$${Math.round(abs).toLocaleString()}`;
}
