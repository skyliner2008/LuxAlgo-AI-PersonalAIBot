/**
 * Wave 87-89 deterministic cross-platform risk-sizing parity checks (Checks 94-98)
 * extracted from `scripts/chaos/wave86-checks.ts` (Wave 89, Cycle 508).
 */
import {
  evaluateDirectionalBetaGuard,
  evaluatePreTradeAdmission,
  evaluateSectorClusterGuard,
  evaluateVolumeParticipationGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";
import { runWave91ParityChecks } from "./wave91-checks.js";

function createPipelineFixtures() {
  const min = 60_000;
  const hr = 3_600_000;
  const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
  const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
  const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
  const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
  const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });

  const baseInput = {
    symbol: "BINANCE:BTCUSDT",
    side: "long" as const,
    timeframe: "15m",
    entryPrice: 50_000,
    stopLossPrice: 49_500,
    takeProfitPrice: 52_000,
    proposedNotionalUsd: 20_000,
    equity: 100_000,
    dailyStartEquity: 98_000,
    intradayHighWaterMark: 100_000,
    baseRiskPerTradePct: 2.0,
    sessionStartMs: tRollBuf - 3_600_000,
    nowMs: tRollBuf,
    quoteTimestampMs: tRollBuf - 1_000,
    profitTargetPct: null,
  };
  const taper3Events = [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")];
  const block5SatEvents = [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")];
  const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
  const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
  const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
  const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
  const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };
  const pvbTaper = {
    existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
    candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
  };
  const akCombo = { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 };
  const akInvalid = { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 };
  const lsTaper3 = { closedTradePnls: [50, -10, 0, -20, -5] };
  const lsInvalid = { closedTradePnls: [10, Number.NaN] };
  const sbTaper = { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 };
  const sbInvalid = { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 };
  const mbTaper = { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 };
  const mbInvalid = { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 };
  const sfTaper = { signalTimestampMs: tRollBuf - 180_000 };
  const sfInvalid = { signalTimestampMs: Number.NaN };
  const plTaper = { intradayPeakEquity: 100_500 };
  const plInvalid = { intradayPeakEquity: Number.NaN };
  const ocTaper = { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] };
  const ocInvalid = { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] };
  const phTaper = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] };
  const phInvalid = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: Number.NaN }] };
  const atrTaper = { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] };
  const atrBlock = { currentAtr: 360, baselineAtrs: [100, 100, 100] };
  const atrInvalid = { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] };
  const dbTaper = { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 };
  const dbBlock = { existingPositions: [{ notionalUsd: 150_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 50_000, candidateSide: "long" as const, candidateBeta: 1.0 };
  const dbInvalid = { existingPositions: [{ notionalUsd: 10_000, side: "long" as const, beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" as const };
  const vpTaper = { rollingBarDollarVolumeUsd: 600_000 };
  const vpBlock = { rollingBarDollarVolumeUsd: 300_000 };
  const vpInvalid = { rollingBarDollarVolumeUsd: 0 };
  const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
  const expectedMult26 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5;
  const expectedMult27 = expectedMult26 * 0.5;
  const expectedMult28 = expectedMult27 * 0.5;
  const expectedMult29 = expectedMult28 * 0.5;
  const full26 = {
    ...baseInput,
    macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
    rolloverAuction: { assetClass: "fx" as const },
    spreadVelocity: spreadTaper,
    regimeFlip: { events: taper3Events },
    volTarget: vtScaleHalf,
    portfolioVolBudget: pvbTaper,
    adaptiveKelly: akCombo,
    lossStreak: lsTaper3,
    weekendGap: {},
    slippageBudget: sbTaper,
    marginBuffer: mbTaper,
    signalFreshness: sfTaper,
    profitLock: plTaper,
    orderChurn: ocTaper,
    positionHold: phTaper,
    carryCost: perpTaper,
    depthImpact: depthCap,
  };
  const reduceBase = {
    ...baseInput,
    symbol: "OANDA:EURUSD",
    sessionStartMs: sat1200 - 3_600_000,
    nowMs: sat1200,
    quoteTimestampMs: sat1200 - 1_000,
    macroEvents: [{ kind: "FOMC" as const, timestampMs: sat1200 }],
    rolloverAuction: { assetClass: "fx" as const },
    spreadVelocity: spreadBlock,
    regimeFlip: { events: block5SatEvents },
    volTarget: { realizedAnnualVolPct: -5.0 },
    portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000, annualVolPct: -5.0 } },
    adaptiveKelly: akInvalid,
    lossStreak: lsInvalid,
    weekendGap: {},
    slippageBudget: sbInvalid,
    marginBuffer: mbInvalid,
    signalFreshness: sfInvalid,
    profitLock: plInvalid,
    orderChurn: ocInvalid,
    positionHold: phInvalid,
    carryCost: { assetClass: "fx" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
    depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
    isReduceOnly: true,
  };
  return { baseInput, full26, reduceBase, atrTaper, atrBlock, atrInvalid, dbTaper, dbBlock, dbInvalid, vpTaper, vpBlock, vpInvalid, expectedSStar, expectedMult26, expectedMult27, expectedMult28, expectedMult29 };
}

export async function runWave88ParityChecks(): Promise<ChaosCheckEntry[]> {
  const fx = createPipelineFixtures();

  // Check 94: AtrShockGuard 27-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe94Passed = false;
  let pipe94Detail = "";
  try {
    const combo27 = evaluatePreTradeAdmission({ ...fx.full26, atrShock: fx.atrTaper });
    const combo26NoAtr = evaluatePreTradeAdmission(fx.full26);
    const atrOnly = evaluatePreTradeAdmission({ ...fx.baseInput, atrShock: fx.atrTaper });
    const atrBlk = evaluatePreTradeAdmission({ ...fx.baseInput, atrShock: fx.atrBlock });
    const atrInvBlk = evaluatePreTradeAdmission({ ...fx.baseInput, atrShock: fx.atrInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...fx.baseInput, atrShock: fx.atrInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({ ...fx.reduceBase, atrShock: fx.atrInvalid });
    const legacy9 = evaluatePreTradeAdmission(fx.baseInput);
    if (
      combo27.allowed && combo27.evaluatedStages.length === 27 && combo27.atrShockBand === "ATR_EXPANSION_TAPER_HALF" &&
      Math.abs(combo27.finalOrderNotionalUsd - 20_000 * fx.expectedSStar) <= 1e-6 &&
      Math.abs(combo27.effectiveRiskMultiplier - fx.expectedMult27) <= 1e-6 &&
      Math.abs(combo27.effectiveRiskPerTradePct - 2.0 * fx.expectedMult27) <= 1e-6 &&
      combo26NoAtr.allowed && combo26NoAtr.evaluatedStages.length === 26 && combo26NoAtr.atrShockBand === null &&
      Math.abs(combo26NoAtr.effectiveRiskMultiplier - fx.expectedMult26) <= 1e-6 &&
      atrOnly.allowed && atrOnly.evaluatedStages.length === 10 && atrOnly.atrShockBand === "ATR_EXPANSION_TAPER_HALF" && Math.abs(atrOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !atrBlk.allowed && atrBlk.rejectedStage === "ATR_SHOCK" && atrBlk.reason === "ATR_SHOCK_BLOCKED" && atrBlk.evaluatedStages.length === 2 && atrBlk.finalOrderNotionalUsd === 0 &&
      !atrInvBlk.allowed && atrInvBlk.rejectedStage === "ATR_SHOCK" && atrInvBlk.reason === "INVALID_ATR_PARAMS" && atrInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.atrShockBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.atrShockBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 18 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.atrShockBand === null
    ) {
      pipe94Passed = true;
      pipe94Detail = `combo27=${fx.expectedMult27.toFixed(6)}x($${(20_000 * fx.expectedSStar).toFixed(2)}) atrOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@18 compat=9/26`;
    } else {
      pipe94Detail = JSON.stringify({ combo27: combo27.evaluatedStages.length, atrBlk: atrBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe94Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 95: Exposure-Skew & Net-Directional Beta Cap Guard Parity (TS == Kotlin)
  let beta95Passed = false;
  let beta95Detail = "";
  try {
    const clear120 = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 80_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 40_000,
      candidateSide: "long",
      candidateBeta: 1.0,
      baseRiskMultiplier: 0.8,
    });
    const taper150 = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 100_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 25_000,
      candidateSide: "long",
      candidateBeta: 2.0,
      baseRiskMultiplier: 0.8,
    });
    const block200 = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 150_000, side: "short", beta: 1.0 }],
      candidateNotionalUsd: 50_000,
      candidateSide: "short",
      candidateBeta: 1.0,
      baseRiskMultiplier: 0.8,
    });
    const hedge = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 200_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 40_000,
      candidateSide: "short",
      candidateBeta: 1.0,
      baseRiskMultiplier: 0.8,
    });
    const capped = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 100_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 40_000,
      candidateSide: "long",
      taperScale: 1.8,
    });
    const invEq = evaluateDirectionalBetaGuard({ equity: 0, existingPositions: [], candidateNotionalUsd: 10_000, candidateSide: "long" });
    const invBeta = evaluateDirectionalBetaGuard({ equity: 100_000, existingPositions: [{ notionalUsd: 10_000, side: "long", beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" });
    const invBounds = evaluateDirectionalBetaGuard({ equity: 100_000, existingPositions: [], candidateNotionalUsd: 10_000, candidateSide: "long", taperNetBetaPct: 200, blockNetBetaPct: 150 });
    const reduceEx = evaluateDirectionalBetaGuard({ equity: Number.NaN, existingPositions: [], candidateNotionalUsd: -1, candidateSide: "long", isReduceOnly: true });
    const stopEx = evaluateDirectionalBetaGuard({ equity: 100_000, existingPositions: [{ notionalUsd: 300_000, side: "long", beta: 1.0 }], candidateNotionalUsd: 10_000, candidateSide: "long", isStopExit: true });

    if (
      clear120.allowed && clear120.band === "CLEAR_BETA_BALANCE" && clear120.reason === null && Math.abs(clear120.postNetBetaPct - 120) <= 1e-6 && Math.abs(clear120.riskMultiplier - 0.8) <= 1e-6 &&
      taper150.allowed && taper150.band === "BETA_SKEW_TAPER_HALF" && taper150.reason === "BETA_SKEW_TAPER" && Math.abs(taper150.postNetBetaPct - 150) <= 1e-6 && Math.abs(taper150.riskMultiplier - 0.4) <= 1e-6 &&
      !block200.allowed && block200.band === "BETA_SKEW_BLOCKED" && block200.reason === "BETA_SKEW_BLOCKED" && Math.abs(block200.postNetBetaPct + 200) <= 1e-6 && block200.riskMultiplier === 0 &&
      hedge.allowed && hedge.band === "HEDGE_BETA_RELIEF" && hedge.reason === null && Math.abs(hedge.riskMultiplier - 0.8) <= 1e-6 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invEq.allowed && invEq.band === "INVALID_BETA_INPUT" &&
      !invBeta.allowed && invBeta.band === "INVALID_BETA_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_BETA_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      beta95Passed = true;
      beta95Detail = "clear120=0.8x taper150=0.4x blk-200=0x hedge=0.8x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      beta95Detail = JSON.stringify({
        clear120: [clear120.band, clear120.postNetBetaPct],
        taper150: [taper150.band, taper150.postNetBetaPct, taper150.riskMultiplier],
        block200: [block200.band, block200.postNetBetaPct],
        hedge: [hedge.band, hedge.postNetBetaPct],
      });
    }
  } catch (e) {
    beta95Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 96: DirectionalBetaGuard 28-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe96Passed = false;
  let pipe96Detail = "";
  try {
    const full27 = { ...fx.full26, atrShock: fx.atrTaper };
    const combo28 = evaluatePreTradeAdmission({ ...full27, directionalBeta: fx.dbTaper });
    const combo27NoDb = evaluatePreTradeAdmission(full27);
    const dbOnly = evaluatePreTradeAdmission({ ...fx.baseInput, directionalBeta: fx.dbTaper });
    const dbBlk = evaluatePreTradeAdmission({ ...fx.baseInput, directionalBeta: fx.dbBlock });
    const dbInvBlk = evaluatePreTradeAdmission({ ...fx.baseInput, directionalBeta: fx.dbInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...fx.baseInput, directionalBeta: fx.dbInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({ ...fx.reduceBase, atrShock: fx.atrInvalid, directionalBeta: fx.dbInvalid });
    const legacy9 = evaluatePreTradeAdmission(fx.baseInput);
    if (
      combo28.allowed && combo28.evaluatedStages.length === 28 && combo28.directionalBetaBand === "BETA_SKEW_TAPER_HALF" &&
      Math.abs(combo28.finalOrderNotionalUsd - 20_000 * fx.expectedSStar) <= 1e-6 &&
      Math.abs(combo28.effectiveRiskMultiplier - fx.expectedMult28) <= 1e-6 &&
      Math.abs(combo28.effectiveRiskPerTradePct - 2.0 * fx.expectedMult28) <= 1e-6 &&
      combo27NoDb.allowed && combo27NoDb.evaluatedStages.length === 27 && combo27NoDb.directionalBetaBand === null &&
      Math.abs(combo27NoDb.effectiveRiskMultiplier - fx.expectedMult27) <= 1e-6 &&
      dbOnly.allowed && dbOnly.evaluatedStages.length === 10 && dbOnly.directionalBetaBand === "BETA_SKEW_TAPER_HALF" && Math.abs(dbOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !dbBlk.allowed && dbBlk.rejectedStage === "DIRECTIONAL_BETA" && dbBlk.reason === "BETA_SKEW_BLOCKED" && dbBlk.evaluatedStages.length === 2 && dbBlk.finalOrderNotionalUsd === 0 &&
      !dbInvBlk.allowed && dbInvBlk.rejectedStage === "DIRECTIONAL_BETA" && dbInvBlk.reason === "INVALID_BETA_PARAMS" && dbInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.directionalBetaBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.directionalBetaBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 19 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.directionalBetaBand === null
    ) {
      pipe96Passed = true;
      pipe96Detail = `combo28=${fx.expectedMult28.toFixed(6)}x($${(20_000 * fx.expectedSStar).toFixed(2)}) dbOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@19 compat=9/27`;
    } else {
      pipe96Detail = JSON.stringify({ combo28: combo28.evaluatedStages.length, dbBlk: dbBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe96Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 97: Liquidity-Depth & Volume-Participation Cap Guard Parity (TS == Kotlin)
  let vp97Passed = false;
  let vp97Detail = "";
  try {
    const clear2 = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 20_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      baseRiskMultiplier: 0.8,
    });
    const taper35 = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 35_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      baseRiskMultiplier: 0.8,
    });
    const block6 = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 60_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      baseRiskMultiplier: 0.8,
    });
    const capped = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 30_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      taperScale: 1.8,
    });
    const invVol = evaluateVolumeParticipationGuard({ orderNotionalUsd: 10_000, rollingBarDollarVolumeUsd: 0 });
    const invNotional = evaluateVolumeParticipationGuard({ orderNotionalUsd: Number.NaN, rollingBarDollarVolumeUsd: 1_000_000 });
    const invBounds = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 10_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      taperParticipationPct: 6.0,
      blockParticipationPct: 5.0,
    });
    const reduceEx = evaluateVolumeParticipationGuard({ orderNotionalUsd: -1, rollingBarDollarVolumeUsd: 0, isReduceOnly: true });
    const stopEx = evaluateVolumeParticipationGuard({ orderNotionalUsd: 500_000, rollingBarDollarVolumeUsd: 100_000, isStopExit: true });

    if (
      clear2.allowed && clear2.band === "CLEAR_VOLUME_PARTICIPATION" && clear2.reason === null && Math.abs(clear2.participationPct - 2.0) <= 1e-6 && Math.abs(clear2.riskMultiplier - 0.8) <= 1e-6 &&
      taper35.allowed && taper35.band === "VOLUME_IMPACT_TAPER_HALF" && taper35.reason === "VOLUME_IMPACT_TAPER" && Math.abs(taper35.participationPct - 3.5) <= 1e-6 && Math.abs(taper35.riskMultiplier - 0.4) <= 1e-6 &&
      !block6.allowed && block6.band === "VOLUME_IMPACT_BLOCKED" && block6.reason === "VOLUME_IMPACT_BLOCKED" && Math.abs(block6.participationPct - 6.0) <= 1e-6 && block6.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invVol.allowed && invVol.band === "INVALID_VOLUME_INPUT" &&
      !invNotional.allowed && invNotional.band === "INVALID_VOLUME_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_VOLUME_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      vp97Passed = true;
      vp97Detail = "clear2%=0.8x taper3.5%=0.4x blk6%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      vp97Detail = JSON.stringify({ clear2, taper35, block6, capped });
    }
  } catch (e) {
    vp97Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 98: VolumeParticipationGuard 29-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe98Passed = false;
  let pipe98Detail = "";
  try {
    const full28 = { ...fx.full26, atrShock: fx.atrTaper, directionalBeta: fx.dbTaper };
    const combo29 = evaluatePreTradeAdmission({ ...full28, volumeParticipation: fx.vpTaper });
    const combo28NoVp = evaluatePreTradeAdmission(full28);
    const vpOnly = evaluatePreTradeAdmission({ ...fx.baseInput, volumeParticipation: fx.vpTaper });
    const vpBlk = evaluatePreTradeAdmission({ ...fx.baseInput, volumeParticipation: fx.vpBlock });
    const vpInvBlk = evaluatePreTradeAdmission({ ...fx.baseInput, volumeParticipation: fx.vpInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...fx.baseInput, volumeParticipation: fx.vpInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({ ...fx.reduceBase, atrShock: fx.atrInvalid, directionalBeta: fx.dbInvalid, volumeParticipation: fx.vpInvalid });
    const legacy9 = evaluatePreTradeAdmission(fx.baseInput);
    if (
      combo29.allowed && combo29.evaluatedStages.length === 29 && combo29.volumeParticipationBand === "VOLUME_IMPACT_TAPER_HALF" &&
      Math.abs(combo29.finalOrderNotionalUsd - 20_000 * fx.expectedSStar) <= 1e-6 &&
      Math.abs(combo29.effectiveRiskMultiplier - fx.expectedMult29) <= 1e-6 &&
      Math.abs(combo29.effectiveRiskPerTradePct - 2.0 * fx.expectedMult29) <= 1e-6 &&
      combo28NoVp.allowed && combo28NoVp.evaluatedStages.length === 28 && combo28NoVp.volumeParticipationBand === null &&
      Math.abs(combo28NoVp.effectiveRiskMultiplier - fx.expectedMult28) <= 1e-6 &&
      vpOnly.allowed && vpOnly.evaluatedStages.length === 10 && vpOnly.volumeParticipationBand === "VOLUME_IMPACT_TAPER_HALF" && Math.abs(vpOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !vpBlk.allowed && vpBlk.rejectedStage === "VOLUME_PARTICIPATION" && vpBlk.reason === "VOLUME_IMPACT_BLOCKED" && vpBlk.evaluatedStages.length === 2 && vpBlk.finalOrderNotionalUsd === 0 &&
      !vpInvBlk.allowed && vpInvBlk.rejectedStage === "VOLUME_PARTICIPATION" && vpInvBlk.reason === "INVALID_VOLUME_PARAMS" && vpInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.volumeParticipationBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.volumeParticipationBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 20 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.volumeParticipationBand === null
    ) {
      pipe98Passed = true;
      pipe98Detail = `combo29=${fx.expectedMult29.toFixed(6)}x($${(20_000 * fx.expectedSStar).toFixed(2)}) vpOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@20 compat=9/28`;
    } else {
      pipe98Detail = JSON.stringify({ combo29: combo29.evaluatedStages.length, vpBlk: vpBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe98Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 99: Correlation-Cluster & Sector-Concentration Guard Parity (TS == Kotlin)
  let sc99Passed = false;
  let sc99Detail = "";
  try {
    const clear40 = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "crypto_major",
      existingPositions: [
        { cluster: "CRYPTO_MAJOR", notionalUsd: 20_000 },
        { cluster: "FX_G10", notionalUsd: 50_000 },
      ],
      candidateNotionalUsd: 20_000,
      baseRiskMultiplier: 0.8,
    });
    const taper50 = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "METALS",
      existingPositions: [{ cluster: "metals", notionalUsd: 30_000 }],
      candidateNotionalUsd: 20_000,
      baseRiskMultiplier: 0.8,
    });
    const block65 = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "US_EQUITY",
      existingPositions: [{ cluster: "US_EQUITY", notionalUsd: 45_000 }],
      candidateNotionalUsd: 20_000,
      baseRiskMultiplier: 0.8,
    });
    const capped = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "FX_G10",
      existingPositions: [{ cluster: "FX_G10", notionalUsd: 30_000 }],
      candidateNotionalUsd: 20_000,
      taperScale: 1.8,
    });
    const invCluster = evaluateSectorClusterGuard({ equity: 100_000, activeCluster: "   ", existingPositions: [], candidateNotionalUsd: 10_000 });
    const invEq = evaluateSectorClusterGuard({ equity: 0, activeCluster: "CRYPTO_MAJOR", existingPositions: [], candidateNotionalUsd: 10_000 });
    const invBounds = evaluateSectorClusterGuard({ equity: 100_000, activeCluster: "CRYPTO_MAJOR", existingPositions: [], candidateNotionalUsd: 10_000, taperClusterPct: 70, blockClusterPct: 60 });
    const reduceEx = evaluateSectorClusterGuard({ equity: Number.NaN, activeCluster: "", existingPositions: [], candidateNotionalUsd: -1, isReduceOnly: true });
    const stopEx = evaluateSectorClusterGuard({ equity: 100_000, activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 90_000 }], candidateNotionalUsd: 10_000, isStopExit: true });
    if (
      clear40.allowed && clear40.band === "CLEAR_CLUSTER_BALANCE" && clear40.reason === null && Math.abs(clear40.postClusterPct - 40) <= 1e-6 && Math.abs(clear40.riskMultiplier - 0.8) <= 1e-6 &&
      taper50.allowed && taper50.band === "CLUSTER_CAP_TAPER_HALF" && taper50.reason === "CLUSTER_CAP_TAPER" && Math.abs(taper50.postClusterPct - 50) <= 1e-6 && Math.abs(taper50.riskMultiplier - 0.4) <= 1e-6 &&
      !block65.allowed && block65.band === "CLUSTER_CAP_BLOCKED" && block65.reason === "CLUSTER_CAP_BLOCKED" && Math.abs(block65.postClusterPct - 65) <= 1e-6 && block65.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invCluster.allowed && invCluster.band === "INVALID_CLUSTER_INPUT" &&
      !invEq.allowed && invEq.band === "INVALID_CLUSTER_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_CLUSTER_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      sc99Passed = true;
      sc99Detail = "clear40%=0.8x taper50%=0.4x blk65%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      sc99Detail = JSON.stringify({ clear40, taper50, block65 });
    }
  } catch (e) {
    sc99Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 100: HISTORIC SectorClusterGuard 30-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe100Passed = false;
  let pipe100Detail = "";
  try {
    const scTaper = { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 30_000 }] }; // 30k+20k=50% -> TAPER
    const scBlock = { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 45_000 }] }; // 45k+20k=65% -> BLOCK
    const scInvalid = { activeCluster: "   ", existingPositions: [] };
    const full29 = { ...fx.full26, atrShock: fx.atrTaper, directionalBeta: fx.dbTaper, volumeParticipation: fx.vpTaper };
    const expectedMult30 = fx.expectedMult29 * 0.5;
    const combo30 = evaluatePreTradeAdmission({ ...full29, sectorCluster: scTaper });
    const combo29NoSc = evaluatePreTradeAdmission(full29);
    const scOnly = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scTaper });
    const scBlk = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scBlock });
    const scInvBlk = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({ ...fx.reduceBase, atrShock: fx.atrInvalid, directionalBeta: fx.dbInvalid, volumeParticipation: fx.vpInvalid, sectorCluster: scInvalid });
    const legacy9 = evaluatePreTradeAdmission(fx.baseInput);
    if (
      combo30.allowed && combo30.evaluatedStages.length === 30 && combo30.sectorClusterBand === "CLUSTER_CAP_TAPER_HALF" &&
      Math.abs(combo30.finalOrderNotionalUsd - 20_000 * fx.expectedSStar) <= 1e-6 &&
      Math.abs(combo30.effectiveRiskMultiplier - expectedMult30) <= 1e-6 &&
      Math.abs(combo30.effectiveRiskPerTradePct - 2.0 * expectedMult30) <= 1e-6 &&
      combo29NoSc.allowed && combo29NoSc.evaluatedStages.length === 29 && combo29NoSc.sectorClusterBand === null &&
      Math.abs(combo29NoSc.effectiveRiskMultiplier - fx.expectedMult29) <= 1e-6 &&
      scOnly.allowed && scOnly.evaluatedStages.length === 10 && scOnly.sectorClusterBand === "CLUSTER_CAP_TAPER_HALF" && Math.abs(scOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !scBlk.allowed && scBlk.rejectedStage === "SECTOR_CLUSTER" && scBlk.reason === "CLUSTER_CAP_BLOCKED" && scBlk.evaluatedStages.length === 2 && scBlk.finalOrderNotionalUsd === 0 &&
      !scInvBlk.allowed && scInvBlk.rejectedStage === "SECTOR_CLUSTER" && scInvBlk.reason === "INVALID_CLUSTER_PARAMS" && scInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.sectorClusterBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.sectorClusterBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 21 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.sectorClusterBand === null
    ) {
      pipe100Passed = true;
      pipe100Detail = `combo30=${expectedMult30.toFixed(6)}x($${(20_000 * fx.expectedSStar).toFixed(2)}) scOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@21 compat=9/29`;
    } else {
      pipe100Detail = JSON.stringify({ combo30: combo30.evaluatedStages.length, scBlk: scBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe100Detail = e instanceof Error ? e.message : String(e);
  }

  const wave91Checks = await runWave91ParityChecks();

  return [
    { id: "atr-shock-27-stage-admission-replay", name: "AtrShockGuard 27-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe94Passed, durationMs: 0, detail: pipe94Detail },
    { id: "directional-beta-guard-parity", name: "Exposure-Skew & Net-Directional Beta Cap Guard Parity (TS == Kotlin)", passed: beta95Passed, durationMs: 0, detail: beta95Detail },
    { id: "directional-beta-28-stage-admission-replay", name: "DirectionalBetaGuard 28-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe96Passed, durationMs: 0, detail: pipe96Detail },
    { id: "volume-participation-guard-parity", name: "Liquidity-Depth & Volume-Participation Cap Guard Parity (TS == Kotlin)", passed: vp97Passed, durationMs: 0, detail: vp97Detail },
    { id: "volume-participation-29-stage-admission-replay", name: "VolumeParticipationGuard 29-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe98Passed, durationMs: 0, detail: pipe98Detail },
    { id: "sector-cluster-guard-parity", name: "Correlation-Cluster & Sector-Concentration Guard Parity (TS == Kotlin)", passed: sc99Passed, durationMs: 0, detail: sc99Detail },
    { id: "sector-cluster-30-stage-admission-replay", name: "SectorClusterGuard 30-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe100Passed, durationMs: 0, detail: pipe100Detail },
    ...wave91Checks,
  ];
}
