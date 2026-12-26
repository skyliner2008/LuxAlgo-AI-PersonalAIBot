export type PositionAgeBucket = "intraday" | "overnight" | "multi_day" | "unknown";
export type PositionAgeTier = "aged" | "carry" | "fresh" | "unknown" | "no_positions";

export const MS_PER_DAY = 86_400_000;
export const OVERNIGHT_MIN_MS = MS_PER_DAY;
export const MULTI_DAY_MIN_MS = 3 * MS_PER_DAY;

export interface PositionAgePositionLike {
  symbol: string;
  quantity: number;
  marketValue: number;
  openedAt?: string | number | null;
}

export interface PositionAgeOrderLike {
  symbol: string;
  side: "buy" | "sell";
  status: string;
  filledQuantity?: number | null;
  submittedAt?: string | null;
}

export interface PositionAgeBucketRow {
  bucket: PositionAgeBucket;
  count: number;
  notionalUsd: number;
}

export interface PositionAgeSummary {
  totalPositions: number;
  knownCount: number;
  unknownCount: number;
  totalNotionalUsd: number;
  overnightCarryNotionalUsd: number;
  overnightSharePct: number;
  buckets: PositionAgeBucketRow[];
  oldestSymbol: string | null;
  oldestAgeMs: number | null;
  oldestBucket: PositionAgeBucket | null;
  tier: PositionAgeTier;
}

