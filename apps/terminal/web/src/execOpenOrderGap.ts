export type OrderGapTier = "crossed" | "near" | "working" | "far" | "no_mark";

export interface OpenOrderLike {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  limitPrice?: number;
  stopPrice?: number;
  submittedAt?: string;
}

export interface MarkSourceTick {
  symbol: string;
  price: number;
}

export interface MarkSourcePosition {
  symbol: string;
  currentPrice: number;
}

export interface OpenOrderGapRow {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  type: OpenOrderLike["type"];
  triggerPrice: number;
  markPrice: number | null;
  gapPct: number | null;
  absGapPct: number | null;
  ageMs: number | null;
  tier: OrderGapTier;
}

export interface OpenOrderGapSummary {
  totalOrders: number;
  pricedOrders: number;
  nearCount: number;
  crossedCount: number;
  noMarkCount: number;
  oldestAgeMs: number | null;
  closestOrder: OpenOrderGapRow | null;
  rows: OpenOrderGapRow[];
}

export const NEAR_GAP_PCT = 0.5;
export const WORKING_MAX_GAP_PCT = 2.5;

function normalizeBare(raw: string): string {
  const clean = raw.trim().toUpperCase();
  const idx = clean.lastIndexOf(":");
  return idx >= 0 && idx < clean.length - 1 ? clean.slice(idx + 1) : clean;
}

function buildMarkMap(
  ticks: readonly MarkSourceTick[],
  positions: readonly MarkSourcePosition[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const pos of positions) {
    if (pos && Number.isFinite(pos.currentPrice) && pos.currentPrice > 0) {
      map.set(normalizeBare(pos.symbol), pos.currentPrice);
    }
  }
  for (const tick of ticks) {
    if (tick && Number.isFinite(tick.price) && tick.price > 0) {
      map.set(normalizeBare(tick.symbol), tick.price);
    }
  }
  return map;
}

function resolveTriggerPrice(order: OpenOrderLike): number | null {
  const candidate =
    order.type === "stop"
      ? order.stopPrice
      : order.type === "limit" || order.type === "stop_limit"
        ? order.limitPrice ?? order.stopPrice
        : undefined;
  return typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0
    ? candidate
    : null;
}

function isOrderCrossed(order: OpenOrderLike, trigger: number, mark: number): boolean {
  if (order.type === "limit" || order.type === "stop_limit") {
    return order.side === "buy" ? mark <= trigger : mark >= trigger;
  }
  if (order.type === "stop") {
    return order.side === "buy" ? mark >= trigger : mark <= trigger;
  }
  return false;
}

/**
 * Pure TS distance-to-fill ladder audit for open working orders (limit/stop/stop_limit),
 * measuring live mark gap %, crossed status, NEAR <=0.5% count, and resting age.
 */
export function computeOpenOrderGaps(
  orders: readonly OpenOrderLike[],
  ticks: readonly MarkSourceTick[],
  positions: readonly MarkSourcePosition[] = [],
  nowMs = Date.now(),
): OpenOrderGapSummary {
  const marks = buildMarkMap(ticks, positions);
  const rows: OpenOrderGapRow[] = [];
  let pricedOrders = 0;
  let nearCount = 0;
  let crossedCount = 0;
  let noMarkCount = 0;
  let oldestAgeMs: number | null = null;

  for (const order of orders) {
    if (!order) continue;
    const triggerPrice = resolveTriggerPrice(order);
    if (triggerPrice === null) continue;

    const bare = normalizeBare(order.symbol);
    const mark = marks.get(bare) ?? null;

    let ageMs: number | null = null;
    if (typeof order.submittedAt === "string" && order.submittedAt.trim().length > 0) {
      const parsed = Date.parse(order.submittedAt.trim());
      if (Number.isFinite(parsed) && Number.isFinite(nowMs)) {
        ageMs = Math.max(0, nowMs - parsed);
        if (oldestAgeMs === null || ageMs > oldestAgeMs) oldestAgeMs = ageMs;
      }
    }

    if (mark === null) {
      noMarkCount += 1;
      rows.push({
        id: order.id,
        symbol: bare,
        side: order.side,
        type: order.type,
        triggerPrice,
        markPrice: null,
        gapPct: null,
        absGapPct: null,
        ageMs,
        tier: "no_mark",
      });
      continue;
    }

    pricedOrders += 1;
    const gapPct = ((triggerPrice - mark) / mark) * 100;
    const absGapPct = Math.abs(gapPct);
    const crossed = isOrderCrossed(order, triggerPrice, mark);

    let tier: OrderGapTier;
    if (crossed) {
      tier = "crossed";
      crossedCount += 1;
    } else if (absGapPct <= NEAR_GAP_PCT) {
      tier = "near";
      nearCount += 1;
    } else if (absGapPct <= WORKING_MAX_GAP_PCT) {
      tier = "working";
    } else {
      tier = "far";
    }

    rows.push({
      id: order.id,
      symbol: bare,
      side: order.side,
      type: order.type,
      triggerPrice,
      markPrice: mark,
      gapPct,
      absGapPct,
      ageMs,
      tier,
    });
  }

  rows.sort((a, b) => {
    const rank = (t: OrderGapTier): number =>
      t === "crossed" ? 0 : t === "no_mark" ? 2 : 1;
    const dr = rank(a.tier) - rank(b.tier);
    if (dr !== 0) return dr;
    const ga = a.absGapPct ?? Number.POSITIVE_INFINITY;
    const gb = b.absGapPct ?? Number.POSITIVE_INFINITY;
    return ga - gb;
  });

  const closestOrder = rows.find((r) => r.markPrice !== null) ?? null;

  return {
    totalOrders: rows.length,
    pricedOrders,
    nearCount,
    crossedCount,
    noMarkCount,
    oldestAgeMs,
    closestOrder,
    rows,
  };
}

export function formatRestingAge(ageMs: number | null): string {
  if (ageMs === null || !Number.isFinite(ageMs) || ageMs < 0) return "—";
  if (ageMs < 60_000) return "<1m";
  if (ageMs < 3_600_000) return `${Math.floor(ageMs / 60_000)}m`;
  if (ageMs < 86_400_000) return `${(ageMs / 3_600_000).toFixed(1)}h`;
  return `${(ageMs / 86_400_000).toFixed(1)}d`;
}
