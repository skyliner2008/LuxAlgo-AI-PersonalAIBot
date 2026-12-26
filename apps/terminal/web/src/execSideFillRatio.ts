export type SideImbalanceTier = "buy_skew" | "sell_skew" | "balanced" | "empty";

export const SIDE_SKEW_MIN_PCT = 70;
export const SIDE_FILL_GAP_WARN_PP = 25;

export interface SideFillOrderLike {
  side?: string | null;
  status?: string | null;
  filledQuantity?: number | null;
}

export interface OrderSideFillStats {
  side: "buy" | "sell";
  total: number;
  filled: number;
  canceled: number;
  rejected: number;
  working: number;
  fillRatePct: number;
}

export interface ExecSideFillRatioSummary {
  totalOrders: number;
  skippedOrders: number;
  buy: OrderSideFillStats;
  sell: OrderSideFillStats;
  buySharePct: number;
  sellSharePct: number;
  overallFillRatePct: number;
  fillRateDiffPp: number | null;
  fillGapAlert: boolean;
  imbalanceTier: SideImbalanceTier;
}

function emptySide(side: "buy" | "sell"): OrderSideFillStats {
  return {
    side,
    total: 0,
    filled: 0,
    canceled: 0,
    rejected: 0,
    working: 0,
    fillRatePct: 0,
  };
}

function finalizeSide(stats: OrderSideFillStats): OrderSideFillStats {
  const terminal = stats.filled + stats.canceled + stats.rejected;
  const fillRatePct =
    terminal > 0
      ? (stats.filled / terminal) * 100
      : stats.total > 0
        ? (stats.filled / stats.total) * 100
        : 0;
  return { ...stats, fillRatePct };
}

/**
 * Pure TS order-side imbalance & fill-ratio audit across `recentOrders` for
 * `ExecutionTab`. Compares buy vs sell volume, filled/canceled/rejected outcomes,
 * and flags asymmetric fill-rate gaps (`>=25pp`).
 */
export function computeExecSideFillRatio(
  orders: readonly SideFillOrderLike[] | null | undefined,
): ExecSideFillRatioSummary {
  const safeOrders = Array.isArray(orders) ? orders : [];
  const buy = emptySide("buy");
  const sell = emptySide("sell");
  let skippedOrders = 0;

  for (const ord of safeOrders) {
    if (!ord) {
      skippedOrders += 1;
      continue;
    }
    const sideRaw = typeof ord.side === "string" ? ord.side.trim().toLowerCase() : "";
    const target = sideRaw === "buy" ? buy : sideRaw === "sell" ? sell : null;
    if (!target) {
      skippedOrders += 1;
      continue;
    }

    const status = typeof ord.status === "string" ? ord.status.trim().toLowerCase() : "";
    const filledQty =
      typeof ord.filledQuantity === "number" && Number.isFinite(ord.filledQuantity)
        ? ord.filledQuantity
        : 0;

    target.total += 1;
    if (status.includes("reject")) {
      target.rejected += 1;
    } else if (status.includes("cancel") || status.includes("expire")) {
      target.canceled += 1;
    } else if (status.includes("fill") || filledQty > 0) {
      target.filled += 1;
    } else {
      target.working += 1;
    }
  }

  const buyDone = finalizeSide(buy);
  const sellDone = finalizeSide(sell);
  const totalOrders = buyDone.total + sellDone.total;

  if (totalOrders === 0) {
    return {
      totalOrders: 0,
      skippedOrders,
      buy: buyDone,
      sell: sellDone,
      buySharePct: 0,
      sellSharePct: 0,
      overallFillRatePct: 0,
      fillRateDiffPp: null,
      fillGapAlert: false,
      imbalanceTier: "empty",
    };
  }

  const buySharePct = (buyDone.total / totalOrders) * 100;
  const sellSharePct = (sellDone.total / totalOrders) * 100;
  const totalFilled = buyDone.filled + sellDone.filled;
  const totalTerminal =
    totalFilled +
    buyDone.canceled +
    sellDone.canceled +
    buyDone.rejected +
    sellDone.rejected;
  const overallFillRatePct =
    totalTerminal > 0 ? (totalFilled / totalTerminal) * 100 : (totalFilled / totalOrders) * 100;

  const buyTerminal = buyDone.filled + buyDone.canceled + buyDone.rejected;
  const sellTerminal = sellDone.filled + sellDone.canceled + sellDone.rejected;
  const fillRateDiffPp =
    buyTerminal > 0 && sellTerminal > 0 ? buyDone.fillRatePct - sellDone.fillRatePct : null;
  const fillGapAlert =
    fillRateDiffPp !== null && Math.abs(fillRateDiffPp) >= SIDE_FILL_GAP_WARN_PP;

  const imbalanceTier: SideImbalanceTier =
    totalOrders >= 2 && buySharePct >= SIDE_SKEW_MIN_PCT
      ? "buy_skew"
      : totalOrders >= 2 && sellSharePct >= SIDE_SKEW_MIN_PCT
        ? "sell_skew"
        : "balanced";

  return {
    totalOrders,
    skippedOrders,
    buy: buyDone,
    sell: sellDone,
    buySharePct,
    sellSharePct,
    overallFillRatePct,
    fillRateDiffPp,
    fillGapAlert,
    imbalanceTier,
  };
}
