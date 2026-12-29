/**
 * Optional Pre-Stage Guard Runner (`1b..1m`: Macro-Event Blackout through Signal-Freshness).
 * Extracted from `order-admission.ts` — strict acyclic DAG, zero circular imports.
 */

import {
  EVENT_BLACKOUT_DEFAULT_TAPER_MULTIPLIER,
  evaluateEventBlackoutGuard,
  type EventBlackoutBand,
  type MacroEventWindowInput,
} from "./event-blackout-guard.js";
import {
  REGIME_FLIP_DEFAULT_TAPER_MULTIPLIER,
  evaluateRegimeFlipGuard,
  type RegimeFlipBand,
  type RegimeFlipGuardInput,
} from "./regime-flip-guard.js";
import {
  ROLLOVER_GUARD_DEFAULT_TAPER_MULTIPLIER,
  evaluateRolloverAuctionGuard,
  type RolloverAuctionBand,
  type RolloverAuctionGuardInput,
} from "./rollover-guard.js";
import {
  SPREAD_VELOCITY_DEFAULT_TAPER_MULTIPLIER,
  evaluateSpreadVelocityGuard,
  type SpreadVelocityBand,
  type SpreadVelocityGuardInput,
} from "./spread-velocity-guard.js";
import {
  evaluateVolTargetScaler,
  type VolTargetBand,
  type VolTargetScalerInput,
} from "./vol-target-scaler.js";
import {
  evaluatePortfolioVolBudget,
  type PortfolioVolBudgetBand,
  type PortfolioVolBudgetInput,
} from "./portfolio-vol-budget.js";
import {
  evaluateAdaptiveKellyDecay,
  type AdaptiveKellyBand,
  type AdaptiveKellyInput,
} from "./adaptive-kelly-guard.js";
import {
  evaluateLossStreakRecovery,
  type LossStreakBand,
  type LossStreakInput,
} from "./loss-streak-guard.js";
import {
  evaluateWeekendGapGuard,
  type WeekendGapBand,
  type WeekendGapInput,
} from "./weekend-gap-guard.js";
import {
  evaluateSlippageBudgetGuard,
  type SlippageBudgetBand,
  type SlippageBudgetInput,
} from "./slippage-budget-guard.js";
import {
  evaluateMarginBufferGuard,
  type MarginBufferBand,
  type MarginBufferInput,
} from "./margin-buffer-guard.js";
import {
  evaluateSignalFreshnessGuard,
  type SignalFreshnessBand,
  type SignalFreshnessInput,
} from "./signal-freshness-guard.js";
import {
  evaluateProfitLockGuard,
  type ProfitLockBand,
  type ProfitLockInput,
} from "./profit-lock-guard.js";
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
  evaluateVolumeParticipationGuard,
  type VolumeParticipationBand,
  type VolumeParticipationInput,
} from "./volume-participation-guard.js";

export type PreStageName =
  | "MACRO_EVENT_BLACKOUT"
  | "ROLLOVER_AUCTION"
  | "SPREAD_VELOCITY"
  | "REGIME_FLIP"
  | "VOL_TARGET"
  | "PORTFOLIO_VOL_BUDGET"
  | "ADAPTIVE_KELLY"
  | "LOSS_STREAK"
  | "WEEKEND_GAP"
  | "SLIPPAGE_BUDGET"
  | "MARGIN_BUFFER"
  | "SIGNAL_FRESHNESS"
  | "PROFIT_LOCK"
  | "ORDER_CHURN"
  | "POSITION_HOLD"
  | "ATR_SHOCK"
  | "DIRECTIONAL_BETA"
  | "VOLUME_PARTICIPATION";

export interface OptionalPreStageInput {
  symbol: string;
  side: "long" | "short";
  entryPrice: number;
  stopLossPrice: number;
  proposedNotionalUsd: number;
  equity: number;
  dailyStartEquity: number;
  nowMs: number;
  macroEvents?: readonly MacroEventWindowInput[];
  eventBlackoutTaperMultiplier?: number;
  rolloverAuction?: Omit<RolloverAuctionGuardInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  spreadVelocity?: Omit<SpreadVelocityGuardInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  regimeFlip?: Omit<RegimeFlipGuardInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  volTarget?: Omit<VolTargetScalerInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  portfolioVolBudget?: Omit<PortfolioVolBudgetInput, "equity" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  adaptiveKelly?: Omit<AdaptiveKellyInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  lossStreak?: Omit<LossStreakInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  weekendGap?: Omit<WeekendGapInput, "nowMs" | "symbol" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  slippageBudget?: Omit<SlippageBudgetInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  marginBuffer?: Omit<MarginBufferInput, "equityUsd" | "entryPrice" | "stopLossPrice" | "side" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  signalFreshness?: Omit<SignalFreshnessInput, "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  profitLock?: Omit<ProfitLockInput, "dailyStartEquity" | "currentEquity" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  orderChurn?: Omit<OrderChurnInput, "symbol" | "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  positionHold?: Omit<PositionHoldInput, "symbol" | "side" | "nowMs" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  atrShock?: Omit<AtrShockInput, "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  directionalBeta?: Omit<DirectionalBetaInput, "equity" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
  volumeParticipation?: Omit<VolumeParticipationInput, "orderNotionalUsd" | "baseRiskMultiplier" | "isReduceOnly" | "isStopExit"> | null;
}

