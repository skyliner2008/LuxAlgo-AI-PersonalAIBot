export type PartialFillTier = "none" | "active" | "stale" | "abandoned";

export const STALE_PARTIAL_MS = 30 * 60 * 1000; // 30m

export interface PartialOrderLike {
  symbol?: string | null;
  status?: string | null;
  quantity?: number | null;
  filledQuantity?: number | null;
  filledAvgPrice?: number | null;
  limitPrice?: number | null;
  stopPrice?: number | null;
  submittedAt?: string | null;
}

export interface ExecPartialFillAuditSummary {
  totalPartialCount: number;
  activePartialCount: number;
  abandonedPartialCount: number;
  avgCompletionPct: number;
  residualNotionalUsd: number;
  oldestAgeMs: number | null;
  oldestSymbol: string | null;
  stalePartial: boolean;
  tier: PartialFillTier;
}

const EPS = 1e-9;

function resolveRefPrice(o: PartialOrderLike): number | null {
  for (const cand of [o.filledAvgPrice, o.limitPrice, o.stopPrice]) {
    if (typeof cand === "number" && Number.isFinite(cand) && cand > 0) return cand;
  }
  return null;
}

function parseMs(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || !iso.trim()) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Pure TS partial-fill residual exposure & completion audit for `ExecutionTab`.
 * Separates live dangling partial fills (`partially_filled` or working orders
 * with `0 < filledQuantity < quantity`) from canceled/expired abandoned partials.
 */
export function computeExecPartialFillAudit(
  orders: readonly PartialOrderLike[] | null | undefined,
  nowMs: number = Date.now(),
): ExecPartialFillAuditSummary {
  const empty: ExecPartialFillAuditSummary = {
    totalPartialCount: 0,
    activePartialCount: 0,
    abandonedPartialCount: 0,
    avgCompletionPct: 0,
    residualNotionalUsd: 0,
    oldestAgeMs: null,
    oldestSymbol: null,
    stalePartial: false,
    tier: "none",
  };
  if (!Array.isArray(orders) || orders.length === 0) return empty;

  let activePartialCount = 0;
  let abandonedPartialCount = 0;
  let activeQtySum = 0;
  let activeFillSum = 0;
  let allQtySum = 0;
  let allFillSum = 0;
  let residualNotionalUsd = 0;
  let oldestAgeMs: number | null = null;
  let oldestSymbol: string | null = null;

  for (const o of orders) {
    if (!o) continue;
    const qty = typeof o.quantity === "number" && Number.isFinite(o.quantity) ? o.quantity : 0;
    const filled =
      typeof o.filledQuantity === "number" && Number.isFinite(o.filledQuantity)
        ? o.filledQuantity
        : 0;
    if (qty <= EPS || filled <= EPS || filled >= qty - EPS) continue;

    const status = (o.status ?? "").trim().toLowerCase();
    const isAbandoned = status === "canceled" || status === "cancelled" || status === "expired" || status === "rejected";
    allQtySum += qty;
    allFillSum += filled;

    if (isAbandoned) {
      abandonedPartialCount += 1;
      continue;
    }

    activePartialCount += 1;
    activeQtySum += qty;
    activeFillSum += filled;
    const refPrice = resolveRefPrice(o);
    if (refPrice !== null) {
      residualNotionalUsd += Math.max(0, qty - filled) * refPrice;
    }
    const subMs = parseMs(o.submittedAt);
    if (subMs !== null && Number.isFinite(nowMs)) {
      const age = Math.max(0, nowMs - subMs);
      if (oldestAgeMs === null || age > oldestAgeMs) {
        oldestAgeMs = age;
        oldestSymbol = (o.symbol ?? "").trim().toUpperCase() || null;
      }
    }
  }

  const totalPartialCount = activePartialCount + abandonedPartialCount;
  if (totalPartialCount === 0) return empty;

  const avgCompletionPct =
    activePartialCount > 0 && activeQtySum > EPS
      ? (activeFillSum / activeQtySum) * 100
      : allQtySum > EPS
        ? (allFillSum / allQtySum) * 100
        : 0;
  const stalePartial = activePartialCount > 0 && oldestAgeMs !== null && oldestAgeMs >= STALE_PARTIAL_MS;
  const tier: PartialFillTier =
    activePartialCount === 0
      ? "abandoned"
      : stalePartial
        ? "stale"
        : "active";

  return {
    totalPartialCount,
    activePartialCount,
    abandonedPartialCount,
    avgCompletionPct,
    residualNotionalUsd,
    oldestAgeMs,
    oldestSymbol,
    stalePartial,
    tier,
  };
}
