/**
 * Rollover-auction & 13-stage pipeline replay checks (Checks 64-65)
 * extracted from `scripts/chaos/wave70-checks.ts` (Wave 109, Cycle 611).
 */
import {
  evaluatePreTradeAdmission,
  evaluateRolloverAuctionGuard,
  isUsEasternDstUtc,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export function runWave70RolloverChecks(): ChaosCheckEntry[] {
  // Check 64: Session-Open Auction & Daily FX Rollover Illiquidity Guard Parity (TS == Kotlin <= 1e-6)
  let roll64Passed = false;
  let roll64Detail = "";
  try {
    const min = 60_000;
    const fxHard = evaluateRolloverAuctionGuard({ assetClass: "fx", nowMs: 1_784_152_800_000 });
    const fxPreBuf = evaluateRolloverAuctionGuard({ assetClass: "fx", nowMs: 1_784_152_320_000, baseRiskMultiplier: 0.8 });
    const fxPostBuf = evaluateRolloverAuctionGuard({ assetClass: "fx", nowMs: 1_784_153_880_000 });
    const fxClear = evaluateRolloverAuctionGuard({ assetClass: "fx", nowMs: 1_784_154_060_000 });
    const metalsHard = evaluateRolloverAuctionGuard({ assetClass: "metals", nowMs: 1_784_152_500_000 });
    const eqEst = evaluateRolloverAuctionGuard({ assetClass: "equity", nowMs: 1_768_487_520_000 });
    const eqEdt = evaluateRolloverAuctionGuard({ assetClass: "equity", nowMs: 1_784_122_320_000 });
    const eqEdtPost = evaluateRolloverAuctionGuard({ assetClass: "equity", nowMs: 1_784_122_680_000 });
    const eqEdtClear = evaluateRolloverAuctionGuard({ assetClass: "equity", nowMs: 1_784_125_920_000 });
    const eqSat = evaluateRolloverAuctionGuard({ assetClass: "equity", nowMs: 1_784_381_520_000 });
    const cryptoClear = evaluateRolloverAuctionGuard({ assetClass: "crypto", nowMs: 1_784_152_800_000 });
    const reduceEx = evaluateRolloverAuctionGuard({ assetClass: "fx", nowMs: 1_784_152_800_000, baseRiskMultiplier: 0, isReduceOnly: true });
    const stopEx = evaluateRolloverAuctionGuard({ assetClass: "equity", nowMs: 1_784_122_320_000, isStopExit: true });

    if (
      !fxHard.allowed && fxHard.band === "HARD_BLOCK" && fxHard.reason === "FX_ROLLOVER_ILLIQUIDITY_BLOCK" && fxHard.remainingWindowMs === 15 * min &&
      fxPreBuf.allowed && fxPreBuf.taperApplied && fxPreBuf.remainingWindowMs === 3 * min && Math.abs(fxPreBuf.riskMultiplier - 0.4) <= 1e-6 &&
      fxPostBuf.allowed && fxPostBuf.taperApplied && fxPostBuf.remainingWindowMs === 2 * min &&
      fxClear.allowed && fxClear.band === "CLEAR" &&
      !metalsHard.allowed && metalsHard.remainingWindowMs === 20 * min &&
      !eqEst.allowed && !eqEst.isUsEasternDst && eqEst.reason === "EQUITY_OPEN_AUCTION_BLOCK" && eqEst.remainingWindowMs === 3 * min &&
      !eqEdt.allowed && eqEdt.isUsEasternDst && eqEdt.reason === "EQUITY_OPEN_AUCTION_BLOCK" && eqEdt.remainingWindowMs === 3 * min &&
      eqEdtPost.allowed && eqEdtPost.taperApplied && eqEdtPost.reason === "EQUITY_OPEN_AUCTION_TAPER" && Math.abs(eqEdtPost.riskMultiplier - 0.5) <= 1e-6 &&
      eqEdtClear.allowed && eqEdtClear.band === "CLEAR" &&
      eqSat.allowed && eqSat.band === "CLEAR" &&
      cryptoClear.allowed && cryptoClear.band === "CLEAR" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inHardBlock && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.inHardBlock && stopEx.band === "EXIT_EXEMPT" &&
      !isUsEasternDstUtc(1_772_953_199_000) && isUsEasternDstUtc(1_772_953_200_000) &&
      isUsEasternDstUtc(1_793_512_799_000) && !isUsEasternDstUtc(1_793_512_800_000)
    ) {
      roll64Passed = true;
      roll64Detail = `fx=22:00blk(15m)/21:52(0.4x) eqEST/EDT=09:32blk/09:38(0.5x)/sat=ok dst=ok crypto=ok exit=1.0x`;
    } else {
      roll64Detail = JSON.stringify({ fxHard: fxHard.band, fxPreBuf: fxPreBuf.riskMultiplier, eqEst: [eqEst.allowed, eqEst.isUsEasternDst], eqEdt: [eqEdt.allowed, eqEdt.isUsEasternDst] });
    }
  } catch (e) {
    roll64Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 65: RolloverAuction + DepthImpact + Carry + Macro-Event 13-Stage Pipeline Replay Parity (TS == Kotlin <= 1e-6)
  let pipe65Passed = false;
  let pipe65Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (FX pre-rollover buffer taper 0.5x)
    const tRollTail = 1_784_153_400_000; // 2026-07-15T22:10:00Z (outside SESSION_BLACKOUT, inside ROLLOVER_AUCTION)
    const tEqOpen = 1_784_122_320_000; // 2026-07-15T13:32:00Z (09:32 EDT equity opening auction)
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
    const combo13 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      carryCost: { assetClass: "crypto", side: "long", expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    });
    const rolloverOnly = evaluatePreTradeAdmission({ ...baseInput, rolloverAuction: { assetClass: "fx" } });
    const fxTailBlk = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: tRollTail - 3_600_000,
      nowMs: tRollTail,
      quoteTimestampMs: tRollTail - 1_000,
      rolloverAuction: { assetClass: "fx" },
    });
    const eqOpenBlk = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "NASDAQ:AAPL",
      sessionStartMs: tEqOpen - 3_600_000,
      nowMs: tEqOpen,
      quoteTimestampMs: tEqOpen - 1_000,
      rolloverAuction: { assetClass: "equity" },
    });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: tRollTail - 3_600_000,
      nowMs: tRollTail,
      quoteTimestampMs: tRollTail - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: tRollTail }],
      rolloverAuction: { assetClass: "fx" },
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combo13.allowed && combo13.evaluatedStages.length === 13 &&
      combo13.eventBlackoutBand === "BUFFER_TAPER" && combo13.rolloverAuctionBand === "BUFFER_TAPER" &&
      combo13.carryBand === "CARRY_EDGE_TAPER" && combo13.depthImpactBand === "DEPTH_CAPPED" &&
      Math.abs(combo13.finalOrderNotionalUsd - 15_000) <= 1e-6 &&
      Math.abs(combo13.effectiveRiskMultiplier - 0.09375) <= 1e-6 &&
      Math.abs(combo13.effectiveRiskPerTradePct - 0.1875) <= 1e-6 &&
      rolloverOnly.allowed && rolloverOnly.evaluatedStages.length === 10 &&
      Math.abs(rolloverOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !fxTailBlk.allowed && fxTailBlk.rejectedStage === "ROLLOVER_AUCTION" && fxTailBlk.reason === "FX_ROLLOVER_ILLIQUIDITY_BLOCK" &&
      fxTailBlk.evaluatedStages.length === 2 && fxTailBlk.rolloverAuctionBand === "HARD_BLOCK" && fxTailBlk.finalOrderNotionalUsd === 0 &&
      !eqOpenBlk.allowed && eqOpenBlk.rejectedStage === "ROLLOVER_AUCTION" && eqOpenBlk.reason === "EQUITY_OPEN_AUCTION_BLOCK" &&
      eqOpenBlk.evaluatedStages.length === 2 && eqOpenBlk.rolloverAuctionBand === "HARD_BLOCK" &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.eventBlackoutBand === "EXIT_EXEMPT" && reduceEx.rolloverAuctionBand === "EXIT_EXEMPT" &&
      reduceEx.effectiveRiskMultiplier === 1 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 4 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.rolloverAuctionBand === null && legacy9.finalOrderNotionalUsd === 20_000
    ) {
      pipe65Passed = true;
      pipe65Detail = `combo13=0.09375x($15K/0.1875%) fxTail22:10=blk@2 eqOpen09:32=blk@2 rollOnly=1.0%@10 reduceOnly=1.0x@4 legacy=9`;
    } else {
      pipe65Detail = JSON.stringify({
        combo13: [combo13.allowed, combo13.evaluatedStages.length, combo13.effectiveRiskMultiplier, combo13.rolloverAuctionBand],
        fxTail: [fxTailBlk.rejectedStage, fxTailBlk.reason, fxTailBlk.evaluatedStages.length],
        eqOpen: [eqOpenBlk.rejectedStage, eqOpenBlk.reason],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.rolloverAuctionBand],
      });
    }
  } catch (e) {
    pipe65Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "rollover-auction-guard-parity",
      name: "Session-Open Auction & Daily FX Rollover Illiquidity Guard Parity (TS == Kotlin)",
      passed: roll64Passed,
      durationMs: 0,
      detail: roll64Detail,
    },
    {
      id: "rollover-depth-carry-event-admission-pipeline-replay",
      name: "RolloverAuction + DepthImpact + Carry + Macro-Event 13-Stage Pipeline Replay (TS == Kotlin)",
      passed: pipe65Passed,
      durationMs: 0,
      detail: pipe65Detail,
    },
  ];
}