export interface OptionalPreStageBands {
  eventBlackoutBand: EventBlackoutBand | null;
  rolloverAuctionBand: RolloverAuctionBand | null;
  spreadVelocityBand: SpreadVelocityBand | null;
  regimeFlipBand: RegimeFlipBand | null;
  volTargetBand: VolTargetBand | null;
  portfolioVolBudgetBand: PortfolioVolBudgetBand | null;
  adaptiveKellyBand: AdaptiveKellyBand | null;
  lossStreakBand: LossStreakBand | null;
  weekendGapBand: WeekendGapBand | null;
  slippageBudgetBand: SlippageBudgetBand | null;
  marginBufferBand: MarginBufferBand | null;
  signalFreshnessBand: SignalFreshnessBand | null;
  profitLockBand: ProfitLockBand | null;
  orderChurnBand: OrderChurnBand | null;
  positionHoldBand: PositionHoldBand | null;
  atrShockBand: AtrShockBand | null;
  directionalBetaBand: DirectionalBetaBand | null;
  volumeParticipationBand: VolumeParticipationBand | null;
}

export interface OptionalPreStageOutcome {
  rejectedStage: PreStageName | null;
  reason: string | null;
  combinedMultiplier: number;
  anySupplied: boolean;
  anyExempted: boolean;
  pvbFinalNotionalUsd: number | null;
  bands: OptionalPreStageBands;
}

