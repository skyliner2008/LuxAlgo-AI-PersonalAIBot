/**
 * Late Optional Pre-Stage Guard Runner (`1l..1s`: Margin-Buffer through Volume-Participation).
 * Extracted from `order-admission-prestages.ts` (Wave 89, Cycle 508) — strict acyclic DAG.
 */

import {
  evaluateAtrShockGuard,
  type AtrShockBand,
  type AtrShockInput,
} from "./atr-shock-guard.js";
import {
  evaluateDirectionalBetaGuard,
  type DirectionalBetaBand,
  type DirectionalBetaInput,
} from "./directional-beta-guard.js";
import {
  evaluateMarginBufferGuard,
  type MarginBufferBand,
  type MarginBufferInput,
} from "./margin-buffer-guard.js";
import {
  evaluateOrderChurnGuard,
  type OrderChurnBand,
  type OrderChurnInput,
} from "./order-churn-guard.js";
import {
  evaluatePositionHoldGuard,
  type PositionHoldBand,
  type PositionHoldInput,
} from "./position-hold-guard.js";
import {
  evaluateProfitLockGuard,
  type ProfitLockBand,
  type ProfitLockInput,
} from "./profit-lock-guard.js";
import {
  evaluateSignalFreshnessGuard,
  type SignalFreshnessBand,
  type SignalFreshnessInput,
} from "./signal-freshness-guard.js";
import {
  evaluateVolumeParticipationGuard,
  type VolumeParticipationBand,
  type VolumeParticipationInput,
} from "./volume-participation-guard.js";
import {
  evaluateSectorClusterGuard,
  type SectorClusterBand,
  type SectorClusterInput,
} from "./sector-cluster-guard.js";
import {
  evaluateTailCvarGuard,
  type TailCvarBand,
  type TailCvarInput,
} from "./tail-cvar-guard.js";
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

export type LatePreStageName =
  | "MARGIN_BUFFER"
  | "SIGNAL_FRESHNESS"
  | "PROFIT_LOCK"
  | "ORDER_CHURN"
  | "POSITION_HOLD"
  | "ATR_SHOCK"
  | "DIRECTIONAL_BETA"
  | "VOLUME_PARTICIPATION"
  | "SECTOR_CLUSTER"
  | "TAIL_CVAR"
  | "DRAWDOWN_VELOCITY"
  | "SESSION_LIQUIDITY"
  | "BASIS_DEVIATION"
  | "FUNDING_CARRY"
  | "ORDERBOOK_IMBALANCE";

export interface LatePreStageInput {
  symbol: string;
  side: "long" | "short";
  entryPrice: number;
  stopLossPrice: number;
  proposedNotionalUsd: number;
  equity: number;
  dailyStartEquity: number;
  nowMs: number;
  marginBuffer?: Omit<MarginBufferInput, "equityUsd" | "entryPrice" | "stopLossPrice" | "side" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  signalFreshness?: Omit<SignalFreshnessInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  profitLock?: Omit<ProfitLockInput, "dailyStartEquity" | "currentEquity" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  orderChurn?: Omit<OrderChurnInput, "symbol" | "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  positionHold?: Omit<PositionHoldInput, "symbol" | "side" | "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  atrShock?: Omit<AtrShockInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  directionalBeta?: Omit<DirectionalBetaInput, "equity" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  volumeParticipation?: Omit<VolumeParticipationInput, "orderNotionalUsd" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  sectorCluster?: Omit<SectorClusterInput, "equity" | "candidateNotionalUsd" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  tailCvar?: Omit<TailCvarInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  drawdownVelocity?: Omit<DrawdownVelocityInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  sessionLiquidity?: Omit<SessionLiquidityInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  basisDeviation?: Omit<BasisDeviationInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  fundingCarry?: Omit<FundingCarryInput, "side" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  orderBookImbalance?: Omit<OrderBookImbalanceInput, "side" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
}

export interface LatePreStageBands {
  marginBufferBand: MarginBufferBand | null;
  signalFreshnessBand: SignalFreshnessBand | null;
  profitLockBand: ProfitLockBand | null;
  orderChurnBand: OrderChurnBand | null;
  positionHoldBand: PositionHoldBand | null;
  atrShockBand: AtrShockBand | null;
  directionalBetaBand: DirectionalBetaBand | null;
  volumeParticipationBand: VolumeParticipationBand | null;
  sectorClusterBand: SectorClusterBand | null;
  tailCvarBand: TailCvarBand | null;
  drawdownVelocityBand: DrawdownVelocityBand | null;
  sessionLiquidityBand: SessionLiquidityBand | null;
  basisDeviationBand: BasisDeviationBand | null;
  fundingCarryBand: FundingCarryBand | null;
  orderBookImbalanceBand: OrderBookImbalanceBand | null;
}

export interface LatePreStageOutcome {
  rejectedStage: LatePreStageName | null;
  reason: string | null;
  combinedMultiplier: number;
  anySupplied: boolean;
  anyExempted: boolean;
  bands: LatePreStageBands;
}

