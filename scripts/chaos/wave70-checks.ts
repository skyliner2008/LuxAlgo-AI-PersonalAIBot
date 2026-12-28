/**
 * Wave 70/71 deterministic cross-platform guard & pipeline replay checks (Checks 59-64)
 * extracted from `scripts/chaos/wave67-checks.ts` (Wave 72, Cycle 419).
 */
import { evaluateCarryCostGuard, evaluateDepthImpactGuard, evaluateEventBlackoutGuard, evaluatePreTradeAdmission, evaluateRolloverAuctionGuard, isUsEasternDstUtc } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave70ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 59: Funding-Rate & Overnight Swap Carry Guard Parity (TS == Kotlin <= 1e-6)
  let carryPassed = false;
  let carryDetail = "";
  try {
    const perpBlock = evaluateCarryCostGuard({ assetClass: "crypto", side: "long", expectedHoldHours: 48, expectedTpBps: 60, fundingRateBpsPer8h: 5 });
    const perpCredit = evaluateCarryCostGuard({ assetClass: "crypto", side: "short", expectedHoldHours: 48, expectedTpBps: 60, fundingRateBpsPer8h: 5 });
    const perpTaper = evaluateCarryCostGuard({ assetClass: "crypto", side: "buy", expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 });
    const fxNorm = evaluateCarryCostGuard({ assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4 });
    const fxTriple = evaluateCarryCostGuard({ assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true });
    const bndTaper = evaluateCarryCostGuard({ assetClass: "crypto", side: "long", expectedHoldHours: 8, expectedTpBps: 100, fundingRateBpsPer8h: 15 });
    const bndBlock = evaluateCarryCostGuard({ assetClass: "crypto", side: "long", expectedHoldHours: 8, expectedTpBps: 100, fundingRateBpsPer8h: 35 });
    const eqZero = evaluateCarryCostGuard({ assetClass: "equity", side: "long", expectedHoldHours: 72, expectedTpBps: 40, fundingRateBpsPer8h: 20, overnightSwapBpsPerNight: 10 });
    const reduceOk = evaluateCarryCostGuard({ assetClass: "fx", side: "long", expectedHoldHours: 48, expectedTpBps: 0, overnightSwapBpsPerNight: 20, isTripleSwapDay: true, baseRiskMultiplier: 0, isReduceOnly: true });

    if (
      !perpBlock.allowed && perpBlock.band === "CARRY_EDGE_BLOCK" && perpBlock.reason === "CARRY_EROSION_BLOCK" && perpBlock.carryEvents === 6 && Math.abs(perpBlock.edgeErosionRatio - 0.5) <= 1e-6 && perpBlock.riskMultiplier === 0 &&
      perpCredit.allowed && perpCredit.band === "CARRY_CREDIT" && Math.abs(perpCredit.signedCarryBps - -30) <= 1e-6 && perpCredit.adverseCarryBps === 0 && perpCredit.riskMultiplier === 1 &&
      perpTaper.allowed && perpTaper.band === "CARRY_EDGE_TAPER" && perpTaper.taperApplied && Math.abs(perpTaper.edgeErosionRatio - 0.1875) <= 1e-6 && Math.abs(perpTaper.riskMultiplier - 0.5) <= 1e-6 &&
      fxNorm.allowed && fxNorm.band === "CARRY_EDGE_TAPER" && fxNorm.carryEvents === 1 && Math.abs(fxNorm.edgeErosionRatio - 0.16) <= 1e-6 &&
      !fxTriple.allowed && fxTriple.band === "CARRY_EDGE_BLOCK" && fxTriple.carryEvents === 3 && Math.abs(fxTriple.edgeErosionRatio - 0.48) <= 1e-6 &&
      bndTaper.band === "CARRY_EDGE_TAPER" && Math.abs(bndTaper.riskMultiplier - 0.5) <= 1e-6 &&
      bndBlock.band === "CARRY_EDGE_BLOCK" && !bndBlock.allowed &&
      eqZero.allowed && eqZero.band === "NO_CARRY_DRAG" && eqZero.carryEvents === 0 &&
      reduceOk.allowed && reduceOk.exemptedReduceOnly && reduceOk.band === "REDUCE_ONLY_EXEMPT" && reduceOk.riskMultiplier === 1
    ) {
      carryPassed = true;
      carryDetail = `perp48h=50%(blk) short=-30bp(cred) perp24h=18.75%(0.5x) fx=16%/3x48%(blk) bnd=15%/35% eq=0 reduceOnly=1.0x`;
    } else {
      carryDetail = JSON.stringify({ perpBlock: perpBlock.band, perpCredit: perpCredit.band, fxNorm: fxNorm.edgeErosionRatio, fxTriple: fxTriple.edgeErosionRatio, bndTaper: bndTaper.band, bndBlock: bndBlock.band });
    }
  } catch (e) {
    carryDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 60: Macro-Event Blackout Window Guard Parity (TS == Kotlin <= 1e-6)
  let evtPassed = false;
  let evtDetail = "";
  try {
    const t0 = 1_766_000_000_000;
    const min = 60_000;
    const cpiEvt = { kind: "CPI" as const, timestampMs: t0 };
    const fomcEvt = { kind: "fomc", timestampMs: t0 + 15 * min };
    const nfpEvt = { kind: "NFP" as const, timestampMs: t0 };

    const cpiHard = evaluateEventBlackoutGuard({ nowMs: t0 - 15 * min, events: [cpiEvt] });
    const cpiBufPre = evaluateEventBlackoutGuard({ nowMs: t0 - 30 * min, events: [cpiEvt], baseRiskMultiplier: 0.8 });
    const cpiBufPost = evaluateEventBlackoutGuard({ nowMs: t0 + 50 * min, events: [cpiEvt] });
    const cpiClear = evaluateEventBlackoutGuard({ nowMs: t0 + 51 * min, events: [cpiEvt] });
    const overlap = evaluateEventBlackoutGuard({ nowMs: t0 - 10 * min, events: [fomcEvt, cpiEvt] });
    const reduceEx = evaluateEventBlackoutGuard({ nowMs: t0, events: [nfpEvt], baseRiskMultiplier: 0, isReduceOnly: true });
    const stopEx = evaluateEventBlackoutGuard({ nowMs: t0, events: [nfpEvt], isStopExit: true });
    const customBuf0 = evaluateEventBlackoutGuard({ nowMs: t0 - 11 * min, events: [{ kind: "OTHER", timestampMs: t0, preBlockMin: 10, postBlockMin: 10, bufferMin: 0 }] });

    if (
      !cpiHard.allowed && cpiHard.band === "HARD_BLOCK" && cpiHard.reason === "MACRO_EVENT_HARD_BLOCK" && cpiHard.matchedEventKind === "CPI" && cpiHard.remainingWindowMs === 35 * min && cpiHard.riskMultiplier === 0 &&
      cpiBufPre.allowed && cpiBufPre.band === "BUFFER_TAPER" && cpiBufPre.taperApplied && Math.abs(cpiBufPre.riskMultiplier - 0.4) <= 1e-6 && cpiBufPre.remainingWindowMs === 80 * min &&
      cpiBufPost.allowed && cpiBufPost.band === "BUFFER_TAPER" && cpiBufPost.remainingWindowMs === 0 &&
      cpiClear.allowed && cpiClear.band === "CLEAR" && cpiClear.riskMultiplier === 1 &&
      !overlap.allowed && overlap.matchedEventKind === "FOMC" && overlap.remainingWindowMs === 70 * min &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inHardBlock && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.inHardBlock && stopEx.band === "EXIT_EXEMPT" &&
      customBuf0.allowed && customBuf0.band === "CLEAR"
    ) {
      evtPassed = true;
      evtDetail = `cpiHard=-15m(0x) cpiBuf=-30m(0.4x)/+50m(0.5x) overlap=FOMC(70m>CPI) clear=+51m reduce/stop=1.0x`;
    } else {
      evtDetail = JSON.stringify({ cpiHard: cpiHard.band, cpiBufPre: cpiBufPre.riskMultiplier, overlap: overlap.matchedEventKind, overlapRem: overlap.remainingWindowMs, reduceEx: reduceEx.band, customBuf0: customBuf0.band });
    }
  } catch (e) {
    evtDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 61: Carry + Macro-Event Pre-Trade Admission Pipeline Integration & Replay Parity (TS == Kotlin <= 1e-6)
  let pipe61Passed = false;
  let pipe61Detail = "";
  try {
    const t0 = 1_766_000_000_000;
    const min = 60_000;
    const baseInput = {
      symbol: "BINANCE:BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 10_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0,
      sessionStartMs: t0 - 3_600_000,
      nowMs: t0 - 30 * min,
      quoteTimestampMs: t0 - 30 * min - 1_000,
    };
    const combinedTaper = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: t0 }],
      carryCost: {
        assetClass: "crypto",
        side: "long",
        expectedHoldHours: 24,
        expectedTpBps: 80,
        fundingRateBpsPer8h: 5,
      },
    });
    const freezeBlock = evaluatePreTradeAdmission({
      ...baseInput,
      nowMs: t0,
      quoteTimestampMs: t0 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: t0 }],
      carryCost: {
        assetClass: "crypto",
        side: "long",
        expectedHoldHours: 24,
        expectedTpBps: 80,
        fundingRateBpsPer8h: 5,
      },
    });
    const carryBlock = evaluatePreTradeAdmission({
      ...baseInput,
      nowMs: t0 + 90 * min,
      quoteTimestampMs: t0 + 90 * min - 1_000,
      macroEvents: [{ kind: "CPI", timestampMs: t0 }],
      carryCost: {
        assetClass: "fx",
        side: "long",
        expectedHoldHours: 24,
        expectedTpBps: 25,
        overnightSwapBpsPerNight: 4,
        isTripleSwapDay: true,
      },
    });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      nowMs: t0,
      quoteTimestampMs: t0 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: t0 }],
      carryCost: {
        assetClass: "fx",
        side: "long",
        expectedHoldHours: 24,
        expectedTpBps: 25,
        overnightSwapBpsPerNight: 4,
        isTripleSwapDay: true,
      },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combinedTaper.allowed &&
      combinedTaper.evaluatedStages.length === 11 &&
      combinedTaper.eventBlackoutBand === "BUFFER_TAPER" &&
      combinedTaper.carryBand === "CARRY_EDGE_TAPER" &&
      Math.abs(combinedTaper.effectiveRiskMultiplier - 0.25) <= 1e-6 &&
      Math.abs(combinedTaper.effectiveRiskPerTradePct - 0.5) <= 1e-6 &&
      !freezeBlock.allowed &&
      freezeBlock.rejectedStage === "MACRO_EVENT_BLACKOUT" &&
      freezeBlock.reason === "MACRO_EVENT_HARD_BLOCK" &&
      freezeBlock.evaluatedStages.length === 2 &&
      freezeBlock.eventBlackoutBand === "HARD_BLOCK" &&
      !carryBlock.allowed &&
      carryBlock.rejectedStage === "CARRY_COST" &&
      carryBlock.reason === "CARRY_EROSION_BLOCK" &&
      carryBlock.evaluatedStages.length === 11 &&
      carryBlock.eventBlackoutBand === "CLEAR" &&
      carryBlock.carryBand === "CARRY_EDGE_BLOCK" &&
      reduceEx.allowed &&
      reduceEx.exemptedReduceOnly &&
      reduceEx.effectiveRiskMultiplier === 1 &&
      reduceEx.evaluatedStages.length === 3 &&
      legacy9.allowed &&
      legacy9.evaluatedStages.length === 9 &&
      legacy9.evaluatedStages[8] === "HWM_THROTTLE"
    ) {
      pipe61Passed = true;
      pipe61Detail = `combo=0.25x(0.5%) freeze=blk@2 carry3x=blk@11 reduceOnly=1.0x@3 legacy=9`;
    } else {
      pipe61Detail = JSON.stringify({
        combo: [combinedTaper.allowed, combinedTaper.evaluatedStages.length, combinedTaper.effectiveRiskMultiplier, combinedTaper.eventBlackoutBand, combinedTaper.carryBand],
        freeze: [freezeBlock.rejectedStage, freezeBlock.evaluatedStages.length],
        carry: [carryBlock.rejectedStage, carryBlock.evaluatedStages.length, carryBlock.carryBand],
        reduce: [reduceEx.allowed, reduceEx.exemptedReduceOnly, reduceEx.evaluatedStages.length],
        legacy: legacy9.evaluatedStages.length,
      });
    }
  } catch (e) {
    pipe61Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 62: Liquidity-Tier Orderbook Depth Impact Guard Parity (TS == Kotlin <= 1e-6)
  let depth62Passed = false;
  let depth62Detail = "";
  try {
    const t1Ok = evaluateDepthImpactGuard({ tier: "TIER_1", orderNotionalUsd: 10_000, topOfBookDepthUsd: 100_000 });
    const t2Taper = evaluateDepthImpactGuard({ tier: "tier_2", orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000 });
    const t3Block = evaluateDepthImpactGuard({ tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000 });
    const t3Cap = evaluateDepthImpactGuard({ tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true });
    const bpsBlock = evaluateDepthImpactGuard({ tier: "TIER_3", orderNotionalUsd: 10_000, topOfBookDepthUsd: 100_000, blockImpactBps: 15 });
    const emptyBook = evaluateDepthImpactGuard({ tier: "TIER_1", orderNotionalUsd: 5_000, topOfBookDepthUsd: 0 });
    const passive = evaluateDepthImpactGuard({ tier: "TIER_3", orderNotionalUsd: 50_000, topOfBookDepthUsd: 0, orderType: "limit" });
    const reduceEx = evaluateDepthImpactGuard({ tier: "TIER_3", orderNotionalUsd: 50_000, topOfBookDepthUsd: 100_000, isReduceOnly: true });

    if (
      t1Ok.allowed && t1Ok.band === "DEPTH_ACCEPTABLE" && Math.abs(t1Ok.estimatedImpactBps - (1 + 8 * Math.sqrt(0.1))) <= 1e-6 && t1Ok.riskMultiplier === 1 &&
      t2Taper.allowed && t2Taper.taperApplied && t2Taper.band === "DEPTH_IMPACT_TAPER" && t2Taper.reason === "IMPACT_BPS_TAPER" && Math.abs(t2Taper.finalNotionalUsd - 10_000) <= 1e-6 && Math.abs(t2Taper.riskMultiplier - 0.5) <= 1e-6 &&
      !t3Block.allowed && t3Block.band === "DEPTH_IMPACT_BLOCK" && t3Block.reason === "TOP_OF_BOOK_SHARE_EXCEEDED" && t3Block.finalNotionalUsd === 0 &&
      t3Cap.allowed && t3Cap.clampedToDepthCap && t3Cap.band === "DEPTH_CAPPED" && t3Cap.reason === "DEPTH_IMPACT_CAPPED" && Math.abs(t3Cap.finalNotionalUsd - 15_000) <= 1e-6 && Math.abs(t3Cap.riskMultiplier - 0.75) <= 1e-6 &&
      !bpsBlock.allowed && bpsBlock.band === "DEPTH_IMPACT_BLOCK" && bpsBlock.reason === "IMPACT_BPS_EXCEEDED" &&
      !emptyBook.allowed && emptyBook.band === "NO_LIQUIDITY_BLOCK" && emptyBook.reason === "EMPTY_ORDERBOOK_DEPTH" &&
      passive.allowed && passive.band === "PASSIVE_LIMIT" && passive.estimatedImpactBps === 0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.band === "REDUCE_ONLY_EXEMPT" && reduceEx.finalNotionalUsd === 50_000 && reduceEx.riskMultiplier === 1
    ) {
      depth62Passed = true;
      depth62Detail = `t1=ok(3.53bp) t2=0.5x($10K) t3=blk/cap($15K) bps=blk empty=blk limit=0bp reduceOnly=1.0x`;
    } else {
      depth62Detail = JSON.stringify({ t1: t1Ok.band, t2: [t2Taper.band, t2Taper.finalNotionalUsd], t3: t3Block.reason, cap: t3Cap.finalNotionalUsd, bps: bpsBlock.reason, empty: emptyBook.band });
    }
  } catch (e) {
    depth62Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 63: DepthImpact + Carry + Macro-Event Admission Pipeline Replay Parity (TS == Kotlin <= 1e-6)
  let pipe63Passed = false;
  let pipe63Detail = "";
  try {
    const t0 = 1_766_000_000_000;
    const min = 60_000;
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
      sessionStartMs: t0 - 3_600_000,
      nowMs: t0 - 30 * min,
      quoteTimestampMs: t0 - 30 * min - 1_000,
    };
    const comboCap = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: t0 }],
      carryCost: { assetClass: "crypto", side: "long", expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    });
    const depthBlk = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: t0 }],
      carryCost: { assetClass: "crypto", side: "long", expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000 },
    });
    const emptyBlk = evaluatePreTradeAdmission({
      ...baseInput,
      depthImpact: { tier: "TIER_1", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
    });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      nowMs: t0,
      quoteTimestampMs: t0 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: t0 }],
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      comboCap.allowed && comboCap.evaluatedStages.length === 12 &&
      comboCap.eventBlackoutBand === "BUFFER_TAPER" && comboCap.carryBand === "CARRY_EDGE_TAPER" && comboCap.depthImpactBand === "DEPTH_CAPPED" &&
      Math.abs(comboCap.finalOrderNotionalUsd - 15_000) <= 1e-6 &&
      Math.abs(comboCap.effectiveRiskMultiplier - 0.1875) <= 1e-6 &&
      Math.abs(comboCap.effectiveRiskPerTradePct - 0.375) <= 1e-6 &&
      !depthBlk.allowed && depthBlk.rejectedStage === "DEPTH_IMPACT" && depthBlk.reason === "TOP_OF_BOOK_SHARE_EXCEEDED" &&
      depthBlk.evaluatedStages.length === 12 && depthBlk.depthImpactBand === "DEPTH_IMPACT_BLOCK" && depthBlk.finalOrderNotionalUsd === 0 &&
      !emptyBlk.allowed && emptyBlk.rejectedStage === "DEPTH_IMPACT" && emptyBlk.reason === "EMPTY_ORDERBOOK_DEPTH" &&
      emptyBlk.evaluatedStages.length === 10 && emptyBlk.depthImpactBand === "NO_LIQUIDITY_BLOCK" &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.effectiveRiskMultiplier === 1 &&
      reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 3 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.depthImpactBand === null && legacy9.finalOrderNotionalUsd === 20_000
    ) {
      pipe63Passed = true;
      pipe63Detail = `combo=0.1875x($15K/0.375%) blk=share@12 empty=blk@10 reduceOnly=1.0x@3($20K) legacy=9`;
    } else {
      pipe63Detail = JSON.stringify({ combo: [comboCap.allowed, comboCap.evaluatedStages.length, comboCap.finalOrderNotionalUsd, comboCap.effectiveRiskMultiplier], blk: [depthBlk.rejectedStage, depthBlk.evaluatedStages.length], empty: [emptyBlk.rejectedStage, emptyBlk.evaluatedStages.length] });
    }
  } catch (e) {
    pipe63Detail = e instanceof Error ? e.message : String(e);
  }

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
      id: "carry-cost-guard-parity",
      name: "Funding-Rate & Overnight Swap Carry Guard Parity (TS == Kotlin)",
      passed: carryPassed,
      durationMs: 0,
      detail: carryDetail,
    },
    {
      id: "event-blackout-guard-parity",
      name: "Macro-Event Blackout Window Guard Parity (TS == Kotlin)",
      passed: evtPassed,
      durationMs: 0,
      detail: evtDetail,
    },
    {
      id: "carry-event-admission-pipeline-replay",
      name: "Carry + Macro-Event Pre-Trade Admission Pipeline Replay (TS == Kotlin)",
      passed: pipe61Passed,
      durationMs: 0,
      detail: pipe61Detail,
    },
    {
      id: "depth-impact-guard-parity",
      name: "Liquidity-Tier Orderbook Depth Impact Guard Parity (TS == Kotlin)",
      passed: depth62Passed,
      durationMs: 0,
      detail: depth62Detail,
    },
    {
      id: "depth-carry-event-admission-pipeline-replay",
      name: "DepthImpact + Carry + Macro-Event Admission Pipeline Replay (TS == Kotlin)",
      passed: pipe63Passed,
      durationMs: 0,
      detail: pipe63Detail,
    },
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
