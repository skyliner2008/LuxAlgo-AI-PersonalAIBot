/**
 * Wave 67 deterministic cross-platform guard parity checks (Check 55+),
 * kept separate from `wave66-checks.ts` and `replay-checks.ts` (`<= 900` lines).
 */
import {
  evaluateEquityCurveMaFilter,
  evaluateSignalConfidenceCalibration,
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
  ];
}