export function evaluateLatePreStages(
  input: LatePreStageInput,
  evaluated: LatePreStageName[],
  reduceOnly: boolean,
  isStopExit: boolean,
): LatePreStageOutcome {
  let marginBufferBand: MarginBufferBand | null = null;
  let marginBufferMult = 1;
  let marginBufferExempted = false;
  let signalFreshnessBand: SignalFreshnessBand | null = null;
  let signalFreshnessMult = 1;
  let signalFreshnessExempted = false;
  let profitLockBand: ProfitLockBand | null = null;
  let profitLockMult = 1;
  let profitLockExempted = false;
  let orderChurnBand: OrderChurnBand | null = null;
  let orderChurnMult = 1;
  let orderChurnExempted = false;
  let positionHoldBand: PositionHoldBand | null = null;
  let positionHoldMult = 1;
  let positionHoldExempted = false;
  let atrShockBand: AtrShockBand | null = null;
  let atrShockMult = 1;
  let atrShockExempted = false;
  let directionalBetaBand: DirectionalBetaBand | null = null;
  let directionalBetaMult = 1;
  let directionalBetaExempted = false;
  let volumeParticipationBand: VolumeParticipationBand | null = null;
  let volumeParticipationMult = 1;
  let volumeParticipationExempted = false;
  let sectorClusterBand: SectorClusterBand | null = null;
  let sectorClusterMult = 1;
  let sectorClusterExempted = false;
  let tailCvarBand: TailCvarBand | null = null;
  let tailCvarMult = 1;
  let tailCvarExempted = false;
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

  const makeOutcome = (rejectedStage: LatePreStageName | null, reason: string | null): LatePreStageOutcome => ({
    rejectedStage,
    reason,
    combinedMultiplier:
      marginBufferMult *
      signalFreshnessMult *
      profitLockMult *
      orderChurnMult *
      positionHoldMult *
      atrShockMult *
      directionalBetaMult *
      volumeParticipationMult *
      sectorClusterMult *
      tailCvarMult *
      drawdownVelocityMult *
      sessionLiquidityMult *
      basisDeviationMult *
      fundingCarryMult *
      orderBookImbalanceMult,
    anySupplied:
      Boolean(input.marginBuffer) ||
      Boolean(input.signalFreshness) ||
      Boolean(input.profitLock) ||
      Boolean(input.orderChurn) ||
      Boolean(input.positionHold) ||
      Boolean(input.atrShock) ||
      Boolean(input.directionalBeta) ||
      Boolean(input.volumeParticipation) ||
      Boolean(input.sectorCluster) ||
      Boolean(input.tailCvar) ||
      Boolean(input.drawdownVelocity) ||
      Boolean(input.sessionLiquidity) ||
      Boolean(input.basisDeviation) ||
      Boolean(input.fundingCarry) ||
      Boolean(input.orderBookImbalance),
    anyExempted:
      marginBufferExempted ||
      signalFreshnessExempted ||
      profitLockExempted ||
      orderChurnExempted ||
      positionHoldExempted ||
      atrShockExempted ||
      directionalBetaExempted ||
      volumeParticipationExempted ||
      sectorClusterExempted ||
      tailCvarExempted ||
      drawdownVelocityExempted ||
      sessionLiquidityExempted ||
      basisDeviationExempted ||
      fundingCarryExempted ||
      orderBookImbalanceExempted,
    bands: {
      marginBufferBand,
      signalFreshnessBand,
      profitLockBand,
      orderChurnBand,
      positionHoldBand,
      atrShockBand,
      directionalBetaBand,
      volumeParticipationBand,
      sectorClusterBand,
      tailCvarBand,
      drawdownVelocityBand,
      sessionLiquidityBand,
      basisDeviationBand,
      fundingCarryBand,
      orderBookImbalanceBand,
    },
  });

  const reject = (stage: LatePreStageName, reason: string | null): LatePreStageOutcome =>
    makeOutcome(stage, reason);

  // 1l. Margin-Utilization & Liquidation-Buffer Guard
  if (input.marginBuffer) {
    evaluated.push("MARGIN_BUFFER");
    const mbGuard = evaluateMarginBufferGuard({
      ...input.marginBuffer,
      equityUsd: input.equity,
      entryPrice: input.entryPrice,
      stopLossPrice: input.stopLossPrice,
      side: input.side,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    marginBufferBand = mbGuard.band;
    marginBufferMult = mbGuard.riskMultiplier;
    marginBufferExempted = mbGuard.exemptedExit;
    if (!mbGuard.allowed) return reject("MARGIN_BUFFER", mbGuard.reason);
  }

  // 1m. Signal-Freshness & Stale-TTL Decay Guard
  if (input.signalFreshness) {
    evaluated.push("SIGNAL_FRESHNESS");
    const sfGuard = evaluateSignalFreshnessGuard({
      ...input.signalFreshness,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    signalFreshnessBand = sfGuard.band;
    signalFreshnessMult = sfGuard.riskMultiplier;
    signalFreshnessExempted = sfGuard.exemptedExit;
    if (!sfGuard.allowed) return reject("SIGNAL_FRESHNESS", sfGuard.reason);
  }

  // 1n. Intraday Profit-Lock & Daily-Target Ratchet Guard
  if (input.profitLock) {
    evaluated.push("PROFIT_LOCK");
    const plGuard = evaluateProfitLockGuard({
      ...input.profitLock,
      dailyStartEquity: input.dailyStartEquity,
      currentEquity: input.equity,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    profitLockBand = plGuard.band;
    profitLockMult = plGuard.riskMultiplier;
    profitLockExempted = plGuard.exemptedExit;
    if (!plGuard.allowed) return reject("PROFIT_LOCK", plGuard.reason);
  }

  // 1o. Symbol-Churn & Overtrading-Frequency Guard
  if (input.orderChurn) {
    evaluated.push("ORDER_CHURN");
    const ocGuard = evaluateOrderChurnGuard({
      ...input.orderChurn,
      symbol: input.symbol,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    orderChurnBand = ocGuard.band;
    orderChurnMult = ocGuard.riskMultiplier;
    orderChurnExempted = ocGuard.exemptedExit;
    if (!ocGuard.allowed) return reject("ORDER_CHURN", ocGuard.reason);
  }

  // 1p. Max-Hold-Duration & Stale-Position Auto-Decay Guard
  if (input.positionHold) {
    evaluated.push("POSITION_HOLD");
    const phGuard = evaluatePositionHoldGuard({
      ...input.positionHold,
      symbol: input.symbol,
      side: input.side,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    positionHoldBand = phGuard.band;
    positionHoldMult = phGuard.riskMultiplier;
    positionHoldExempted = phGuard.exemptedExit;
    if (!phGuard.allowed) return reject("POSITION_HOLD", phGuard.reason);
  }

  // 1q. Intraday-Volatility Spike & ATR-Expansion Shock Guard
  if (input.atrShock) {
    evaluated.push("ATR_SHOCK");
    const atrGuard = evaluateAtrShockGuard({
      ...input.atrShock,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    atrShockBand = atrGuard.band;
    atrShockMult = atrGuard.riskMultiplier;
    atrShockExempted = atrGuard.exemptedExit;
    if (!atrGuard.allowed) return reject("ATR_SHOCK", atrGuard.reason);
  }

  // 1r. Exposure-Skew & Net-Directional Beta Cap Guard
  if (input.directionalBeta) {
    evaluated.push("DIRECTIONAL_BETA");
    const dbGuard = evaluateDirectionalBetaGuard({
      ...input.directionalBeta,
      equity: input.equity,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    directionalBetaBand = dbGuard.band;
    directionalBetaMult = dbGuard.riskMultiplier;
    directionalBetaExempted = dbGuard.exemptedExit;
    if (!dbGuard.allowed) return reject("DIRECTIONAL_BETA", dbGuard.reason);
  }

  // 1s. Liquidity-Depth & Volume-Participation Cap Guard
  if (input.volumeParticipation) {
    evaluated.push("VOLUME_PARTICIPATION");
    const vpGuard = evaluateVolumeParticipationGuard({
      ...input.volumeParticipation,
      orderNotionalUsd: input.proposedNotionalUsd,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    volumeParticipationBand = vpGuard.band;
    volumeParticipationMult = vpGuard.riskMultiplier;
    volumeParticipationExempted = vpGuard.exemptedExit;
    if (!vpGuard.allowed) return reject("VOLUME_PARTICIPATION", vpGuard.reason);
  }

  // 1t. Correlation-Cluster & Sector-Concentration Guard
  if (input.sectorCluster) {
    evaluated.push("SECTOR_CLUSTER");
    const scGuard = evaluateSectorClusterGuard({
      ...input.sectorCluster,
      equity: input.equity,
      candidateNotionalUsd: input.proposedNotionalUsd,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    sectorClusterBand = scGuard.band;
    sectorClusterMult = scGuard.riskMultiplier;
    sectorClusterExempted = scGuard.exemptedExit;
    if (!scGuard.allowed) return reject("SECTOR_CLUSTER", scGuard.reason);
  }

  // 1u. Tail-Risk CVaR / Expected-Shortfall Sizing Guard
  if (input.tailCvar) {
    evaluated.push("TAIL_CVAR");
    const tcGuard = evaluateTailCvarGuard({
      ...input.tailCvar,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    tailCvarBand = tcGuard.band;
    tailCvarMult = tcGuard.riskMultiplier;
    tailCvarExempted = tcGuard.exemptedExit;
    if (!tcGuard.allowed) return reject("TAIL_CVAR", tcGuard.reason);
  }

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

  return makeOutcome(null, null);
}
