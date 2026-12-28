/**
 * Wave 67 deterministic cross-platform guard parity checks (Check 55+),
 * kept separate from `wave66-checks.ts` and `replay-checks.ts` (`<= 900` lines).
 */
import {
  evaluateNonWideningStopReprice,
  validateOcoBracketInvariant,
} from "../../packages/engines/execution/src/persistent-simulator.js";
import {
  computeCalibratedRiskMultiplier,
  evaluateCarryCostGuard,
  evaluateDepthImpactGuard,
  evaluateEquityCurveMaFilter,
  evaluateEventBlackoutGuard,
  evaluatePreTradeAdmission,
  evaluateRolloverAuctionGuard,
  evaluateSignalConfidenceCalibration,
  evaluateWalkForwardOverfitDecay,
  isUsEasternDstUtc,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave67ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 55: Signal Confidence Calibration & Multi-Agent Disagreement Dampener Parity (TS == Kotlin <= 1e-6)
  let confPassed = false;
  let confDetail = "";
  try {
    const mkVotes = (...stances: Array<"long" | "short" | "neutral">) =>
      stances.map((stance, idx) => ({ agent: `agent_${idx}`, stance }));

    const full = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 0.80,
      votes: mkVotes("long", "long", "long", "long"),
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const tapered = evaluateSignalConfidenceCalibration({
      proposedSide: "buy",
      rawConfidence: 0.65,
      votes: mkVotes("long", "long", "long", "neutral"),
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const bndLow = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 0.55,
      votes: mkVotes("long", "long"),
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const bndHigh = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 0.65,
      votes: mkVotes("long", "long"),
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const split = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 0.72,
      votes: mkVotes("long", "long", "short", "short"),
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const oppAlign = evaluateSignalConfidenceCalibration({
      proposedSide: "short",
      rawConfidence: 0.78,
      votes: mkVotes("short", "short", "short", "short"),
      regimeAlignment: "opposed",
      mtfAlignment: "opposed",
    });
    const reduceOnly = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: Number.NaN,
      votes: mkVotes("short", "short"),
      regimeAlignment: "opposed",
      mtfAlignment: "opposed",
      isReduceOnly: true,
    });
    const clampedHi = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 1.4,
      votes: mkVotes("long"),
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });

    if (
      full.band === "FULL_CONVICTION" && full.allowAutoEntry && !full.taperApplied && full.riskMultiplier === 1 &&
      tapered.band === "TAPERED_BAND" && tapered.reason === "CONFIDENCE_TAPER_APPLIED" &&
      Math.abs(tapered.calibratedConfidence - 0.625) <= 1e-6 && Math.abs(tapered.riskMultiplier - 0.6) <= 1e-6 &&
      bndLow.band === "TAPERED_BAND" && Math.abs(bndLow.riskMultiplier - 0.6) <= 1e-6 &&
      bndHigh.band === "FULL_CONVICTION" && bndHigh.riskMultiplier === 1 &&
      split.band === "BELOW_MIN_BLOCK" && !split.allowAutoEntry && Math.abs(split.calibratedConfidence - 0.545) <= 1e-6 &&
      oppAlign.band === "BELOW_MIN_BLOCK" && Math.abs(oppAlign.calibratedConfidence - 0.54) <= 1e-6 &&
      reduceOnly.band === "REDUCE_ONLY_EXEMPT" && reduceOnly.allowAutoEntry && reduceOnly.riskMultiplier === 1 &&
      clampedHi.rawConfidence === 1.0
    ) {
      confPassed = true;
      confDetail = `full=0.80(1.0x) neu1=0.625(0.6x) bnd=0.55/0.65 split=0.545(blk) oppAlign=0.54(blk) reduceOnly=ok`;
    } else {
      confDetail = JSON.stringify({ full: full.band, tapered: tapered.calibratedConfidence, split: split.calibratedConfidence, oppAlign: oppAlign.calibratedConfidence, reduceOnly: reduceOnly.band });
    }
  } catch (e) {
    confDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 56: Equity-Curve Moving-Average (ECMA) Regime Filter Parity (TS == Kotlin <= 1e-6)
  let ecmaPassed = false;
  let ecmaDetail = "";
  try {
    const warmup = evaluateEquityCurveMaFilter({ equityCurve: [100_000, 101_000, 102_000, 103_000], windowTrades: 5 });
    const above = evaluateEquityCurveMaFilter({ equityCurve: [Number.NaN, -500, 100_000, 101_000, 102_000, 103_000, 104_000], windowTrades: 5 });
    const below = evaluateEquityCurveMaFilter({ equityCurve: [104_000, 103_000, 102_000, 101_000, 99_000], windowTrades: 5 });
    const reclaimed = evaluateEquityCurveMaFilter({ equityCurve: [100_000, 100_000, 100_000, 100_000, 100_000], windowTrades: 5, priorBelowMa: true });
    const exempt = evaluateEquityCurveMaFilter({ equityCurve: [104_000, 103_000, 102_000, 101_000, 99_000], windowTrades: 5, isReduceOnly: true });

    if (
      !warmup.sampleSufficient && warmup.regime === "WARMUP_INSUFFICIENT" && warmup.movingAverage === null && warmup.riskMultiplier === 1 &&
      above.sampleSufficient && above.validPointCount === 5 && above.regime === "ABOVE_ECMA_NORMAL" &&
      Math.abs((above.movingAverage ?? 0) - 102_000) <= 1e-6 &&
      Math.abs((above.spreadPct ?? 0) - (2_000 / 102_000) * 100) <= 1e-6 &&
      below.regime === "BELOW_ECMA_TAPER" && below.reason === "ECMA_BELOW_MA_TAPER" && below.belowMa && below.taperApplied &&
      Math.abs((below.movingAverage ?? 0) - 101_800) <= 1e-6 && Math.abs(below.riskMultiplier - 0.5) <= 1e-6 &&
      reclaimed.regime === "RECLAIMED_NORMAL" && reclaimed.reason === "ECMA_RECLAIMED" && reclaimed.reclaimed && reclaimed.riskMultiplier === 1 &&
      exempt.regime === "REDUCE_ONLY_EXEMPT" && exempt.belowMa && !exempt.taperApplied && exempt.riskMultiplier === 1
    ) {
      ecmaPassed = true;
      ecmaDetail = `warm=4/5(1.0x) above=104K/102K(1.0x) below=99K/101.8K(0.5x) reclaim=100K(1.0x) reduceOnly=ok`;
    } else {
      ecmaDetail = JSON.stringify({ warmup: warmup.regime, above: above.movingAverage, below: below.riskMultiplier, reclaimed: reclaimed.regime, exempt: exempt.regime });
    }
  } catch (e) {
    ecmaDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 57: Combined Walk-Forward, ECMA, Confidence-Calibration & OCO Non-Widening Replay Audit (TS == Kotlin <= 1e-6)
  let replay67Passed = false;
  let replay67Detail = "";
  try {
    const pairs = (w: number, l: number, n: number) => Array.from({ length: n * 2 }, (_, i) => (i % 2 === 0 ? w : l));
    const wf = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: pairs(2.0, -1.0, 10),
      outOfSampleRMultiples: pairs(1.4, -1.0, 5),
    });
    const ecmaDown = evaluateEquityCurveMaFilter({
      equityCurve: [104_000, 103_000, 102_000, 101_000, 99_000],
      windowTrades: 5,
      baseRiskMultiplier: wf.riskMultiplier,
    });
    const confTap = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 0.65,
      votes: [
        { agent: "analyst", stance: "long" },
        { agent: "regime", stance: "long" },
        { agent: "mtf", stance: "long" },
        { agent: "risk", stance: "neutral" },
      ],
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const confBlk = evaluateSignalConfidenceCalibration({
      proposedSide: "long",
      rawConfidence: 0.72,
      votes: [
        { agent: "analyst", stance: "long" },
        { agent: "regime", stance: "long" },
        { agent: "mtf", stance: "short" },
        { agent: "risk", stance: "short" },
      ],
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const effRisk = ecmaDown.riskMultiplier * confTap.riskMultiplier;

    const brkOk = validateOcoBracketInvariant({ side: "buy", entryPrice: 50_000, markPrice: 50_000, quantity: 1, takeProfitPrice: 51_000, stopLossPrice: 49_500 });
    const slWiden = evaluateNonWideningStopReprice({ side: "buy", currentStopPrice: 49_500, proposedStopPrice: 49_200, markPrice: 52_000 });
    const slTighten = evaluateNonWideningStopReprice({ side: "buy", currentStopPrice: 49_500, proposedStopPrice: 50_040, markPrice: 52_000 });
    const tp1Part = validateOcoBracketInvariant({ side: "buy", entryPrice: 50_000, markPrice: 51_000, quantity: 1, takeProfitPrice: 51_000, stopLossPrice: 49_500, triggeredLeg: "tp", triggeredFillQty: 0.5 });
    const tp2Full = validateOcoBracketInvariant({ side: "buy", entryPrice: 50_000, markPrice: 52_000, quantity: 0.5, takeProfitPrice: 52_000, stopLossPrice: 50_040, triggeredLeg: "tp", triggeredFillQty: 0.5 });
    const ecmaRec = evaluateEquityCurveMaFilter({
      equityCurve: [99_000, 100_000, 100_500, 101_000, 102_000],
      windowTrades: 5,
      priorBelowMa: true,
    });

    if (
      wf.reason === "OVERFIT_DECAY_TAPER" && Math.abs(wf.riskMultiplier - 0.5) <= 1e-6 &&
      ecmaDown.regime === "BELOW_ECMA_TAPER" && Math.abs(ecmaDown.riskMultiplier - 0.25) <= 1e-6 &&
      confTap.band === "TAPERED_BAND" && Math.abs(effRisk - 0.15) <= 1e-6 &&
      confBlk.band === "BELOW_MIN_BLOCK" && !confBlk.allowAutoEntry &&
      brkOk.valid && Math.abs((brkOk.rewardToRisk ?? 0) - 2.0) <= 1e-6 &&
      !slWiden.allowed && slWiden.reason === "STOP_WIDENING_FORBIDDEN" &&
      slTighten.allowed && Math.abs(slTighten.improvementUsdPerUnit - 540) <= 1e-6 &&
      !tp1Part.shouldCancelSibling && Math.abs(tp1Part.siblingNextQty - 0.5) <= 1e-6 &&
      tp2Full.shouldCancelSibling && tp2Full.siblingNextQty === 0 &&
      ecmaRec.regime === "RECLAIMED_NORMAL" && ecmaRec.reclaimed && ecmaRec.riskMultiplier === 1
    ) {
      replay67Passed = true;
      replay67Detail = `wf=0.5x->ecma=0.25x->conf=0.15x split=blk slWiden=blk slBe=+540 tp1=0.5/tp2=0 reclaim=1.0x`;
    } else {
      replay67Detail = JSON.stringify({ wf: wf.riskMultiplier, ecmaDown: ecmaDown.riskMultiplier, effRisk, slWiden: slWiden.reason, tp1: tp1Part.siblingNextQty, tp2: tp2Full.siblingNextQty, rec: ecmaRec.regime });
    }
  } catch (e) {
    replay67Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 58: Composite Admission Calibration Helper Parity (TS == Kotlin <= 1e-6)
  let compPassed = false;
  let compDetail = "";
  try {
    const pairs = (w: number, l: number, n: number) => Array.from({ length: n * 2 }, (_, i) => (i % 2 === 0 ? w : l));
    const votes = (...stances: Array<"long" | "short" | "neutral">) =>
      stances.map((stance, idx) => ({ agent: `agent_${idx}`, stance }));
    const eqDown = [104_000, 103_000, 102_000, 101_000, 99_000];
    const eqWarm = [100_000, 101_000, 102_000];
    const isStrong = pairs(2.0, -1.0, 10);
    const oosDecay = pairs(1.4, -1.0, 5);
    const oosNeg = pairs(0.5, -1.0, 5);

    const tripleTaper = computeCalibratedRiskMultiplier({
      proposedSide: "long",
      rawConfidence: 0.65,
      votes: votes("long", "long", "long", "neutral"),
      inSampleRMultiples: isStrong,
      outOfSampleRMultiples: oosDecay,
      equityCurve: eqDown,
      ecmaWindowTrades: 5,
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const warmScaled = computeCalibratedRiskMultiplier({
      proposedSide: "long",
      rawConfidence: 0.80,
      votes: votes("long", "long", "long", "long"),
      inSampleRMultiples: pairs(2.0, -1.0, 5),
      outOfSampleRMultiples: [],
      equityCurve: eqWarm,
      ecmaWindowTrades: 5,
      baseRiskMultiplier: 0.8,
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const wfWins = computeCalibratedRiskMultiplier({
      proposedSide: "long",
      rawConfidence: 0.50,
      votes: votes("long", "short"),
      inSampleRMultiples: isStrong,
      outOfSampleRMultiples: oosNeg,
      equityCurve: eqDown,
      ecmaWindowTrades: 5,
    });
    const confWins = computeCalibratedRiskMultiplier({
      proposedSide: "long",
      rawConfidence: 0.72,
      votes: votes("long", "long", "short", "short"),
      inSampleRMultiples: isStrong,
      outOfSampleRMultiples: oosDecay,
      equityCurve: eqDown,
      ecmaWindowTrades: 5,
      regimeAlignment: "aligned",
      mtfAlignment: "aligned",
    });
    const zeroBase = computeCalibratedRiskMultiplier({
      proposedSide: "long",
      rawConfidence: 0.80,
      votes: votes("long", "long"),
      inSampleRMultiples: pairs(2.0, -1.0, 5),
      outOfSampleRMultiples: [],
      equityCurve: eqWarm,
      ecmaWindowTrades: 5,
      baseRiskMultiplier: 0,
    });
    const reduceExempt = computeCalibratedRiskMultiplier({
      proposedSide: "long",
      rawConfidence: Number.NaN,
      votes: votes("short", "short"),
      inSampleRMultiples: isStrong,
      outOfSampleRMultiples: oosNeg,
      equityCurve: eqDown,
      ecmaWindowTrades: 5,
      baseRiskMultiplier: 0,
      regimeAlignment: "opposed",
      mtfAlignment: "opposed",
      isReduceOnly: true,
    });

    const tripleOk =
      tripleTaper.allowed && tripleTaper.taperApplied && !tripleTaper.exemptedReduceOnly &&
      tripleTaper.blockingStage === null && tripleTaper.blockingReason === null &&
      Math.abs(tripleTaper.effectiveRiskMultiplier - 0.15) <= 1e-6 &&
      tripleTaper.activeReasons.join(",") === "OVERFIT_DECAY_TAPER,ECMA_BELOW_MA_TAPER,CONFIDENCE_TAPER_APPLIED";
    const warmOk =
      warmScaled.allowed && !warmScaled.taperApplied && warmScaled.blockingStage === null &&
      Math.abs(warmScaled.effectiveRiskMultiplier - 0.8) <= 1e-6 &&
      warmScaled.activeReasons.join(",") === "INSUFFICIENT_SAMPLE";
    const wfOk =
      !wfWins.allowed && wfWins.effectiveRiskMultiplier === 0 && !wfWins.taperApplied &&
      wfWins.blockingStage === "WALK_FORWARD" && wfWins.blockingReason === "OOS_NEGATIVE_EDGE";
    const confOk =
      !confWins.allowed && confWins.effectiveRiskMultiplier === 0 && !confWins.taperApplied &&
      confWins.blockingStage === "CONFIDENCE_CALIBRATION" && confWins.blockingReason === "LOW_CALIBRATED_CONFIDENCE";
    const baseOk =
      !zeroBase.allowed && zeroBase.effectiveRiskMultiplier === 0 && !zeroBase.taperApplied &&
      zeroBase.blockingStage === "BASE_RISK" && zeroBase.blockingReason === "ZERO_BASE_RISK_MULTIPLIER" &&
      zeroBase.activeReasons.join(",") === "INSUFFICIENT_SAMPLE,ZERO_BASE_RISK_MULTIPLIER";
    const exemptOk =
      reduceExempt.allowed && reduceExempt.exemptedReduceOnly && !reduceExempt.taperApplied &&
      reduceExempt.blockingStage === null && reduceExempt.blockingReason === null &&
      Math.abs(reduceExempt.effectiveRiskMultiplier - 1.0) <= 1e-6 && reduceExempt.activeReasons.length === 0;

    if (tripleOk && warmOk && wfOk && confOk && baseOk && exemptOk) {
      compPassed = true;
      compDetail = `triple=0.15x warm=0.8x prec=WF>CONF>BASE(0x) reduceOnly=1.0x`;
    } else {
      compDetail = JSON.stringify({ tripleOk, warmOk, wfOk, confOk, baseOk, exemptOk, eff: tripleTaper.effectiveRiskMultiplier, wfStage: wfWins.blockingStage, confStage: confWins.blockingStage, baseStage: zeroBase.blockingStage });
    }
  } catch (e) {
    compDetail = e instanceof Error ? e.message : String(e);
  }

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

  return [
    {
      id: "signal-confidence-calibration",
      name: "Signal Confidence Calibration & Multi-Agent Disagreement Dampener Parity (TS == Kotlin)",
      passed: confPassed,
      durationMs: 0,
      detail: confDetail,
    },
    {
      id: "ecma-regime-filter",
      name: "Equity-Curve Moving-Average (ECMA) Regime Filter Parity (TS == Kotlin)",
      passed: ecmaPassed,
      durationMs: 0,
      detail: ecmaDetail,
    },
    {
      id: "walkforward-oco-ecma-confidence-replay",
      name: "Walk-Forward, OCO Non-Widening, ECMA & Confidence-Calibration Replay Audit (TS == Kotlin)",
      passed: replay67Passed,
      durationMs: 0,
      detail: replay67Detail,
    },
    {
      id: "composite-calibrated-risk-multiplier",
      name: "Composite Admission Calibration Helper Parity (TS == Kotlin)",
      passed: compPassed,
      durationMs: 0,
      detail: compDetail,
    },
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
  ];
}
