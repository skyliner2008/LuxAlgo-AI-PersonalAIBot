import { normalizeWhaleNetFlowRows, type WhaleNetFlowRow } from "./whaleNetFlow.js";

export type WhalePcrRegime =
  | "empty"
  | "extreme_call"
  | "call_heavy"
  | "balanced"
  | "put_heavy"
  | "extreme_put";

export interface WhalePcrExtremeRow {
  underlying: string;
  pcr: number | null;
  ratioInfinite: boolean;
  putSharePct: number;
  callSharePct: number;
  grossPremium: number;
}

export interface WhalePcRatioSummary {
  underlyings: number;
  callGrossTotal: number;
  putGrossTotal: number;
  grossTotal: number;
  putCallRatio: number | null;
  ratioInfinite: boolean;
  putSharePct: number;
  callSharePct: number;
  regime: WhalePcrRegime;
  mostExtreme: WhalePcrExtremeRow | null;
}

export const EXTREME_CALL_MAX_PCR = 0.45;
export const CALL_HEAVY_MAX_PCR = 0.7;
export const PUT_HEAVY_MIN_PCR = 1.2;
export const EXTREME_PUT_MIN_PCR = 1.75;

function classifyRegime(grossTotal: number, pcr: number | null, infinite: boolean): WhalePcrRegime {
  if (grossTotal <= 0) return "empty";
  if (infinite || (pcr !== null && pcr >= EXTREME_PUT_MIN_PCR)) return "extreme_put";
  if (pcr !== null && pcr >= PUT_HEAVY_MIN_PCR) return "put_heavy";
  if (pcr !== null && pcr <= EXTREME_CALL_MAX_PCR) return "extreme_call";
  if (pcr !== null && pcr <= CALL_HEAVY_MAX_PCR) return "call_heavy";
  return "balanced";
}

/**
 * Pure TS cross-market Put/Call Ratio & Extreme Skew Gauge over normalized
 * `WhaleNetFlowRow` entries (reuses `normalizeWhaleNetFlowRows`).
 * Distinct from single-underlying `summarizeWhaleCallPut` in `whaleFilter.ts`.
 */
export function computeWhalePcRatio(
  rows: ReadonlyArray<Partial<WhaleNetFlowRow>>,
): WhalePcRatioSummary {
  const normalized = normalizeWhaleNetFlowRows(rows);
  let callGrossTotal = 0;
  let putGrossTotal = 0;
  let mostExtreme: WhalePcrExtremeRow | null = null;
  let maxSkewDist = -1;

  for (const r of normalized) {
    callGrossTotal += r.callGross;
    putGrossTotal += r.putGross;
    if (r.grossPremium <= 0) continue;

    const putShare = (r.putGross / r.grossPremium) * 100;
    const callShare = (r.callGross / r.grossPremium) * 100;
    const skewDist = Math.abs(putShare - 50);
    if (
      skewDist > maxSkewDist ||
      (Math.abs(skewDist - maxSkewDist) <= 1e-6 &&
        mostExtreme !== null &&
        r.grossPremium > mostExtreme.grossPremium)
    ) {
      maxSkewDist = skewDist;
      mostExtreme = {
        underlying: r.underlying,
        pcr: r.callGross > 0 ? r.putGross / r.callGross : null,
        ratioInfinite: r.putGross > 0 && r.callGross === 0,
        putSharePct: putShare,
        callSharePct: callShare,
        grossPremium: r.grossPremium,
      };
    }
  }

  const grossTotal = callGrossTotal + putGrossTotal;
  const ratioInfinite = putGrossTotal > 0 && callGrossTotal === 0;
  const putCallRatio = callGrossTotal > 0 ? putGrossTotal / callGrossTotal : null;
  const putSharePct = grossTotal > 0 ? (putGrossTotal / grossTotal) * 100 : 0;
  const callSharePct = grossTotal > 0 ? (callGrossTotal / grossTotal) * 100 : 0;

  return {
    underlyings: normalized.length,
    callGrossTotal,
    putGrossTotal,
    grossTotal,
    putCallRatio,
    ratioInfinite,
    putSharePct,
    callSharePct,
    regime: classifyRegime(grossTotal, putCallRatio, ratioInfinite),
    mostExtreme,
  };
}

export function formatPcRatio(pcr: number | null, ratioInfinite = false): string {
  if (ratioInfinite) return "∞";
  if (pcr === null || !Number.isFinite(pcr)) return "—";
  return pcr.toFixed(2);
}
