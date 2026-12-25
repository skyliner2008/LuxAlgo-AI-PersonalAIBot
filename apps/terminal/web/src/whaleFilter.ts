export type OptionRight = "C" | "P" | "U";

export type WhaleRightFilter = "all" | "call" | "put";

export type WhaleSortMode = "premium" | "score" | "size";

export interface WhaleFlowEvent {
  id: string;
  ts: number;
  underlying: string;
  contract: string;
  kind: string;
  side: string;
  premium: number;
  size: number;
  right?: string;
  strike?: number;
  expiry?: string;
  reasons?: string[];
  score?: { total: number; reasons?: string[] };
}

export interface WhaleFlowCounts {
  all: number;
  call: number;
  put: number;
}

export interface WhaleCallPutSummary {
  callPremium: number;
  putPremium: number;
  totalPremium: number;
  callPutRatio: number | null;
  ratioInfinite: boolean;
  callSharePct: number;
  putSharePct: number;
}

export const MIN_NOTIONAL_PRESETS = [0, 50_000, 100_000, 250_000, 1_000_000] as const;

const OCC_RIGHT_REGEX = /\d{6}([CP])\d{8}$/i;

function safeNonNeg(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function resolveOptionRight(ev: Pick<WhaleFlowEvent, "right" | "contract">): OptionRight {
  const r = (ev.right ?? "").trim().toUpperCase();
  if (r === "C" || r === "CALL") return "C";
  if (r === "P" || r === "PUT") return "P";
  const match = OCC_RIGHT_REGEX.exec((ev.contract ?? "").trim());
  if (match && match[1]) {
    return match[1].toUpperCase() === "C" ? "C" : "P";
  }
  return "U";
}

export function formatMinNotionalLabel(value: number): string {
  const v = safeNonNeg(value);
  if (v <= 0) return "Any";
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000)}K`;
  return `$${Math.round(v)}`;
}

export function countWhaleByRight(events: readonly WhaleFlowEvent[]): WhaleFlowCounts {
  let call = 0;
  let put = 0;
  for (const ev of events) {
    const right = resolveOptionRight(ev);
    if (right === "C") call += 1;
    else if (right === "P") put += 1;
  }
  return { all: events.length, call, put };
}

export function summarizeWhaleCallPut(events: readonly WhaleFlowEvent[]): WhaleCallPutSummary {
  let callPremium = 0;
  let putPremium = 0;
  for (const ev of events) {
    const prem = safeNonNeg(ev.premium);
    const right = resolveOptionRight(ev);
    if (right === "C") callPremium += prem;
    else if (right === "P") putPremium += prem;
  }
  const totalPremium = callPremium + putPremium;
  const ratioInfinite = callPremium > 0 && putPremium === 0;
  const callPutRatio = putPremium > 0 ? callPremium / putPremium : null;
  const callSharePct = totalPremium > 0 ? (callPremium / totalPremium) * 100 : 0;
  const putSharePct = totalPremium > 0 ? (putPremium / totalPremium) * 100 : 0;

  return {
    callPremium,
    putPremium,
    totalPremium,
    callPutRatio,
    ratioInfinite,
    callSharePct,
    putSharePct,
  };
}

export function filterAndSortWhaleEvents<T extends WhaleFlowEvent>(
  events: readonly T[],
  options: {
    right: WhaleRightFilter;
    minPremium: number;
    sort: WhaleSortMode;
  },
): T[] {
  const minPrem = safeNonNeg(options.minPremium);
  const filtered = events.filter((ev) => {
    const right = resolveOptionRight(ev);
    if (options.right === "call" && right !== "C") return false;
    if (options.right === "put" && right !== "P") return false;
    if (minPrem > 0 && safeNonNeg(ev.premium) < minPrem) return false;
    return true;
  });

  return filtered.slice().sort((a, b) => {
    const primaryA =
      options.sort === "premium"
        ? safeNonNeg(a.premium)
        : options.sort === "size"
          ? safeNonNeg(a.size)
          : safeNonNeg(a.score?.total);
    const primaryB =
      options.sort === "premium"
        ? safeNonNeg(b.premium)
        : options.sort === "size"
          ? safeNonNeg(b.size)
          : safeNonNeg(b.score?.total);
    if (primaryB !== primaryA) return primaryB - primaryA;
    const premDiff = safeNonNeg(b.premium) - safeNonNeg(a.premium);
    if (premDiff !== 0) return premDiff;
    return a.id.localeCompare(b.id);
  });
}
