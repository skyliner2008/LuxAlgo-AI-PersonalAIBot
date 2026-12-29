/**
 * Wave 97 deterministic cross-platform risk-sizing parity checks (Checks 113+).
 * Wired via `runWave96ParityChecks()` (Wave 97, Cycle 548+).
 */
import {
  evaluateGapShockGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave97ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 113: Liquidity-Gap & Price-Jump Shock Guard Parity (TS == Kotlin)
  let gs113Passed = false;
  let gs113Detail = "";
  try {
    const clear = evaluateGapShockGuard({ openPrice: 101.0, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const boundary = evaluateGapShockGuard({ openPrice: 101.5, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const taper = evaluateGapShockGuard({ openPrice: 98.0, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const blocked = evaluateGapShockGuard({ openPrice: 103.0, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const capped = evaluateGapShockGuard({ openPrice: 102.0, prevClose: 100.0, atr: 1.0, taperScale: 1.8 });
    const invPrice = evaluateGapShockGuard({ openPrice: 0, prevClose: 100.0, atr: 1.0 });
    const invAtr = evaluateGapShockGuard({ openPrice: 101.0, prevClose: 100.0, atr: -1.0 });
    const invBounds = evaluateGapShockGuard({ openPrice: 101.0, prevClose: 100.0, atr: 1.0, taperMultiple: 3.0, blockMultiple: 2.0 });
    const reduceEx = evaluateGapShockGuard({ openPrice: 0, prevClose: 0, atr: 0, isReduceOnly: true });
    const stopEx = evaluateGapShockGuard({ openPrice: 200.0, prevClose: 100.0, atr: 1.0, isStopExit: true });
    if (
      clear.allowed && clear.band === "GAP_CLEAR" && clear.reason === null && Math.abs(clear.gapAtrMultiple - 1.0) <= 1e-6 && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      boundary.allowed && boundary.band === "GAP_CLEAR" && Math.abs(boundary.gapAtrMultiple - 1.5) <= 1e-6 &&
      taper.allowed && taper.band === "GAP_SHOCK_TAPER_HALF" && taper.reason === "GAP_SHOCK_TAPER" && Math.abs(taper.gapAtrMultiple - 2.0) <= 1e-6 && Math.abs(taper.riskMultiplier - 0.4) <= 1e-6 &&
      !blocked.allowed && blocked.band === "GAP_SHOCK_BLOCKED" && blocked.reason === "GAP_SHOCK_BLOCKED" && Math.abs(blocked.gapAtrMultiple - 3.0) <= 1e-6 && blocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invPrice.allowed && invPrice.band === "INVALID_GAP_SHOCK_INPUT" && invPrice.reason === "INVALID_GAP_SHOCK_PARAMS" &&
      !invAtr.allowed && invAtr.band === "INVALID_GAP_SHOCK_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_GAP_SHOCK_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      gs113Passed = true;
      gs113Detail = "1.0x=0.8x bound1.5x=ok taper2.0x=0.4x blk3.0x=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      gs113Detail = JSON.stringify({ clear, boundary, taper, blocked });
    }
  } catch (e) {
    gs113Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "gap-shock-guard-parity",
      name: "Liquidity-Gap & Price-Jump Shock Guard Parity (TS == Kotlin)",
      passed: gs113Passed,
      durationMs: 0,
      detail: gs113Detail,
    },
  ];
}
