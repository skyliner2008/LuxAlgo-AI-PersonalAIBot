/**
 * Tail Optional Pre-Stage Guard Runner (`1v..1z`: Drawdown-Velocity through Order-Book Imbalance).
 * Extracted from `order-admission-late-prestages.ts` (Wave 97, Cycle 549) — strict acyclic DAG.
 */
import {
  evaluateDrawdownVelocityGuard,
  type DrawdownVelocityBand,
  type DrawdownVelocityInput,
} from "./drawdown-velocity-guard.js";
import {
  evaluateSessionLiquidityGuard,
  type SessionLiquidityBand,
  type SessionLiquidityInput,
} from "./session-liquidity-guard.js";
import {
  evaluateBasisDeviationGuard,
  type BasisDeviationBand,
  type BasisDeviationInput,
} from "./basis-deviation-guard.js";
import {
  evaluateFundingCarryGuard,
  type FundingCarryBand,
  type FundingCarryInput,
} from "./funding-carry-guard.js";
import {
  evaluateOrderBookImbalanceGuard,
  type OrderBookImbalanceBand,
  type OrderBookImbalanceInput,
} from "./orderbook-imbalance-guard.js";
import {
  evaluateGapShockGuard,
  type GapShockBand,
  type GapShockInput,
} from "./gap-shock-guard.js";
import {
  evaluateQuoteStalenessGuard,
  type QuoteStalenessBand,
  type QuoteStalenessInput,
} from "./quote-staleness-guard.js";
import {
  evaluateFillLatencyGuard,
  type FillLatencyBand,
  type FillLatencyInput,
} from "./fill-latency-guard.js";

export type TailPreStageName =
  | "DRAWDOWN_VELOCITY"
  | "SESSION_LIQUIDITY"
  | "BASIS_DEVIATION"
  | "FUNDING_CARRY"
  | "ORDERBOOK_IMBALANCE"
  | "GAP_SHOCK"
  | "QUOTE_STALENESS"
  | "FILL_LATENCY";

export interface TailPreStageInput {
  side: "long" | "short";
  nowMs: number;
  drawdownVelocity?: Omit<DrawdownVelocityInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  sessionLiquidity?: Omit<SessionLiquidityInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  basisDeviation?: Omit<BasisDeviationInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  fundingCarry?: Omit<FundingCarryInput, "side" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  orderBookImbalance?: Omit<OrderBookImbalanceInput, "side" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  gapShock?: Omit<GapShockInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  quoteStaleness?: Omit<QuoteStalenessInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  fillLatency?: Omit<FillLatencyInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
}

export interface TailPreStageBands {
  drawdownVelocityBand: DrawdownVelocityBand | null;
  sessionLiquidityBand: SessionLiquidityBand | null;
  basisDeviationBand: BasisDeviationBand | null;
  fundingCarryBand: FundingCarryBand | null;
  orderBookImbalanceBand: OrderBookImbalanceBand | null;
  gapShockBand: GapShockBand | null;
  quoteStalenessBand: QuoteStalenessBand | null;
  fillLatencyBand: FillLatencyBand | null;
}

export interface TailPreStageOutcome {
  rejectedStage: TailPreStageName | null;
  reason: string | null;
  combinedMultiplier: number;
  anySupplied: boolean;
  anyExempted: boolean;
  bands: TailPreStageBands;
}