function parseTsMs(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function isFilledOrder(order: PositionAgeOrderLike): boolean {
  const status = order.status.toLowerCase();
  const filledQty = typeof order.filledQuantity === "number" ? order.filledQuantity : 0;
  return (status.includes("fill") || filledQty > 0) && Number.isFinite(filledQty);
}

function classifyAge(ageMs: number | null): PositionAgeBucket {
  if (ageMs === null || !Number.isFinite(ageMs) || ageMs < 0) return "unknown";
  if (ageMs >= MULTI_DAY_MIN_MS) return "multi_day";
  if (ageMs >= OVERNIGHT_MIN_MS) return "overnight";
  return "intraday";
}

function resolveOpenedAtFromOrders(
  symbolUpper: string,
  positionQty: number,
  filledBySymbol: Map<string, Array<{ side: "buy" | "sell"; qty: number; ts: number }>>,
): number | null {
  const orders = filledBySymbol.get(symbolUpper);
  if (!orders || orders.length === 0) return null;

  const entrySide: "buy" | "sell" = positionQty > 0 ? "buy" : "sell";
  let remaining = Math.abs(positionQty);
  let anchorTs: number | null = null;

  for (const ord of orders) {
    if (ord.side === entrySide) {
      anchorTs = ord.ts;
      remaining -= ord.qty > 0 ? ord.qty : 0;
      if (remaining <= 1e-9) break;
    } else if (anchorTs !== null) {
      // Hit an earlier reduction/flip before the remaining entry fills.
      break;
    }
  }
  return anchorTs;
}

/**
 * Pure TS open-position holding-age & overnight carry exposure evaluator for
 * `ExecutionTab`. Uses `pos.openedAt` when provided, otherwise walks filled
 * same-side orders newest-to-oldest from `recentOrders` without mutating state.
 */
export function computeExecPositionAges(
  positions: readonly PositionAgePositionLike[] | null | undefined,
  recentOrders: readonly PositionAgeOrderLike[] | null | undefined,
  nowMs: number = Date.now(),
): PositionAgeSummary {
  const active = (Array.isArray(positions) ? positions : []).filter(
    (p) =>
      p &&
      typeof p.symbol === "string" &&
      p.symbol.trim().length > 0 &&
      Number.isFinite(p.quantity) &&
      Math.abs(p.quantity) > 1e-12,
  );

  const emptyBuckets = (): PositionAgeBucketRow[] => [
    { bucket: "intraday", count: 0, notionalUsd: 0 },
    { bucket: "overnight", count: 0, notionalUsd: 0 },
    { bucket: "multi_day", count: 0, notionalUsd: 0 },
    { bucket: "unknown", count: 0, notionalUsd: 0 },
  ];

  if (active.length === 0) {
    return {
      totalPositions: 0,
      knownCount: 0,
      unknownCount: 0,
      totalNotionalUsd: 0,
      overnightCarryNotionalUsd: 0,
      overnightSharePct: 0,
      buckets: emptyBuckets(),
      oldestSymbol: null,
      oldestAgeMs: null,
      oldestBucket: null,
      tier: "no_positions",
    };
  }

  const filledBySymbol = new Map<
    string,
    Array<{ side: "buy" | "sell"; qty: number; ts: number }>
  >();
  for (const ord of Array.isArray(recentOrders) ? recentOrders : []) {
    if (!ord || !isFilledOrder(ord)) continue;
    const ts = parseTsMs(ord.submittedAt);
    if (ts === null) continue;
    const sym = ord.symbol.trim().toUpperCase();
    if (!sym) continue;
    const list = filledBySymbol.get(sym) ?? [];
    list.push({
      side: ord.side,
      qty: typeof ord.filledQuantity === "number" && ord.filledQuantity > 0 ? ord.filledQuantity : 0,
      ts,
    });
    filledBySymbol.set(sym, list);
  }
  for (const list of filledBySymbol.values()) {
    list.sort((a, b) => b.ts - a.ts);
  }

  const bucketMap = new Map<PositionAgeBucket, PositionAgeBucketRow>([
    ["intraday", { bucket: "intraday", count: 0, notionalUsd: 0 }],
    ["overnight", { bucket: "overnight", count: 0, notionalUsd: 0 }],
    ["multi_day", { bucket: "multi_day", count: 0, notionalUsd: 0 }],
    ["unknown", { bucket: "unknown", count: 0, notionalUsd: 0 }],
  ]);

  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  let knownCount = 0;
  let unknownCount = 0;
  let totalNotionalUsd = 0;
  let overnightCarryNotionalUsd = 0;
  let oldestSymbol: string | null = null;
  let oldestAgeMs: number | null = null;
  let oldestBucket: PositionAgeBucket | null = null;

  for (const pos of active) {
    const sym = pos.symbol.trim().toUpperCase();
    const notional = Number.isFinite(pos.marketValue) ? Math.abs(pos.marketValue) : 0;
    totalNotionalUsd += notional;

    const explicitTs = parseTsMs(pos.openedAt);
    const openedTs =
      explicitTs !== null ? explicitTs : resolveOpenedAtFromOrders(sym, pos.quantity, filledBySymbol);
    const ageMs = openedTs !== null ? Math.max(0, safeNow - openedTs) : null;
    const bucket = classifyAge(ageMs);

    const row = bucketMap.get(bucket)!;
    row.count += 1;
    row.notionalUsd += notional;

    if (bucket === "unknown") {
      unknownCount += 1;
    } else {
      knownCount += 1;
      if (bucket === "overnight" || bucket === "multi_day") {
        overnightCarryNotionalUsd += notional;
      }
      if (ageMs !== null && (oldestAgeMs === null || ageMs > oldestAgeMs)) {
        oldestAgeMs = ageMs;
        oldestSymbol = sym;
        oldestBucket = bucket;
      }
    }
  }

  const overnightSharePct =
    totalNotionalUsd > 0 ? (overnightCarryNotionalUsd / totalNotionalUsd) * 100 : 0;
  const multiDayCount = bucketMap.get("multi_day")!.count;
  const overnightCount = bucketMap.get("overnight")!.count;

  let tier: PositionAgeTier;
  if (knownCount === 0) {
    tier = "unknown";
  } else if (multiDayCount > 0 || overnightSharePct >= 60) {
    tier = "aged";
  } else if (overnightCount > 0 || overnightSharePct >= 25) {
    tier = "carry";
  } else {
    tier = "fresh";
  }

  return {
    totalPositions: active.length,
    knownCount,
    unknownCount,
    totalNotionalUsd,
    overnightCarryNotionalUsd,
    overnightSharePct,
    buckets: [
      bucketMap.get("intraday")!,
      bucketMap.get("overnight")!,
      bucketMap.get("multi_day")!,
      bucketMap.get("unknown")!,
    ],
    oldestSymbol,
    oldestAgeMs,
    oldestBucket,
    tier,
  };
}
