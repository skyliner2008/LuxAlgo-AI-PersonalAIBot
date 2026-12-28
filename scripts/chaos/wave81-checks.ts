/**
 * Wave 81 deterministic cross-platform risk-sizing parity checks (Checks 83+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { evaluateMarginBufferGuard } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave81ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 83: Margin-Utilization & Liquidation-Buffer Guard Parity (TS == Kotlin <= 1e-6)
  let mb83Passed = false;
  let mb83Detail = "";
  try {
    const clrExact = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 60_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 48_000, baseRiskMultiplier: 0.8,
    });
    const tapUtil = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 61_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_500, baseRiskMultiplier: 0.8,
    });
    const tapLiq = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 40_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 48_500, side: "long", baseRiskMultiplier: 0.8,
    });
    const tapShort = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 40_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 51_000, liquidationPrice: 51_500, side: "short",
    });
    const blkUtil = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 81_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000,
    });
    const blkLiq = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 40_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 48_800,
    });
    const blkWrongSide = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 20_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 50_500, side: "long",
    });
    const capNoUp = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 65_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000, taperScale: 1.8,
    });
    const invNan = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: Number.NaN, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000,
    });
    const invEqZero = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 10_000, equityUsd: 0,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000,
    });
    const invStopEq = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 10_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 50_000, liquidationPrice: 47_000,
    });
    const reduceEx = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: Number.NaN, equityUsd: 0,
      entryPrice: 50_000, stopLossPrice: 50_000, liquidationPrice: 50_500, isReduceOnly: true,
    });
    const stopEx = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 95_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 49_500, isStopExit: true,
    });

    if (
      clrExact.allowed && clrExact.band === "CLEAR_FULL" && clrExact.reason === null &&
      Math.abs(clrExact.utilizationPct - 60) <= 1e-6 && Math.abs(clrExact.liqBufferMultiple - 2.0) <= 1e-6 &&
      Math.abs(clrExact.riskMultiplier - 0.8) <= 1e-6 &&
      tapUtil.allowed && tapUtil.band === "MARGIN_BUFFER_TAPER_HALF" && tapUtil.reason === "MARGIN_UTILIZATION_TAPER" &&
      Math.abs(tapUtil.utilizationPct - 61) <= 1e-6 && Math.abs(tapUtil.riskMultiplier - 0.4) <= 1e-6 &&
      tapLiq.allowed && tapLiq.band === "MARGIN_BUFFER_TAPER_HALF" && tapLiq.reason === "LIQUIDATION_BUFFER_TAPER" &&
      Math.abs(tapLiq.liqBufferMultiple - 1.5) <= 1e-6 && Math.abs(tapLiq.riskMultiplier - 0.4) <= 1e-6 &&
      tapShort.allowed && tapShort.band === "MARGIN_BUFFER_TAPER_HALF" &&
      Math.abs(tapShort.liqBufferMultiple - 1.5) <= 1e-6 && Math.abs(tapShort.scaleFactor - 0.5) <= 1e-6 &&
      !blkUtil.allowed && blkUtil.band === "MARGIN_BUFFER_BLOCKED" && blkUtil.reason === "MARGIN_UTILIZATION_EXCEEDED" &&
      blkUtil.riskMultiplier === 0 &&
      !blkLiq.allowed && blkLiq.band === "MARGIN_BUFFER_BLOCKED" && blkLiq.reason === "LIQUIDATION_BUFFER_TOO_TIGHT" &&
      Math.abs(blkLiq.liqBufferMultiple - 1.2) <= 1e-6 &&
      !blkWrongSide.allowed && blkWrongSide.band === "MARGIN_BUFFER_BLOCKED" && blkWrongSide.reason === "LIQUIDATION_BUFFER_TOO_TIGHT" &&
      blkWrongSide.liqBufferMultiple === 0 &&
      capNoUp.allowed && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_MARGIN_INPUT" && invNan.reason === "INVALID_MARGIN_PARAMS" &&
      !invEqZero.allowed && invEqZero.band === "INVALID_MARGIN_INPUT" &&
      !invStopEq.allowed && invStopEq.band === "INVALID_MARGIN_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      mb83Passed = true;
      mb83Detail = `u60/2.0x=0.8x u61/l1.5=0.4x short1.5=0.5x u81/l1.2/wrongSide=blk cap1.8->1.0x inv=3xblk exit=1.0x`;
    } else {
      mb83Detail = JSON.stringify({
        clrExact: [clrExact.band, clrExact.utilizationPct, clrExact.liqBufferMultiple],
        tapUtil: [tapUtil.band, tapUtil.reason],
        blkLiq: [blkLiq.band, blkLiq.reason, blkLiq.liqBufferMultiple],
      });
    }
  } catch (e) {
    mb83Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "margin-buffer-liquidation-guard-parity",
      name: "Margin-Utilization & Liquidation-Buffer Guard Parity (TS == Kotlin)",
      passed: mb83Passed,
      durationMs: 0,
      detail: mb83Detail,
    },
  ];
}
