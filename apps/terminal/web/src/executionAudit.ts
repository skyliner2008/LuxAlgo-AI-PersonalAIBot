export const DEFAULT_TAKER_FEE_RATE = 0.0004;

export interface AuditTradeLike {
  status: string;
  quantity: number;
  avgEntry: number;
  avgExit?: number;
  netPnl: number;
  executionCount?: number;
}

export interface ExecutionAuditInput {
  trades: ReadonlyArray<AuditTradeLike>;
  grossPnl: number;
  netPnl: number;
  fees: number;
  startingEquity?: number;
  currentEquity?: number;
  expectedFeeRate?: number;
}

export type ExecutionEfficiencyTier = "optimal" | "moderate" | "high_drag" | "negative_gross" | "no_data";

export interface ExecutionAuditResult {
  closedTradesCount: number;
  totalFills: number;
  totalVolumeNotional: number;
  avgFillNotional: number;
  avgTradeNotional: number;
  totalFees: number;
  grossPnl: number;
  netPnl: number;
  feeDragPct: number | null;
  feeDragInfinite: boolean;
  effectiveFeeBps: number;
  expectedFeeBps: number;
  netEfficiencyPct: number | null;
  equityReturnPct: number;
  tier: ExecutionEfficiencyTier;
}

function safeNum(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function computeExecutionAudit(input: ExecutionAuditInput): ExecutionAuditResult {
  const expectedRate =
    typeof input.expectedFeeRate === "number" && Number.isFinite(input.expectedFeeRate) && input.expectedFeeRate >= 0
      ? input.expectedFeeRate
      : DEFAULT_TAKER_FEE_RATE;
  const expectedFeeBps = expectedRate * 10_000;

  let closedTradesCount = 0;
  let totalFills = 0;
  let totalVolumeNotional = 0;
  let totalEntryNotional = 0;

  for (const t of input.trades) {
    if (!t || t.status === "open") continue;
    const qty = Math.abs(safeNum(t.quantity));
    const entry = safeNum(t.avgEntry);
    if (qty <= 0 || entry <= 0) continue;
    const exit = safeNum(t.avgExit) > 0 ? safeNum(t.avgExit) : entry;
    const entryNotional = qty * entry;
    const exitNotional = qty * exit;
    const fills =
      typeof t.executionCount === "number" && Number.isFinite(t.executionCount) && t.executionCount >= 1
        ? Math.round(t.executionCount)
        : 2;

    closedTradesCount++;
    totalFills += fills;
    totalEntryNotional += entryNotional;
    totalVolumeNotional += entryNotional + exitNotional;
  }

  const totalFees = Math.max(0, safeNum(input.fees));
  const grossPnl = safeNum(input.grossPnl);
  const netPnl = safeNum(input.netPnl);
  const avgFillNotional = totalFills > 0 ? totalVolumeNotional / totalFills : 0;
  const avgTradeNotional = closedTradesCount > 0 ? totalEntryNotional / closedTradesCount : 0;
  const effectiveFeeBps = totalVolumeNotional > 0 ? (totalFees / totalVolumeNotional) * 10_000 : 0;

  let feeDragPct: number | null = 0;
  let feeDragInfinite = false;
  if (Math.abs(grossPnl) > 1e-6) {
    feeDragPct = Math.min(999, (totalFees / Math.abs(grossPnl)) * 100);
  } else if (totalFees > 0) {
    feeDragPct = null;
    feeDragInfinite = true;
  }

  const netEfficiencyPct =
    grossPnl > 1e-6 ? Math.max(-100, Math.min(100, (netPnl / grossPnl) * 100)) : null;

  const startEq = safeNum(input.startingEquity);
  const currEq = safeNum(input.currentEquity);
  const equityReturnPct = startEq > 0 && currEq > 0 ? ((currEq - startEq) / startEq) * 100 : 0;

  let tier: ExecutionEfficiencyTier;
  if (closedTradesCount === 0) {
    tier = "no_data";
  } else if (grossPnl <= 1e-6) {
    tier = "negative_gross";
  } else if (feeDragPct !== null && feeDragPct <= 15) {
    tier = "optimal";
  } else if (feeDragPct !== null && feeDragPct <= 35) {
    tier = "moderate";
  } else {
    tier = "high_drag";
  }

  return {
    closedTradesCount,
    totalFills,
    totalVolumeNotional,
    avgFillNotional,
    avgTradeNotional,
    totalFees,
    grossPnl,
    netPnl,
    feeDragPct,
    feeDragInfinite,
    effectiveFeeBps,
    expectedFeeBps,
    netEfficiencyPct,
    equityReturnPct,
    tier,
  };
}
