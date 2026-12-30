/**
 * Checks 109–110 extracted from `scripts/chaos/wave93-checks.ts`
 * (Wave 110, Cycle 616) — strict acyclic DAG, zero test drift.
 */
import {
  evaluateFundingCarryGuard,
  evaluatePreTradeAdmission,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export function runWave93FundingChecks(): ChaosCheckEntry[] {
  // Check 109: Funding-Rate Carry & Borrow-Cost Guard Parity (TS == Kotlin)
  let fc109Passed = false;
  let fc109Detail = "";
  try {
    const longClear = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 5, baseRiskMultiplier: 0.8 });
    const shortEarned = evaluateFundingCarryGuard({ side: "short", signedRateBpsPer8h: 25, baseRiskMultiplier: 0.8 });
    const longTaper = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 15, baseRiskMultiplier: 0.8 });
    const shortBlocked = evaluateFundingCarryGuard({ side: "short", signedRateBpsPer8h: -35, baseRiskMultiplier: 0.8 });
    const capped = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 20, taperScale: 1.8 });
    const invSide = evaluateFundingCarryGuard({ side: "flat" as "long", signedRateBpsPer8h: 5 });
    const invRate = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: Number.NaN });
    const invBounds = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 5, taperBps: 40, blockBps: 20 });
    const reduceEx = evaluateFundingCarryGuard({ side: "" as "long", signedRateBpsPer8h: Number.NaN, isReduceOnly: true });
    const stopEx = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 50, isStopExit: true });
    if (
      longClear.allowed && longClear.band === "CARRY_CLEAR" && longClear.reason === null && Math.abs(longClear.riskMultiplier - 0.8) <= 1e-6 &&
      shortEarned.allowed && shortEarned.band === "CARRY_CLEAR" && Math.abs(shortEarned.adverseCarryBps - (-25)) <= 1e-6 && Math.abs(shortEarned.riskMultiplier - 0.8) <= 1e-6 &&
      longTaper.allowed && longTaper.band === "ADVERSE_CARRY_TAPER_HALF" && longTaper.reason === "ADVERSE_CARRY_TAPER" && Math.abs(longTaper.riskMultiplier - 0.4) <= 1e-6 &&
      !shortBlocked.allowed && shortBlocked.band === "EXTREME_CARRY_BLOCKED" && shortBlocked.reason === "EXTREME_CARRY_BLOCKED" && shortBlocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invSide.allowed && invSide.band === "INVALID_FUNDING_CARRY_INPUT" && invSide.reason === "INVALID_FUNDING_CARRY_PARAMS" &&
      !invRate.allowed && invRate.band === "INVALID_FUNDING_CARRY_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_FUNDING_CARRY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      fc109Passed = true;
      fc109Detail = "L5=0.8x S+25=0.8x(earn) L15=0.4x S-35=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      fc109Detail = JSON.stringify({ longClear, shortEarned, longTaper, shortBlocked });
    }
  } catch (e) {
    fc109Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 110: FundingCarryGuard 35-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe110Passed = false;
  let pipe110Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000, baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const fcClear = { signedRateBpsPer8h: 5 };
    const fcTaper = { signedRateBpsPer8h: 15 };
    const fcBlocked = { signedRateBpsPer8h: 35 };
    const fcInvalid = { signedRateBpsPer8h: Number.NaN };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult34 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full34 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 },
      portfolioVolBudget: {
        existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
        candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
      },
      adaptiveKelly: { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 },
      lossStreak: { closedTradePnls: [50, -10, 0, -20, -5] },
      weekendGap: {},
      slippageBudget: { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 },
      marginBuffer: { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: tRollBuf - 180_000 },
      profitLock: { intradayPeakEquity: 100_500 },
      orderChurn: { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] },
      atrShock: { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 },
      volumeParticipation: { rollingBarDollarVolumeUsd: 600_000 },
      sectorCluster: { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 30_000 }] },
      tailCvar: { returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0] },
      drawdownVelocity: { peakEquity: 100_000, currentEquity: 96_000, elapsedHours: 2.0 },
      sessionLiquidity: { assetClass: "fx" },
      basisDeviation: { lastPrice: 50_100, markPrice: 50_000 },
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo35 = evaluatePreTradeAdmission({ ...full34, fundingCarry: fcClear });
    const combo34NoFc = evaluatePreTradeAdmission(full34);
    const fcOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcTaper });
    const fcBlk = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcBlocked });
    const fcInvBlk = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput, symbol: "OANDA:EURUSD", sessionStartMs: sat1200 - 3_600_000, nowMs: sat1200, quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }], rolloverAuction: { assetClass: "fx" },
      spreadVelocity: { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")] },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 },
      lossStreak: { closedTradePnls: [10, Number.NaN] }, weekendGap: {},
      slippageBudget: { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 },
      marginBuffer: { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: Number.NaN }, profitLock: { intradayPeakEquity: Number.NaN },
      orderChurn: { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long", openedAtMs: Number.NaN }] },
      atrShock: { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 10_000, side: "long", beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" },
      volumeParticipation: { rollingBarDollarVolumeUsd: 0 }, sectorCluster: { activeCluster: "   ", existingPositions: [] },
      tailCvar: { returnsPct: [Number.NaN] }, drawdownVelocity: { peakEquity: 0, currentEquity: 90_000, elapsedHours: 1.0 },
      sessionLiquidity: { assetClass: "   " }, basisDeviation: { lastPrice: Number.NaN, markPrice: 50_000 },
      fundingCarry: fcInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo35.allowed && combo35.evaluatedStages.length === 35 && combo35.fundingCarryBand === "CARRY_CLEAR" &&
      Math.abs(combo35.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo35.effectiveRiskMultiplier - expectedMult34) <= 1e-6 &&
      combo34NoFc.allowed && combo34NoFc.evaluatedStages.length === 34 && combo34NoFc.fundingCarryBand === null &&
      fcOnlyTaper.allowed && fcOnlyTaper.evaluatedStages.length === 10 && fcOnlyTaper.fundingCarryBand === "ADVERSE_CARRY_TAPER_HALF" && Math.abs(fcOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !fcBlk.allowed && fcBlk.rejectedStage === "FUNDING_CARRY" && fcBlk.reason === "EXTREME_CARRY_BLOCKED" && fcBlk.evaluatedStages.length === 2 && fcBlk.finalOrderNotionalUsd === 0 &&
      !fcInvBlk.allowed && fcInvBlk.rejectedStage === "FUNDING_CARRY" && fcInvBlk.reason === "INVALID_FUNDING_CARRY_PARAMS" && fcInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.fundingCarryBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.fundingCarryBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 26 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.fundingCarryBand === null
    ) {
      pipe110Passed = true;
      pipe110Detail = `combo35=${expectedMult34.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@26 compat=9/34`;
    } else {
      pipe110Detail = JSON.stringify({ combo35: combo35.evaluatedStages.length, fcBlk: fcBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe110Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "funding-carry-guard-parity",
      name: "Funding-Rate Carry & Borrow-Cost Guard Parity (TS == Kotlin)",
      passed: fc109Passed,
      durationMs: 0,
      detail: fc109Detail,
    },
    {
      id: "funding-carry-35-stage-admission-replay",
      name: "FundingCarryGuard 35-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe110Passed,
      durationMs: 0,
      detail: pipe110Detail,
    },
  ];
}
