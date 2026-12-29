/**
 * Wave 99 deterministic cross-platform risk-sizing parity checks (Checks 117+).
 * Wired via `runWave98ParityChecks()` (Wave 99, Cycle 558+).
 */
import {
  evaluateFillLatencyGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave99ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 117: Fill-Latency & Execution-Slippage Anomaly Guard Parity (TS == Kotlin)
  let fl117Passed = false;
  let fl117Detail = "";
  try {
    const clear = evaluateFillLatencyGuard({ fillLatencyMs: 250, realizedSlippageBps: 5, baseRiskMultiplier: 0.8 });
    const boundary = evaluateFillLatencyGuard({ fillLatencyMs: 500, realizedSlippageBps: 10, baseRiskMultiplier: 0.8 });
    const taperLat = evaluateFillLatencyGuard({ fillLatencyMs: 900, baseRiskMultiplier: 0.8 });
    const taperSlip = evaluateFillLatencyGuard({ fillLatencyMs: 150, realizedSlippageBps: 15, baseRiskMultiplier: 0.8 });
    const blockedLat = evaluateFillLatencyGuard({ fillLatencyMs: 2_500, baseRiskMultiplier: 0.8 });
    const blockedSlip = evaluateFillLatencyGuard({ fillLatencyMs: 150, realizedSlippageBps: 30 });
    const capped = evaluateFillLatencyGuard({ fillLatencyMs: 900, taperScale: 1.8 });
    const invLat = evaluateFillLatencyGuard({ fillLatencyMs: -5 });
    const invSlip = evaluateFillLatencyGuard({ fillLatencyMs: 100, realizedSlippageBps: Number.NaN });
    const invBounds = evaluateFillLatencyGuard({ fillLatencyMs: 100, taperLatencyMs: 1_500, blockLatencyMs: 1_000 });
    const reduceEx = evaluateFillLatencyGuard({ fillLatencyMs: -10, isReduceOnly: true });
    const stopEx = evaluateFillLatencyGuard({ fillLatencyMs: 9_999, realizedSlippageBps: 80, isStopExit: true });
    if (
      clear.allowed && clear.band === "FILL_LATENCY_CLEAR" && clear.reason === null && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      boundary.allowed && boundary.band === "FILL_LATENCY_CLEAR" &&
      taperLat.allowed && taperLat.band === "FILL_LATENCY_TAPER_HALF" && taperLat.reason === "FILL_LATENCY_TAPER" && Math.abs(taperLat.riskMultiplier - 0.4) <= 1e-6 &&
      taperSlip.allowed && taperSlip.band === "FILL_LATENCY_TAPER_HALF" && Math.abs(taperSlip.riskMultiplier - 0.4) <= 1e-6 &&
      !blockedLat.allowed && blockedLat.band === "FILL_LATENCY_BLOCKED" && blockedLat.reason === "FILL_LATENCY_BLOCKED" && blockedLat.riskMultiplier === 0 &&
      !blockedSlip.allowed && blockedSlip.band === "FILL_LATENCY_BLOCKED" &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invLat.allowed && invLat.band === "INVALID_FILL_LATENCY_INPUT" && invLat.reason === "INVALID_FILL_LATENCY_PARAMS" &&
      !invSlip.allowed && invSlip.band === "INVALID_FILL_LATENCY_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_FILL_LATENCY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      fl117Passed = true;
      fl117Detail = "250ms/5bp=0.8x bound500/10=ok 900ms/15bp=0.4x blk2500/30bp=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      fl117Detail = JSON.stringify({ clear, boundary, taperLat, taperSlip, blockedLat, blockedSlip });
    }
  } catch (e) {
    fl117Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "fill-latency-guard-parity",
      name: "Fill-Latency & Execution-Slippage Anomaly Guard Parity (TS == Kotlin)",
      passed: fl117Passed,
      durationMs: 0,
      detail: fl117Detail,
    },
  ];
}