export function evaluateOptionalPreStages(
  input: OptionalPreStageInput,
  evaluated: PreStageName[],
  reduceOnly: boolean,
  isStopExit: boolean,
): OptionalPreStageOutcome {
  const macroEvents = input.macroEvents ?? [];
  let eventBlackoutBand: EventBlackoutBand | null = null;
  let eventBlackoutMult = 1;
  let eventBlackoutExempted = false;
  let rolloverAuctionBand: RolloverAuctionBand | null = null;
  let rolloverMult = 1;
  let rolloverExempted = false;
  let spreadVelocityBand: SpreadVelocityBand | null = null;
  let spreadVelocityMult = 1;
  let spreadVelocityExempted = false;
  let regimeFlipBand: RegimeFlipBand | null = null;
  let regimeFlipMult = 1;
  let regimeFlipExempted = false;
  let volTargetBand: VolTargetBand | null = null;
  let volTargetMult = 1;
  let volTargetExempted = false;
  let portfolioVolBudgetBand: PortfolioVolBudgetBand | null = null;
  let portfolioVolBudgetMult = 1;
  let portfolioVolBudgetExempted = false;
  let pvbFinalNotionalUsd: number | null = null;
  let adaptiveKellyBand: AdaptiveKellyBand | null = null;
  let adaptiveKellyMult = 1;
  let adaptiveKellyExempted = false;
  let lossStreakBand: LossStreakBand | null = null;
  let lossStreakMult = 1;
  let lossStreakExempted = false;
  let weekendGapBand: WeekendGapBand | null = null;
  let weekendGapMult = 1;
  let weekendGapExempted = false;
  let slippageBudgetBand: SlippageBudgetBand | null = null;
  let slippageBudgetMult = 1;
  let slippageBudgetExempted = false;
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

  const makeOutcome = (rejectedStage: PreStageName | null, reason: string | null): OptionalPreStageOutcome => ({
    rejectedStage,
    reason,
    combinedMultiplier:
      eventBlackoutMult *
      rolloverMult *
      spreadVelocityMult *
      regimeFlipMult *
      volTargetMult *
      portfolioVolBudgetMult *
      adaptiveKellyMult *
      lossStreakMult *
      weekendGapMult *
      slippageBudgetMult *
      marginBufferMult *
      signalFreshnessMult *
      profitLockMult *
      orderChurnMult *
      positionHoldMult *
      atrShockMult *
      directionalBetaMult *
      volumeParticipationMult,
    anySupplied:
      macroEvents.length > 0 ||
      Boolean(input.rolloverAuction) ||
      Boolean(input.spreadVelocity) ||
      Boolean(input.regimeFlip) ||
      Boolean(input.volTarget) ||
      Boolean(input.portfolioVolBudget) ||
      Boolean(input.adaptiveKelly) ||
      Boolean(input.lossStreak) ||
      Boolean(input.weekendGap) ||
      Boolean(input.slippageBudget) ||
      Boolean(input.marginBuffer) ||
      Boolean(input.signalFreshness) ||
      Boolean(input.profitLock) ||
      Boolean(input.orderChurn) ||
      Boolean(input.positionHold) ||
      Boolean(input.atrShock) ||
      Boolean(input.directionalBeta) ||
      Boolean(input.volumeParticipation),
    anyExempted:
      eventBlackoutExempted ||
      rolloverExempted ||
      spreadVelocityExempted ||
      regimeFlipExempted ||
      volTargetExempted ||
      portfolioVolBudgetExempted ||
      adaptiveKellyExempted ||
      lossStreakExempted ||
      weekendGapExempted ||
      slippageBudgetExempted ||
      marginBufferExempted ||
      signalFreshnessExempted ||
      profitLockExempted ||
      orderChurnExempted ||
      positionHoldExempted ||
      atrShockExempted ||
      directionalBetaExempted ||
      volumeParticipationExempted,
    pvbFinalNotionalUsd,
    bands: {
      eventBlackoutBand,
      rolloverAuctionBand,
      spreadVelocityBand,
      regimeFlipBand,
      volTargetBand,
      portfolioVolBudgetBand,
      adaptiveKellyBand,
      lossStreakBand,
      weekendGapBand,
      slippageBudgetBand,
      marginBufferBand,
      signalFreshnessBand,
      profitLockBand,
      orderChurnBand,
      positionHoldBand,
      atrShockBand,
      directionalBetaBand,
      volumeParticipationBand,
    },
  });

  const reject = (stage: PreStageName, reason: string | null): OptionalPreStageOutcome => makeOutcome(stage, reason);

  // 1b. Macro-Event Blackout Window (only evaluated when macroEvents are supplied — preserves 9-stage callers)
  if (macroEvents.length > 0) {
    evaluated.push("MACRO_EVENT_BLACKOUT");
    const evtGuard = evaluateEventBlackoutGuard({
      nowMs: input.nowMs,
      events: macroEvents,
      baseRiskMultiplier: 1,
      taperMultiplier: input.eventBlackoutTaperMultiplier ?? EVENT_BLACKOUT_DEFAULT_TAPER_MULTIPLIER,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    eventBlackoutBand = evtGuard.band;
    eventBlackoutMult = evtGuard.riskMultiplier;
    eventBlackoutExempted = evtGuard.exemptedExit;
    if (!evtGuard.allowed) return reject("MACRO_EVENT_BLACKOUT", evtGuard.reason);
  }

  // 1c. Session-Open Auction & Daily FX Rollover Illiquidity Guard (only when rolloverAuction is supplied)
  if (input.rolloverAuction) {
    evaluated.push("ROLLOVER_AUCTION");
    const rollGuard = evaluateRolloverAuctionGuard({
      ...input.rolloverAuction,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      taperMultiplier: input.rolloverAuction.taperMultiplier ?? ROLLOVER_GUARD_DEFAULT_TAPER_MULTIPLIER,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    rolloverAuctionBand = rollGuard.band;
    rolloverMult = rollGuard.riskMultiplier;
    rolloverExempted = rollGuard.exemptedExit;
    if (!rollGuard.allowed) return reject("ROLLOVER_AUCTION", rollGuard.reason);
  }

  // 1d. Spread-Expansion Velocity Spike Guard (only when spreadVelocity is supplied)
  if (input.spreadVelocity) {
    evaluated.push("SPREAD_VELOCITY");
    const svGuard = evaluateSpreadVelocityGuard({
      ...input.spreadVelocity,
      baseRiskMultiplier: 1,
      taperMultiplier: input.spreadVelocity.taperMultiplier ?? SPREAD_VELOCITY_DEFAULT_TAPER_MULTIPLIER,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    spreadVelocityBand = svGuard.band;
    spreadVelocityMult = svGuard.riskMultiplier;
    spreadVelocityExempted = svGuard.exemptedExit;
    if (!svGuard.allowed) return reject("SPREAD_VELOCITY", svGuard.reason);
  }

  // 1e. Intraday Regime-Flip Whipsaw Cooldown Guard (only when regimeFlip is supplied)
  if (input.regimeFlip) {
    evaluated.push("REGIME_FLIP");
    const rfGuard = evaluateRegimeFlipGuard({
      ...input.regimeFlip,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      taperMultiplier: input.regimeFlip.taperMultiplier ?? REGIME_FLIP_DEFAULT_TAPER_MULTIPLIER,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    regimeFlipBand = rfGuard.band;
    regimeFlipMult = rfGuard.riskMultiplier;
    regimeFlipExempted = rfGuard.exemptedExit;
    if (!rfGuard.allowed) return reject("REGIME_FLIP", rfGuard.reason);
  }

  // 1f. Dynamic Volatility-Target Leverage Scaler (only when volTarget is supplied)
  if (input.volTarget) {
    evaluated.push("VOL_TARGET");
    const vtGuard = evaluateVolTargetScaler({
      ...input.volTarget,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    volTargetBand = vtGuard.band;
    volTargetMult = vtGuard.riskMultiplier;
    volTargetExempted = vtGuard.exemptedExit;
    if (!vtGuard.allowed) return reject("VOL_TARGET", vtGuard.reason);
  }

  // 1g. Correlation-Adjusted Portfolio Volatility Budget Guard (only when portfolioVolBudget is supplied)
  if (input.portfolioVolBudget) {
    evaluated.push("PORTFOLIO_VOL_BUDGET");
    const pvbGuard = evaluatePortfolioVolBudget({
      ...input.portfolioVolBudget,
      equity: input.equity,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    portfolioVolBudgetBand = pvbGuard.band;
    portfolioVolBudgetMult = pvbGuard.riskMultiplier;
    portfolioVolBudgetExempted = pvbGuard.exemptedExit;
    if (!pvbGuard.allowed) return reject("PORTFOLIO_VOL_BUDGET", pvbGuard.reason);
    if (!pvbGuard.exemptedExit) pvbFinalNotionalUsd = pvbGuard.finalNotionalUsd;
  }

  // 1h. Drawdown-Adaptive Kelly Fractional Decay Guard (only when adaptiveKelly is supplied)
  if (input.adaptiveKelly) {
    evaluated.push("ADAPTIVE_KELLY");
    const akGuard = evaluateAdaptiveKellyDecay({
      ...input.adaptiveKelly,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    adaptiveKellyBand = akGuard.band;
    adaptiveKellyMult = akGuard.riskMultiplier;
    adaptiveKellyExempted = akGuard.exemptedExit;
    if (!akGuard.allowed) return reject("ADAPTIVE_KELLY", akGuard.reason);
  }

  // 1i. Consecutive-Loss Cool-Off & Recovery Ramp Guard (only when lossStreak is supplied)
  if (input.lossStreak) {
    evaluated.push("LOSS_STREAK");
    const lsGuard = evaluateLossStreakRecovery({
      ...input.lossStreak,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    lossStreakBand = lsGuard.band;
    lossStreakMult = lsGuard.riskMultiplier;
    lossStreakExempted = lsGuard.exemptedExit;
    if (!lsGuard.allowed) return reject("LOSS_STREAK", lsGuard.reason);
  }

  // 1j. Weekend-Gap & Pre-Close Illiquidity Guard (only when weekendGap is supplied)
  if (input.weekendGap) {
    evaluated.push("WEEKEND_GAP");
    const wgGuard = evaluateWeekendGapGuard({
      ...input.weekendGap,
      symbol: input.symbol,
      nowMs: input.nowMs,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    weekendGapBand = wgGuard.band;
    weekendGapMult = wgGuard.riskMultiplier;
    weekendGapExempted = wgGuard.exemptedExit;
    if (!wgGuard.allowed) return reject("WEEKEND_GAP", wgGuard.reason);
  }

  // 1k. Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard (only when slippageBudget is supplied)
  if (input.slippageBudget) {
    evaluated.push("SLIPPAGE_BUDGET");
    const sbGuard = evaluateSlippageBudgetGuard({
      ...input.slippageBudget,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    slippageBudgetBand = sbGuard.band;
    slippageBudgetMult = sbGuard.riskMultiplier;
    slippageBudgetExempted = sbGuard.exemptedExit;
    if (!sbGuard.allowed) return reject("SLIPPAGE_BUDGET", sbGuard.reason);
  }

  // 1l. Margin-Utilization & Liquidation-Buffer Guard (only when marginBuffer is supplied)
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

  // 1m. Signal-Freshness & Stale-TTL Decay Guard (only when signalFreshness is supplied)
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


  // 1n. Intraday Profit-Lock & Daily-Target Ratchet Guard (only when profitLock is supplied)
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

  // 1o. Symbol-Churn & Overtrading-Frequency Guard (only when orderChurn is supplied)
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

  // 1p. Max-Hold-Duration & Stale-Position Auto-Decay Guard (only when positionHold is supplied)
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

  // 1q. Intraday-Volatility Spike & ATR-Expansion Shock Guard (only when atrShock is supplied)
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

  // 1r. Exposure-Skew & Net-Directional Beta Cap Guard (only when directionalBeta is supplied)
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

  // 1s. Liquidity-Depth & Volume-Participation Cap Guard (only when volumeParticipation is supplied)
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

  return makeOutcome(null, null);
}
