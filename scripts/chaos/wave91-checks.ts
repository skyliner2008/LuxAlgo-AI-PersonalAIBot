/**
 * Wave 91 deterministic cross-platform risk-sizing parity checks (Check 101+).
 * Wired via `runWave88ParityChecks()` (Wave 91, Cycle 516).
 */
import { evaluateTailCvarGuard } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave91ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 101: Tail-Risk CVaR / Expected-Shortfall Sizing Guard Parity (TS == Kotlin)
  let tc101Passed = false;
  let tc101Detail = "";
  try {
    const warmup = evaluateTailCvarGuard({ returnsPct: [-8.0, 1.0, 0.5], baseRiskMultiplier: 0.8 });
    const clear3 = evaluateTailCvarGuard({ returnsPct: [1.0, -3.0, 0.5, 1.2, -1.0], baseRiskMultiplier: 0.8 });
    const taper4 = evaluateTailCvarGuard({ returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0], baseRiskMultiplier: 0.8 });
    const block6 = evaluateTailCvarGuard({ returnsPct: [1.0, -6.0, 0.5, 1.2, -1.0], baseRiskMultiplier: 0.8 });
    const capped = evaluateTailCvarGuard({ returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0], taperScale: 1.8 });
    const invRet = evaluateTailCvarGuard({ returnsPct: [1.0, Number.NaN, 0.5, 1.2, -1.0] });
    const invConf = evaluateTailCvarGuard({ returnsPct: [1.0, -2.0, 0.5, 1.2, -1.0], confidence: 1.0 });
    const invBounds = evaluateTailCvarGuard({ returnsPct: [1.0, -2.0, 0.5, 1.2, -1.0], taperCvarPct: 6.0, blockCvarPct: 5.0 });
    const reduceEx = evaluateTailCvarGuard({ returnsPct: [Number.NaN], isReduceOnly: true });
    const stopEx = evaluateTailCvarGuard({ returnsPct: [-9.0, -8.0, -7.0, -6.0, -5.0], isStopExit: true });
    if (
      warmup.allowed && warmup.band === "CVAR_WARMUP" && warmup.reason === null && Math.abs(warmup.riskMultiplier - 0.8) <= 1e-6 &&
      clear3.allowed && clear3.band === "CLEAR_TAIL_CVAR" && clear3.reason === null && clear3.tailCount === 1 && Math.abs(clear3.cvarLossPct - 3.0) <= 1e-6 && Math.abs(clear3.riskMultiplier - 0.8) <= 1e-6 &&
      taper4.allowed && taper4.band === "CVAR_ELEVATED_TAPER_HALF" && taper4.reason === "CVAR_ELEVATED_TAPER" && Math.abs(taper4.cvarLossPct - 4.0) <= 1e-6 && Math.abs(taper4.riskMultiplier - 0.4) <= 1e-6 &&
      !block6.allowed && block6.band === "CVAR_EXTREME_BLOCKED" && block6.reason === "CVAR_EXTREME_BLOCKED" && Math.abs(block6.cvarLossPct - 6.0) <= 1e-6 && block6.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invRet.allowed && invRet.band === "INVALID_CVAR_INPUT" &&
      !invConf.allowed && invConf.band === "INVALID_CVAR_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_CVAR_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      tc101Passed = true;
      tc101Detail = "warmup=0.8x clear3%=0.8x taper4%=0.4x blk6%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      tc101Detail = JSON.stringify({ warmup, clear3, taper4, block6 });
    }
  } catch (e) {
    tc101Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "tail-cvar-guard-parity",
      name: "Tail-Risk CVaR / Expected-Shortfall Sizing Guard Parity (TS == Kotlin)",
      passed: tc101Passed,
      durationMs: 0,
      detail: tc101Detail,
    },
  ];
}
