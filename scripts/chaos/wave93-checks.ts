/**
 * Wave 93 deterministic cross-platform risk-sizing parity checks (Checks 105+).
 * Wired via `runWave91ParityChecks()` (Wave 93, Cycle 526+).
 */
import { evaluateSessionLiquidityGuard } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave93ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 105: Session-Liquidity & Off-Hours Rollover Guard Parity (TS == Kotlin)
  let sl105Passed = false;
  let sl105Detail = "";
  try {
    const day0 = 1_784_073_600_000; // 2026-07-15T00:00:00Z
    const min = 60_000;
    const cryptoRoll = evaluateSessionLiquidityGuard({ assetClass: "crypto", nowMs: day0 + (22 * 60 + 5) * min, baseRiskMultiplier: 0.8 });
    const fxLiquid = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: day0 + 14 * 60 * min, baseRiskMultiplier: 0.8 });
    const fxThin = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: day0 + (2 * 60 + 30) * min, baseRiskMultiplier: 0.8 });
    const fxRollBlk = evaluateSessionLiquidityGuard({ assetClass: "metals", nowMs: day0 + 22 * 60 * min, baseRiskMultiplier: 0.8 });
    const capped = evaluateSessionLiquidityGuard({ assetClass: "equity", nowMs: day0 + 23 * 60 * min, taperScale: 1.8 });
    const invTime = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: Number.NaN });
    const invAsset = evaluateSessionLiquidityGuard({ assetClass: "   ", nowMs: day0 + 60 * min });
    const reduceEx = evaluateSessionLiquidityGuard({ assetClass: "", nowMs: 0, isReduceOnly: true });
    const stopEx = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: day0 + 22 * 60 * min, isStopExit: true });
    if (
      cryptoRoll.allowed && cryptoRoll.band === "CRYPTO_24_7_EXEMPT" && cryptoRoll.minuteOfDayUtc === 1325 && Math.abs(cryptoRoll.riskMultiplier - 0.8) <= 1e-6 &&
      fxLiquid.allowed && fxLiquid.band === "LIQUID_SESSION_CLEAR" && fxLiquid.minuteOfDayUtc === 840 && Math.abs(fxLiquid.riskMultiplier - 0.8) <= 1e-6 &&
      fxThin.allowed && fxThin.band === "THIN_SESSION_TAPER_HALF" && fxThin.reason === "THIN_SESSION_TAPER" && fxThin.minuteOfDayUtc === 150 && Math.abs(fxThin.riskMultiplier - 0.4) <= 1e-6 &&
      !fxRollBlk.allowed && fxRollBlk.band === "ROLLOVER_LIQUIDITY_BLOCKED" && fxRollBlk.reason === "ROLLOVER_LIQUIDITY_BLOCKED" && fxRollBlk.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invTime.allowed && invTime.band === "INVALID_SESSION_LIQUIDITY_INPUT" &&
      !invAsset.allowed && invAsset.band === "INVALID_SESSION_LIQUIDITY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      sl105Passed = true;
      sl105Detail = "crypto=0.8x liq14h=0.8x thin02:30=0.4x roll22h=0x cap1.8->1.0x inv=2xblk exit=1.0x";
    } else {
      sl105Detail = JSON.stringify({ cryptoRoll, fxLiquid, fxThin, fxRollBlk });
    }
  } catch (e) {
    sl105Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "session-liquidity-guard-parity",
      name: "Session-Liquidity & Off-Hours Rollover Guard Parity (TS == Kotlin)",
      passed: sl105Passed,
      durationMs: 0,
      detail: sl105Detail,
    },
  ];
}
