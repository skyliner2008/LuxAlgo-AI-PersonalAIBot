/**
 * Optional Pre-Stage Guard Runner (`1b..1s`).
 * Delegates `1l..1s` to `order-admission-late-prestages.ts` (Wave 89, Cycle 508)
 * — strict acyclic DAG, zero caller changes.
 */

import {
  evaluateAdaptiveKellyDecay,
  type AdaptiveKellyBand,
  type AdaptiveKellyInput,
} from "./adaptive-kelly-guard.js";
import {
  EVENT_BLACKOUT_DEFAULT_TAPER_MULTIPLIER,
  evaluateEventBlackoutGuard,
  type EventBlackoutBand,
  type MacroEventWindowInput,
} from "./event-blackout-guard.js";
import {
  evaluateLossStreakRecovery,
  type LossStreakBand,
  type LossStreakInput,
} from "./loss-streak-guard.js";
import {
  evaluateLatePreStages,
  type LatePreStageBands,
  type LatePreStageInput,
  type LatePreStageName,
} from "./order-admission-late-prestages.js";
import {
  evaluatePortfolioVolBudget,
  type PortfolioVolBudgetBand,
  type PortfolioVolBudgetInput,
} from "./portfolio-vol-budget.js";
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
  evaluateSlippageBudgetGuard,
  type SlippageBudgetBand,
  type SlippageBudgetInput,
} from "./slippage-budget-guard.js";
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
  evaluateWeekendGapGuard,
  type WeekendGapBand,
  type WeekendGapInput,
} from "./weekend-gap-guard.js";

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
  | LatePreStageName;

export interface OptionalPreStageInput extends LatePreStageInput {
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
}

export interface OptionalPreStageBands extends LatePreStageBands {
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

const EMPTY_LATE_BANDS: LatePreStageBands = {
  marginBufferBand: null,
  signalFreshnessBand: null,
  profitLockBand: null,
  orderChurnBand: null,
  positionHoldBand: null,
  atrShockBand: null,
  directionalBetaBand: null,
  volumeParticipationBand: null,
  sectorClusterBand: null,
  tailCvarBand: null,
  drawdownVelocityBand: null,
  sessionLiquidityBand: null,
  basisDeviationBand: null,
  fundingCarryBand: null,
  orderBookImbalanceBand: null,
  gapShockBand: null,
  quoteStalenessBand: null,
  fillLatencyBand: null,
};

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

  const makeEarlyOutcome = (
    rejectedStage: PreStageName | null,
    reason: string | null,
    lateMult = 1,
    lateSupplied = false,
    lateExempted = false,
    lateBands: LatePreStageBands = EMPTY_LATE_BANDS,
  ): OptionalPreStageOutcome => ({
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
      lateMult,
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
      lateSupplied,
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
      lateExempted,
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
      ...lateBands,
    },
  });

  const reject = (stage: PreStageName, reason: string | null): OptionalPreStageOutcome =>
    makeEarlyOutcome(stage, reason);

  // 1b. Macro-Event Blackout Window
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

  // 1c. Rollover / Close Auction Liquidity Guard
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

  // 1d. Spread-Velocity & Quote-Widening Spike Guard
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

  // 1e. Regime-Flip Cooldown & Anti-Whipsaw Guard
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

  // 1f. Realized-Volatility Targeting Scaler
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

  // 1g. Portfolio Correlation-Adjusted Risk-Budget Guard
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
    if (pvbGuard.allowed && !pvbGuard.exemptedExit) {
      pvbFinalNotionalUsd = pvbGuard.finalNotionalUsd;
    }
    if (!pvbGuard.allowed) return reject("PORTFOLIO_VOL_BUDGET", pvbGuard.reason);
  }

  // 1h. Adaptive Kelly Drawdown-Decay Guard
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

  // 1i. Consecutive-Loss Streak & Recovery-Ramp Guard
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

  // 1j. Weekend-Gap & Pre-Close Risk-Taper Guard
  if (input.weekendGap) {
    evaluated.push("WEEKEND_GAP");
    const wgGuard = evaluateWeekendGapGuard({
      ...input.weekendGap,
      nowMs: input.nowMs,
      symbol: input.symbol,
      baseRiskMultiplier: 1,
      isReduceOnly: reduceOnly,
      isStopExit,
    });
    weekendGapBand = wgGuard.band;
    weekendGapMult = wgGuard.riskMultiplier;
    weekendGapExempted = wgGuard.exemptedExit;
    if (!wgGuard.allowed) return reject("WEEKEND_GAP", wgGuard.reason);
  }

  // 1k. Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard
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

  // 1l..1s. Late Optional Pre-Stage Guards
  const lateEvaluated: LatePreStageName[] = [];
  const late = evaluateLatePreStages(input, lateEvaluated, reduceOnly, isStopExit);
  evaluated.push(...lateEvaluated);
  return makeEarlyOutcome(
    late.rejectedStage,
    late.reason,
    late.combinedMultiplier,
    late.anySupplied,
    late.anyExempted,
    late.bands,
  );
}
