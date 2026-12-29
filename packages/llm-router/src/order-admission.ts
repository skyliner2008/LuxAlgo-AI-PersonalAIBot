/**
 * Unified Pre-Trade Order-Admission Pipeline Aggregator.
 * Executes all 9 core risk, session, execution-quality, and portfolio guards (plus optional
 * `MACRO_EVENT_BLACKOUT`, `ROLLOVER_AUCTION`, `SPREAD_VELOCITY`, `REGIME_FLIP`, `VOL_TARGET`,
 * `PORTFOLIO_VOL_BUDGET`, `ADAPTIVE_KELLY`, `LOSS_STREAK`, `WEEKEND_GAP`, `SLIPPAGE_BUDGET`, `MARGIN_BUFFER`, `SIGNAL_FRESHNESS`, `CARRY_COST`, and `DEPTH_IMPACT` stages — 23 stages full — when supplied)
 * in strict deterministic priority order and short-circuits on the first blocking violation,
 * while guaranteeing `reduceOnly` and `isStopExit` exits are never trapped.
 * Exact parity with Mobile `PreTradeAdmissionPipeline.kt`.
 */

import {
  evaluateCarryCostGuard,
  type CarryCostGuardInput,
  type CarryGuardBand,
} from "./carry-guard.js";
import {
  evaluateDepthImpactGuard,
  type DepthImpactBand,
  type DepthImpactGuardInput,
} from "./depth-impact-guard.js";
import {
  EVENT_BLACKOUT_DEFAULT_TAPER_MULTIPLIER,
  evaluateEventBlackoutGuard,
  type EventBlackoutBand,
  type MacroEventWindowInput,
} from "./event-blackout-guard.js";
import {
  evaluateMarginLiquidationGuard,
} from "./margin-guard.js";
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
  evaluateIntradayHwmThrottle,
  evaluateOrderRateLimitAndIdempotency,
  evaluatePortfolioCorrelationGuard,
  evaluateQuoteFreshnessGuard,
  evaluateSpreadAndGapGuard,
  type OrderIntentRecord,
  type PortfolioExposurePosition,
} from "./risk-guards.js";
import {
  DEFAULT_DAILY_PROFIT_TARGET_PCT,
  DEFAULT_MAX_DAILY_TRADES,
  DEFAULT_NEWS_BLACKOUT_BUFFER_MS,
  evaluateDailyTradeCapAndProfitLock,
  evaluateSessionBlackoutGuard,
} from "./session-guards.js";
import {
  DEFAULT_ATR_STOP_MULTIPLIER,
  DEFAULT_MIN_NET_RR,
  DEFAULT_ROUND_TRIP_FEE_BPS,
  MAX_STOP_DISTANCE_PCT,
  evaluateAtrStopAndMinRrGuard,
} from "./stop-rr-guard.js";

export type AdmissionStage =
  | "SESSION_BLACKOUT"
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
  | "DAILY_ACTIVITY_LOCK"
  | "QUOTE_FRESHNESS"
  | "SPREAD_GAP"
  | "RATE_LIMIT_IDEMPOTENCY"
  | "ATR_STOP_RR"
  | "MARGIN_LIQUIDATION"
  | "CORRELATION_EXPOSURE"
  | "HWM_THROTTLE"
  | "CARRY_COST"
  | "DEPTH_IMPACT";

