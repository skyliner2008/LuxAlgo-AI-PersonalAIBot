/**
 * Extracted Slippage-Budget checks (Checks 81–82) from `scripts/chaos/wave79-checks.ts`
 * (Wave 122, Cycle 676) to keep both chaos modules cleanly below 360 lines.
 */
import {
  evaluatePreTradeAdmission,
  evaluateSlippageBudgetGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave79SlippageParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 81: Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard Parity (TS == Kotlin <= 1e-6)
  let slip81Passed = false;
  let slip81Detail = "";
  try {
    const clrExact = evaluateSlippageBudgetGuard({ entrySlippageBps: 10, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4, baseRiskMultiplier: 0.8 });
    const tapJust = evaluateSlippageBudgetGuard({ entrySlippageBps: 12, exitSlippageBps: 14, expectedTpEdgeBps: 100, roundTripFeeBps: 4, baseRiskMultiplier: 0.8 });
    const tapExact45 = evaluateSlippageBudgetGuard({ entrySlippageBps: 20, exitSlippageBps: 25, expectedTpEdgeBps: 100, roundTripFeeBps: 4 });
    const blkOver45 = evaluateSlippageBudgetGuard({ entrySlippageBps: 21, exitSlippageBps: 25, expectedTpEdgeBps: 100, roundTripFeeBps: 4 });
    const blkNegEdge = evaluateSlippageBudgetGuard({ entrySlippageBps: 10, exitSlippageBps: 10, expectedTpEdgeBps: 100, roundTripFeeBps: 85 });
    const capNoUp = evaluateSlippageBudgetGuard({ entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, taperScale: 1.8 });
    const invNan = evaluateSlippageBudgetGuard({ entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 });
    const invZeroEdge = evaluateSlippageBudgetGuard({ entrySlippageBps: 5, exitSlippageBps: 5, expectedTpEdgeBps: 0 });
    const invNegSlip = evaluateSlippageBudgetGuard({ entrySlippageBps: -1, exitSlippageBps: 5, expectedTpEdgeBps: 100 });
    const invBadThr = evaluateSlippageBudgetGuard({ entrySlippageBps: 5, exitSlippageBps: 5, expectedTpEdgeBps: 100, taperRatioThreshold: 0.5, blockRatioThreshold: 0.4 });
    const reduceEx = evaluateSlippageBudgetGuard({ entrySlippageBps: Number.NaN, exitSlippageBps: -5, expectedTpEdgeBps: 0, isReduceOnly: true });
    const stopEx = evaluateSlippageBudgetGuard({ entrySlippageBps: 50, exitSlippageBps: 50, expectedTpEdgeBps: 100, isStopExit: true });

    if (
      clrExact.allowed && clrExact.band === "CLEAR_FULL" && clrExact.reason === null &&
      Math.abs(clrExact.slippageToEdgeRatio - 0.25) <= 1e-6 && Math.abs(clrExact.netEdgeBps - 71) <= 1e-6 &&
      Math.abs(clrExact.riskMultiplier - 0.8) <= 1e-6 &&
      tapJust.allowed && tapJust.band === "SLIPPAGE_TAPER_HALF" && tapJust.reason === "SLIPPAGE_BUDGET_TAPER" &&
      Math.abs(tapJust.slippageToEdgeRatio - 0.26) <= 1e-6 && Math.abs(tapJust.netEdgeBps - 70) <= 1e-6 &&
      Math.abs(tapJust.riskMultiplier - 0.4) <= 1e-6 &&
      tapExact45.allowed && tapExact45.band === "SLIPPAGE_TAPER_HALF" && Math.abs(tapExact45.slippageToEdgeRatio - 0.45) <= 1e-6 &&
      Math.abs(tapExact45.scaleFactor - 0.5) <= 1e-6 && Math.abs(tapExact45.netEdgeBps - 51) <= 1e-6 &&
      !blkOver45.allowed && blkOver45.band === "SLIPPAGE_BUDGET_BLOCKED" && blkOver45.reason === "SLIPPAGE_BUDGET_EXCEEDED" &&
      Math.abs(blkOver45.slippageToEdgeRatio - 0.46) <= 1e-6 && blkOver45.riskMultiplier === 0 &&
      !blkNegEdge.allowed && blkNegEdge.band === "SLIPPAGE_BUDGET_BLOCKED" && blkNegEdge.reason === "NEGATIVE_NET_EDGE_BLOCK" &&
      Math.abs(blkNegEdge.netEdgeBps - -5) <= 1e-6 &&
      capNoUp.allowed && capNoUp.band === "SLIPPAGE_TAPER_HALF" && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_SLIPPAGE_INPUT" && invNan.reason === "INVALID_SLIPPAGE_PARAMS" &&
      !invZeroEdge.allowed && invZeroEdge.band === "INVALID_SLIPPAGE_INPUT" &&
      !invNegSlip.allowed && invNegSlip.band === "INVALID_SLIPPAGE_INPUT" &&
      !invBadThr.allowed && invBadThr.band === "INVALID_SLIPPAGE_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      slip81Passed = true;
      slip81Detail = `r25=0.8x(net71) r26=0.4x(net70) r45=0.5x(net51) r46=blk negEdge(-5)=blk cap1.8->1.0x inv=4xblk exit=1.0x`;
    } else {
      slip81Detail = JSON.stringify({
        clrExact: [clrExact.band, clrExact.slippageToEdgeRatio, clrExact.netEdgeBps],
        tapJust: [tapJust.band, tapJust.riskMultiplier],
        blkOver45: [blkOver45.band, blkOver45.reason],
        blkNegEdge: [blkNegEdge.band, blkNegEdge.reason, blkNegEdge.netEdgeBps],
      });
    }
  } catch (e) {
    slip81Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 82: SlippageBudgetGuard 21-Stage Admission Pipeline Replay Audit (TS == Kotlin <= 1e-6)
  let pipe82Passed = false;
  let pipe82Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000,
      nowMs: tRollBuf,
      quoteTimestampMs: tRollBuf - 1_000,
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
    const sbBlkOver = { entrySlippageBps: 21, exitSlippageBps: 25, expectedTpEdgeBps: 100, roundTripFeeBps: 4 };
    const sbBlkNeg = { entrySlippageBps: 10, exitSlippageBps: 10, expectedTpEdgeBps: 100, roundTripFeeBps: 85 };
    const sbInvalid = { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult20 = 0.01171875 * expectedSStar * 0.5625 * 0.5;
    const expectedMult21 = expectedMult20 * 0.5;

    const combo21 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo20NoSb = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const sbOnly = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbTaper });
    const sbOverBlk = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbBlkOver });
    const sbNegBlk = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbBlkNeg });
    const sbInvBlk = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: sat1200 - 3_600_000,
      nowMs: sat1200,
      quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5SatEvents },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: akInvalid,
      lossStreak: lsInvalid,
      weekendGap: {},
      slippageBudget: sbInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,LOSS_STREAK,WEEKEND_GAP,SLIPPAGE_BUDGET,DAILY_ACTIVITY_LOCK";

    if (
      combo21.allowed && combo21.evaluatedStages.length === 21 &&
      combo21.slippageBudgetBand === "SLIPPAGE_TAPER_HALF" &&
      combo21.weekendGapBand === "CRYPTO_24_7_CLEAR" &&
      Math.abs(combo21.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo21.effectiveRiskMultiplier - expectedMult21) <= 1e-6 &&
      Math.abs(combo21.effectiveRiskPerTradePct - 2.0 * expectedMult21) <= 1e-6 &&
      combo20NoSb.allowed && combo20NoSb.evaluatedStages.length === 20 && combo20NoSb.slippageBudgetBand === null &&
      Math.abs(combo20NoSb.effectiveRiskMultiplier - expectedMult20) <= 1e-6 &&
      sbOnly.allowed && sbOnly.evaluatedStages.length === 10 && sbOnly.slippageBudgetBand === "SLIPPAGE_TAPER_HALF" &&
      Math.abs(sbOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !sbOverBlk.allowed && sbOverBlk.rejectedStage === "SLIPPAGE_BUDGET" && sbOverBlk.reason === "SLIPPAGE_BUDGET_EXCEEDED" &&
      sbOverBlk.slippageBudgetBand === "SLIPPAGE_BUDGET_BLOCKED" && sbOverBlk.evaluatedStages.length === 2 && sbOverBlk.finalOrderNotionalUsd === 0 &&
      !sbNegBlk.allowed && sbNegBlk.rejectedStage === "SLIPPAGE_BUDGET" && sbNegBlk.reason === "NEGATIVE_NET_EDGE_BLOCK" &&
      sbNegBlk.evaluatedStages.length === 2 &&
      !sbInvBlk.allowed && sbInvBlk.rejectedStage === "SLIPPAGE_BUDGET" && sbInvBlk.reason === "INVALID_SLIPPAGE_PARAMS" &&
      sbInvBlk.slippageBudgetBand === "INVALID_SLIPPAGE_INPUT" && sbInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.slippageBudgetBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.slippageBudgetBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.slippageBudgetBand === null
    ) {
      pipe82Passed = true;
      pipe82Detail = `combo21=${expectedMult21.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) sbOnly=1.0%@10 over/neg/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@12 compat=9/20`;
    } else {
      pipe82Detail = JSON.stringify({
        combo21: [combo21.allowed, combo21.evaluatedStages.length, combo21.slippageBudgetBand, combo21.effectiveRiskMultiplier],
        sbOverBlk: [sbOverBlk.rejectedStage, sbOverBlk.reason, sbOverBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.slippageBudgetBand],
      });
    }
  } catch (e) {
    pipe82Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "slippage-budget-guard-parity",
      name: "Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard Parity (TS == Kotlin)",
      passed: slip81Passed,
      durationMs: 0,
      detail: slip81Detail,
    },
    {
      id: "slippage-budget-21-stage-admission-replay",
      name: "SlippageBudgetGuard 21-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe82Passed,
      durationMs: 0,
      detail: pipe82Detail,
    },
  ];
}