export function evaluateTailPreStages(
  input: TailPreStageInput,
  evaluated: TailPreStageName[],
  reduceOnly: boolean,
  isStopExit: boolean,
): TailPreStageOutcome {
  let drawdownVelocityBand: DrawdownVelocityBand | null = null;
  let drawdownVelocityMult = 1;
  let drawdownVelocityExempted = false;
  let sessionLiquidityBand: SessionLiquidityBand | null = null;
  let sessionLiquidityMult = 1;
  let sessionLiquidityExempted = false;
  let basisDeviationBand: BasisDeviationBand | null = null;
  let basisDeviationMult = 1;
  let basisDeviationExempted = false;
  let fundingCarryBand: FundingCarryBand | null = null;
  let fundingCarryMult = 1;
  let fundingCarryExempted = false;
  let orderBookImbalanceBand: OrderBookImbalanceBand | null = null;
  let orderBookImbalanceMult = 1;
  let orderBookImbalanceExempted = false;
  let gapShockBand: GapShockBand | null = null;
  let gapShockMult = 1;
  let gapShockExempted = false;
  let quoteStalenessBand: QuoteStalenessBand | null = null;
  let quoteStalenessMult = 1;
  let quoteStalenessExempted = false;
  let fillLatencyBand: FillLatencyBand | null = null;
  let fillLatencyMult = 1;
  let fillLatencyExempted = false;

  const makeOutcome = (rejectedStage: TailPreStageName | null, reason: string | null): TailPreStageOutcome => ({
    rejectedStage,
    reason,
    combinedMultiplier:
      drawdownVelocityMult *
      sessionLiquidityMult *
      basisDeviationMult *
      fundingCarryMult *
      orderBookImbalanceMult *
      gapShockMult *
      quoteStalenessMult *
      fillLatencyMult,
    anySupplied:
      Boolean(input.drawdownVelocity) ||
      Boolean(input.sessionLiquidity) ||
      Boolean(input.basisDeviation) ||
      Boolean(input.fundingCarry) ||
      Boolean(input.orderBookImbalance) ||
      Boolean(input.gapShock) ||
      Boolean(input.quoteStaleness) ||
      Boolean(input.fillLatency),
    anyExempted:
      drawdownVelocityExempted ||
      sessionLiquidityExempted ||
      basisDeviationExempted ||
      fundingCarryExempted ||
      orderBookImbalanceExempted ||
      gapShockExempted ||
      quoteStalenessExempted ||
      fillLatencyExempted,
    bands: {
      drawdownVelocityBand,
      sessionLiquidityBand,
      basisDeviationBand,
      fundingCarryBand,
      orderBookImbalanceBand,
      gapShockBand,
      quoteStalenessBand,
      fillLatencyBand,
    },
  });

  const reject = (stage: TailPreStageName, reason: string | null): TailPreStageOutcome =>
    makeOutcome(stage, reason);

  // 1v. Intraday Drawdown-Velocity & Equity-Slope Shock Guard
  if (input.drawdownVelocity) {
    evaluated.push("DRAWDOWN_VELOCITY");
    const dvGuard = evaluateDrawdownVelocityGuard({
      ...input.drawdownVelocity,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    drawdownVelocityBand = dvGuard.band;
    drawdownVelocityMult = dvGuard.riskMultiplier;
    drawdownVelocityExempted = dvGuard.exemptedExit;
    if (!dvGuard.allowed) return reject("DRAWDOWN_VELOCITY", dvGuard.reason);
  }

  // 1w. Session-Liquidity & Off-Hours Rollover Guard
  if (input.sessionLiquidity) {
    evaluated.push("SESSION_LIQUIDITY");
    const slGuard = evaluateSessionLiquidityGuard({
      ...input.sessionLiquidity,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    sessionLiquidityBand = slGuard.band;
    sessionLiquidityMult = slGuard.riskMultiplier;
    sessionLiquidityExempted = slGuard.exemptedExit;
    if (!slGuard.allowed) return reject("SESSION_LIQUIDITY", slGuard.reason);
  }

  // 1x. Basis-Deviation & Mark-vs-Last Dislocation Guard
  if (input.basisDeviation) {
    evaluated.push("BASIS_DEVIATION");
    const bdGuard = evaluateBasisDeviationGuard({
      ...input.basisDeviation,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    basisDeviationBand = bdGuard.band;
    basisDeviationMult = bdGuard.riskMultiplier;
    basisDeviationExempted = bdGuard.exemptedExit;
    if (!bdGuard.allowed) return reject("BASIS_DEVIATION", bdGuard.reason);
  }

  // 1y. Funding-Rate Carry & Borrow-Cost Guard
  if (input.fundingCarry) {
    evaluated.push("FUNDING_CARRY");
    const fcGuard = evaluateFundingCarryGuard({
      ...input.fundingCarry,
      side: input.side,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    fundingCarryBand = fcGuard.band;
    fundingCarryMult = fcGuard.riskMultiplier;
    fundingCarryExempted = fcGuard.exemptedExit;
    if (!fcGuard.allowed) return reject("FUNDING_CARRY", fcGuard.reason);
  }

  // 1z. Order-Book Depth & Bid/Ask Imbalance Guard
  if (input.orderBookImbalance) {
    evaluated.push("ORDERBOOK_IMBALANCE");
    const obGuard = evaluateOrderBookImbalanceGuard({
      ...input.orderBookImbalance,
      side: input.side,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    orderBookImbalanceBand = obGuard.band;
    orderBookImbalanceMult = obGuard.riskMultiplier;
    orderBookImbalanceExempted = obGuard.exemptedExit;
    if (!obGuard.allowed) return reject("ORDERBOOK_IMBALANCE", obGuard.reason);
  }

  // 1aa. Liquidity-Gap & Price-Jump Shock Guard
  if (input.gapShock) {
    evaluated.push("GAP_SHOCK");
    const gsGuard = evaluateGapShockGuard({
      ...input.gapShock,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    gapShockBand = gsGuard.band;
    gapShockMult = gsGuard.riskMultiplier;
    gapShockExempted = gsGuard.exemptedExit;
    if (!gsGuard.allowed) return reject("GAP_SHOCK", gsGuard.reason);
  }

  // 1ab. Cross-Venue Quote-Staleness & Drift Guard
  if (input.quoteStaleness) {
    evaluated.push("QUOTE_STALENESS");
    const qsGuard = evaluateQuoteStalenessGuard({
      ...input.quoteStaleness,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    quoteStalenessBand = qsGuard.band;
    quoteStalenessMult = qsGuard.riskMultiplier;
    quoteStalenessExempted = qsGuard.exemptedExit;
    if (!qsGuard.allowed) return reject("QUOTE_STALENESS", qsGuard.reason);
  }

  // 1ac. Fill-Latency & Execution-Slippage Anomaly Guard
  if (input.fillLatency) {
    evaluated.push("FILL_LATENCY");
    const flGuard = evaluateFillLatencyGuard({
      ...input.fillLatency,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    fillLatencyBand = flGuard.band;
    fillLatencyMult = flGuard.riskMultiplier;
    fillLatencyExempted = flGuard.exemptedExit;
    if (!flGuard.allowed) return reject("FILL_LATENCY", flGuard.reason);
  }

  return makeOutcome(null, null);
}