export interface PreTradeAdmissionInput {
  symbol: string;
  side: "long" | "short";
  timeframe: string;
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  proposedNotionalUsd: number;
  equity: number;
  dailyStartEquity: number;
  intradayHighWaterMark: number;
  dailyLossLimitUsd?: number;
  baseRiskPerTradePct: number;
  sessionStartMs: number;
  nowMs: number;
  quoteTimestampMs: number | null;
  bid?: number | null;
  ask?: number | null;
  spreadBps?: number | null;
  prevClose?: number | null;
  openPrice?: number | null;
  minutesSinceOpen?: number | null;
  positions?: readonly PortfolioExposurePosition[];
  recentIntents?: readonly OrderIntentRecord[];
  clientIntentId?: string | null;
  newsEventTimestampsMs?: readonly number[];
  blackoutBufferMs?: number;
  dailyTradeTimestampsMs?: readonly number[];
  maxDailyTrades?: number;
  profitTargetPct?: number | null;
  atrValue?: number;
  atrMultiplier?: number;
  minRrRatio?: number;
  roundTripFeeBps?: number;
  roundTripSlippageBps?: number;
  maxStopPct?: number;
  autoClampStop?: boolean;
  requestedLeverage?: number | null;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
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
  carryCost?: Omit<CarryCostGuardInput, "isReduceOnly" | "baseRiskMultiplier"> | null;
  depthImpact?: Omit<DepthImpactGuardInput, "isReduceOnly" | "baseRiskMultiplier"> | null;
}

export interface PreTradeAdmissionResult {
  allowed: boolean;
  rejectedStage: AdmissionStage | null;
  reason: string | null;
  evaluatedStages: AdmissionStage[];
  effectiveRiskMultiplier: number;
  effectiveRiskPerTradePct: number;
  effectiveStopPrice: number;
  netRr: number;
  exemptedReduceOnly: boolean;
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
  carryBand: CarryGuardBand | null;
  depthImpactBand: DepthImpactBand | null;
  finalOrderNotionalUsd: number;
}

