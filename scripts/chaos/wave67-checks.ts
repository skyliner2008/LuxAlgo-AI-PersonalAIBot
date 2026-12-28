/**
 * Wave 67 deterministic cross-platform guard parity checks (Check 55+),
 * kept separate from `wave66-checks.ts` and `replay-checks.ts` (`<= 900` lines).
 */
import { evaluateSignalConfidenceCalibration } from "../../packages/llm-router/src/index.js";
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

  return [
    {
      id: "signal-confidence-calibration",
      name: "Signal Confidence Calibration & Multi-Agent Disagreement Dampener Parity (TS == Kotlin)",
      passed: confPassed,
      durationMs: 0,
      detail: confDetail,
    },
  ];
}
