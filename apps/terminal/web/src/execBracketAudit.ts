import { classifyWorkingOrderKind } from "./ordersFilter.js";
import { symbolsMatchChart } from "./positionLines.js";
import type { OrderView, PositionView } from "./types.js";

export type BracketCoverageStatus = "complete" | "tp_only" | "sl_only" | "none";

export interface PositionBracketAuditRow {
  symbol: string;
  hasTp: boolean;
  hasSl: boolean;
  tpCount: number;
  slCount: number;
  status: BracketCoverageStatus;
}

export interface ExecBracketAuditSummary {
  orphanedOrders: OrderView[];
  orphanedCount: number;
  positionAudits: PositionBracketAuditRow[];
  completeCount: number;
  tpOnlyCount: number;
  slOnlyCount: number;
  unbracketedCount: number;
  hasIssues: boolean;
}

const NON_WORKING_STATUSES = new Set([
  "filled",
  "canceled",
  "cancelled",
  "rejected",
  "expired",
  "replaced",
  "done",
]);

function isWorkingOrder(ord: OrderView): boolean {
  const status = (ord.status ?? "").trim().toLowerCase();
  return !status || !NON_WORKING_STATUSES.has(status);
}

/**
 * Audits open positions and working OCO bracket legs (`:tp` / `:sl`) to flag:
 *  - orphaned `:tp`/`:sl` legs with no matching live non-dust position
 *  - partial TP-only, SL-only, or completely unbracketed open positions
 * Standalone limit/stop entry orders are excluded from orphan detection.
 */
export function auditExecutionBrackets(
  positions: readonly PositionView[],
  openOrders: readonly OrderView[],
): ExecBracketAuditSummary {
  const livePositions = positions.filter(
    (pos) => Number.isFinite(pos.quantity) && Math.abs(pos.quantity) > 1e-6,
  );
  const workingLegs = openOrders.filter((ord) => {
    if (!isWorkingOrder(ord)) return false;
    const kind = classifyWorkingOrderKind(ord);
    return kind === "tp" || kind === "sl";
  });

  const orphanedOrders: OrderView[] = [];
  for (const leg of workingLegs) {
    const matched = livePositions.some((pos) => symbolsMatchChart(pos.symbol, leg.symbol));
    if (!matched) {
      orphanedOrders.push(leg);
    }
  }

  const seenSymbols = new Set<string>();
  const positionAudits: PositionBracketAuditRow[] = [];
  let completeCount = 0;
  let tpOnlyCount = 0;
  let slOnlyCount = 0;
  let unbracketedCount = 0;

  for (const pos of livePositions) {
    const key = pos.symbol.trim().toUpperCase();
    if (!key || seenSymbols.has(key)) continue;
    seenSymbols.add(key);

    let tpCount = 0;
    let slCount = 0;
    for (const leg of workingLegs) {
      if (!symbolsMatchChart(pos.symbol, leg.symbol)) continue;
      const kind = classifyWorkingOrderKind(leg);
      if (kind === "tp") tpCount += 1;
      else if (kind === "sl") slCount += 1;
    }

    const hasTp = tpCount > 0;
    const hasSl = slCount > 0;
    const status: BracketCoverageStatus =
      hasTp && hasSl ? "complete" : hasTp ? "tp_only" : hasSl ? "sl_only" : "none";

    if (status === "complete") completeCount += 1;
    else if (status === "tp_only") tpOnlyCount += 1;
    else if (status === "sl_only") slOnlyCount += 1;
    else unbracketedCount += 1;

    positionAudits.push({
      symbol: pos.symbol,
      hasTp,
      hasSl,
      tpCount,
      slCount,
      status,
    });
  }

  return {
    orphanedOrders,
    orphanedCount: orphanedOrders.length,
    positionAudits,
    completeCount,
    tpOnlyCount,
    slOnlyCount,
    unbracketedCount,
    hasIssues:
      orphanedOrders.length > 0 ||
      tpOnlyCount > 0 ||
      slOnlyCount > 0 ||
      unbracketedCount > 0,
  };
}