export function evaluatePreTradeAdmission(input: PreTradeAdmissionInput): PreTradeAdmissionResult {
  const evaluated: AdmissionStage[] = [];
  const reduceOnly = input.isReduceOnly === true;
  const isStopExit = input.isStopExit === true;
  const positions = input.positions ?? [];
  const recentIntents = input.recentIntents ?? [];
  const dailyTrades = input.dailyTradeTimestampsMs ?? [];
  const newsEvents = input.newsEventTimestampsMs ?? [];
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

  const reject = (
    stage: AdmissionStage,
    reason: string | null,
    stopPrice = input.stopLossPrice,
    netRr = 0,
    carryBand: CarryGuardBand | null = null,
    depthImpactBand: DepthImpactBand | null = null,
  ): PreTradeAdmissionResult => ({
    allowed: false,
    rejectedStage: stage,
    reason,
    evaluatedStages: evaluated,
    effectiveRiskMultiplier: 0,
    effectiveRiskPerTradePct: 0,
    effectiveStopPrice: stopPrice,
    netRr,
    exemptedReduceOnly: false,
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
    carryBand,
    depthImpactBand,
    finalOrderNotionalUsd: 0,
  });

  // 1. Session Blackout (News ±15m, FX rollover 21:55–22:05 UTC & Friday pre-close 20:45–22:00 UTC)
  evaluated.push("SESSION_BLACKOUT");
  const blackout = evaluateSessionBlackoutGuard({
    symbol: input.symbol,
    nowMs: input.nowMs,
    newsEventTimestampsMs: newsEvents,
    blackoutBufferMs: input.blackoutBufferMs ?? DEFAULT_NEWS_BLACKOUT_BUFFER_MS,
    isReduceOnly: reduceOnly,
  });
  if (!blackout.allowed) return reject("SESSION_BLACKOUT", blackout.reason);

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

  // 2. Daily Trade Cap (12/UTC) & Profit-Target Lockout (+3%)
  evaluated.push("DAILY_ACTIVITY_LOCK");
  const dailyLock = evaluateDailyTradeCapAndProfitLock({
    equity: input.equity,
    dailyStartEquity: input.dailyStartEquity,
    dailyTradeTimestampsMs: dailyTrades,
    nowMs: input.nowMs,
    maxDailyTrades: input.maxDailyTrades ?? DEFAULT_MAX_DAILY_TRADES,
    profitTargetPct: input.profitTargetPct === undefined ? DEFAULT_DAILY_PROFIT_TARGET_PCT : input.profitTargetPct,
    isReduceOnly: reduceOnly,
  });
  if (!dailyLock.allowed) return reject("DAILY_ACTIVITY_LOCK", dailyLock.reason);

  // Reduce-only exits bypass entry-only gates so open risk can always be closed cleanly.
  if (reduceOnly) {
    return {
      allowed: true,
      rejectedStage: null,
      reason: null,
      evaluatedStages: evaluated,
      effectiveRiskMultiplier: 1.0,
      effectiveRiskPerTradePct: 0,
      effectiveStopPrice: input.stopLossPrice,
      netRr: 0,
      exemptedReduceOnly:
        blackout.exemptedReduceOnly ||
        dailyLock.exemptedReduceOnly ||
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
        signalFreshnessExempted,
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
      carryBand: null,
      depthImpactBand: null,
      finalOrderNotionalUsd: input.proposedNotionalUsd,
    };
  }

  // 3. Quote Freshness
  evaluated.push("QUOTE_FRESHNESS");
  const freshness = evaluateQuoteFreshnessGuard({
    timeframe: input.timeframe,
    quoteTimestampMs: input.quoteTimestampMs,
    nowMs: input.nowMs,
  });
  if (!freshness.allowed) return reject("QUOTE_FRESHNESS", freshness.reason);

  // 4. Spread & Open-Gap Guard
  evaluated.push("SPREAD_GAP");
  const spread = evaluateSpreadAndGapGuard({
    symbol: input.symbol,
    bid: input.bid,
    ask: input.ask,
    spreadBps: input.spreadBps,
    prevClose: input.prevClose,
    openPrice: input.openPrice,
    minutesSinceOpen: input.minutesSinceOpen,
  });
  if (!spread.allowed) return reject("SPREAD_GAP", spread.reason);

  // 5. Order Rate-Limit (3/60s) & Duplicate-Intent Idempotency (15s)
  evaluated.push("RATE_LIMIT_IDEMPOTENCY");
  const rate = evaluateOrderRateLimitAndIdempotency({
    symbol: input.symbol,
    side: input.side,
    price: input.entryPrice,
    nowMs: input.nowMs,
    recentIntents,
    clientIntentId: input.clientIntentId,
  });
  if (!rate.allowed) return reject("RATE_LIMIT_IDEMPOTENCY", rate.reason);

  // 6. Dynamic ATR Stop-Floor / Cap & Minimum Net R:R Gate
  evaluated.push("ATR_STOP_RR");
  const stopRr = evaluateAtrStopAndMinRrGuard({
    symbol: input.symbol,
    side: input.side,
    entryPrice: input.entryPrice,
    stopLossPrice: input.stopLossPrice,
    takeProfitPrice: input.takeProfitPrice,
    atrValue: input.atrValue,
    atrMultiplier: input.atrMultiplier ?? DEFAULT_ATR_STOP_MULTIPLIER,
    minRrRatio: input.minRrRatio ?? DEFAULT_MIN_NET_RR,
    roundTripFeeBps: input.roundTripFeeBps ?? DEFAULT_ROUND_TRIP_FEE_BPS,
    roundTripSlippageBps: input.roundTripSlippageBps,
    maxStopPct: input.maxStopPct ?? MAX_STOP_DISTANCE_PCT,
    autoClampStop: input.autoClampStop ?? false,
  });
  if (!stopRr.allowed) return reject("ATR_STOP_RR", stopRr.reason, stopRr.effectiveStopPrice, stopRr.netRr);

  // 7. Margin-Call & Liquidation-Buffer Guard
  evaluated.push("MARGIN_LIQUIDATION");
  const margin = evaluateMarginLiquidationGuard({
    equity: input.equity,
    symbol: input.symbol,
    proposedNotionalUsd: input.proposedNotionalUsd,
    positions,
    requestedLeverage: input.requestedLeverage,
  });
  if (!margin.allowed) return reject("MARGIN_LIQUIDATION", margin.reason, stopRr.effectiveStopPrice, stopRr.netRr);

  // 8. Portfolio Correlation & Gross Exposure Cap
  evaluated.push("CORRELATION_EXPOSURE");
  const corr = evaluatePortfolioCorrelationGuard({
    equity: input.equity,
    symbol: input.symbol,
    side: input.side,
    proposedNotionalUsd: input.proposedNotionalUsd,
    positions,
  });
  if (!corr.allowed) return reject("CORRELATION_EXPOSURE", corr.reason, stopRr.effectiveStopPrice, stopRr.netRr);

  // 9. Intraday HWM Drawdown Risk Throttle (advisory multiplier — never rejects)
  evaluated.push("HWM_THROTTLE");
  const hwm = evaluateIntradayHwmThrottle({
    equity: input.equity,
    intradayHighWaterMark: input.intradayHighWaterMark,
    dailyLossLimitUsd: input.dailyLossLimitUsd,
    baseRiskPerTradePct: input.baseRiskPerTradePct,
    sessionStartMs: input.sessionStartMs,
    nowMs: input.nowMs,
  });

  // 10. Funding-Rate & Overnight Swap Carry Guard (only evaluated when carryCost is supplied)
  let carryBand: CarryGuardBand | null = null;
  let effectiveRiskMultiplier =
    hwm.riskMultiplier *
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
    signalFreshnessMult;
  let effectiveRiskPerTradePct =
    macroEvents.length > 0 ||
    input.rolloverAuction ||
    input.spreadVelocity ||
    input.regimeFlip ||
    input.volTarget ||
    input.portfolioVolBudget ||
    input.adaptiveKelly ||
    input.lossStreak ||
    input.weekendGap ||
    input.slippageBudget ||
    input.marginBuffer ||
    input.signalFreshness
      ? input.baseRiskPerTradePct * effectiveRiskMultiplier
      : hwm.effectiveRiskPerTradePct;

  if (input.carryCost) {
    evaluated.push("CARRY_COST");
    const carry = evaluateCarryCostGuard({
      ...input.carryCost,
      baseRiskMultiplier: effectiveRiskMultiplier,
      isReduceOnly: false,
    });
    carryBand = carry.band;
    if (!carry.allowed) return reject("CARRY_COST", carry.reason, stopRr.effectiveStopPrice, stopRr.netRr, carryBand);
    effectiveRiskMultiplier = carry.riskMultiplier;
    effectiveRiskPerTradePct = input.baseRiskPerTradePct * effectiveRiskMultiplier;
  }

  // 11. Liquidity-Tier Orderbook Depth Impact Guard (only evaluated when depthImpact is supplied)
  let depthImpactBand: DepthImpactBand | null = null;
  let finalOrderNotionalUsd = input.proposedNotionalUsd;
  if (input.depthImpact) {
    evaluated.push("DEPTH_IMPACT");
    const depth = evaluateDepthImpactGuard({
      ...input.depthImpact,
      baseRiskMultiplier: effectiveRiskMultiplier,
      isReduceOnly: false,
    });
    depthImpactBand = depth.band;
    if (!depth.allowed) {
      return reject("DEPTH_IMPACT", depth.reason, stopRr.effectiveStopPrice, stopRr.netRr, carryBand, depthImpactBand);
    }
    finalOrderNotionalUsd = depth.finalNotionalUsd;
    effectiveRiskMultiplier = depth.riskMultiplier;
    effectiveRiskPerTradePct = input.baseRiskPerTradePct * effectiveRiskMultiplier;
  }
  if (pvbFinalNotionalUsd !== null) {
    finalOrderNotionalUsd = Math.min(finalOrderNotionalUsd, pvbFinalNotionalUsd);
  }

  return {
    allowed: true,
    rejectedStage: null,
    reason: null,
    evaluatedStages: evaluated,
    effectiveRiskMultiplier,
    effectiveRiskPerTradePct,
    effectiveStopPrice: stopRr.effectiveStopPrice,
    netRr: stopRr.netRr,
    exemptedReduceOnly: false,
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
    carryBand,
    depthImpactBand,
    finalOrderNotionalUsd,
  };
}
