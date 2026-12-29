/**
 * Wave 98 deterministic cross-platform risk-sizing parity checks (Checks 115+).
 * Wired via `runWave97ParityChecks()` (Wave 98, Cycle 553+).
 */
import {
  evaluateQuoteStalenessGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave98ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 115: Cross-Venue Quote-Staleness & Drift Guard Parity (TS == Kotlin)
  let qs115Passed = false;
  let qs115Detail = "";
  try {
    const clear = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_000, baseRiskMultiplier: 0.8 });
    const taperAge = evaluateQuoteStalenessGuard({ nowMs: 15_000, quoteMs: 11_000, baseRiskMultiplier: 0.8 });
    const taperDrift = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_500, venuePriceA: 100, venuePriceB: 100.3, baseRiskMultiplier: 0.8 });
    const blockedAge = evaluateQuoteStalenessGuard({ nowMs: 25_000, quoteMs: 10_000, baseRiskMultiplier: 0.8 });
    const blockedDrift = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_500, venuePriceA: 100, venuePriceB: 101 });
    const capped = evaluateQuoteStalenessGuard({ nowMs: 15_000, quoteMs: 11_000, taperScale: 1.8 });
    const invNegAge = evaluateQuoteStalenessGuard({ nowMs: 5_000, quoteMs: 9_000 });
    const invVenue = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_000, venuePriceA: 100 });
    const invBounds = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_000, taperMs: 5_000, blockMs: 2_000 });
    const reduceEx = evaluateQuoteStalenessGuard({ nowMs: 1_000, quoteMs: 5_000, isReduceOnly: true });
    const stopEx = evaluateQuoteStalenessGuard({ nowMs: 50_000, quoteMs: 1_000, isStopExit: true });
    if (
      clear.allowed && clear.band === "QUOTE_FRESH_CLEAR" && clear.reason === null && Math.abs(clear.ageMs - 1_000) <= 1e-6 && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      taperAge.allowed && taperAge.band === "STALE_QUOTE_TAPER_HALF" && taperAge.reason === "STALE_QUOTE_TAPER" && Math.abs(taperAge.riskMultiplier - 0.4) <= 1e-6 &&
      taperDrift.allowed && taperDrift.band === "STALE_QUOTE_TAPER_HALF" && taperDrift.driftBps > 20 && taperDrift.driftBps < 50 &&
      !blockedAge.allowed && blockedAge.band === "STALE_QUOTE_BLOCKED" && blockedAge.reason === "STALE_QUOTE_BLOCKED" && blockedAge.riskMultiplier === 0 &&
      !blockedDrift.allowed && blockedDrift.band === "STALE_QUOTE_BLOCKED" &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invNegAge.allowed && invNegAge.band === "INVALID_QUOTE_STALENESS_INPUT" &&
      !invVenue.allowed && invVenue.band === "INVALID_QUOTE_STALENESS_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_QUOTE_STALENESS_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      qs115Passed = true;
      qs115Detail = "fresh1s=0.8x age4s=0.4x drift30bp=0.4x blk15s/99bp=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      qs115Detail = JSON.stringify({ clear, taperAge, taperDrift, blockedAge, blockedDrift });
    }
  } catch (e) {
    qs115Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "quote-staleness-guard-parity",
      name: "Cross-Venue Quote-Staleness & Drift Guard Parity (TS == Kotlin)",
      passed: qs115Passed,
      durationMs: 0,
      detail: qs115Detail,
    },
  ];
}
