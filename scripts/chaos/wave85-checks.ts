/**
 * Wave 85 deterministic cross-platform risk-sizing parity checks (Checks 89+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { evaluateOrderChurnGuard } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave85ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 89: Symbol-Churn & Overtrading-Frequency Guard Parity (TS == Kotlin <= 1e-6)
  let oc89Passed = false;
  let oc89Detail = "";
  try {
    const now = 1_784_152_320_000;
    const min = 60_000;
    const entry = (offsetMin: number, symbol = "BTCUSDT", isExit = false) => ({
      symbol,
      timestampMs: now + offsetMin * min,
      isExit,
    });

    const clear3 = evaluateOrderChurnGuard({
      symbol: "btcusdt",
      nowMs: now,
      recentEntries: [
        entry(-50), entry(-30), entry(-10),
        entry(-61),
        entry(-5, "BTCUSDT", true),
        entry(-2, "ETHUSDT"),
      ],
      baseRiskMultiplier: 0.8,
    });
    const taper4 = evaluateOrderChurnGuard({
      symbol: "BTCUSDT",
      nowMs: now,
      recentEntries: [entry(-60), entry(-40), entry(-20), entry(-10)],
      baseRiskMultiplier: 0.8,
    });
    const block6 = evaluateOrderChurnGuard({
      symbol: "BTCUSDT",
      nowMs: now,
      recentEntries: [entry(-50), entry(-45), entry(-35), entry(-25), entry(-15), entry(-5)],
      baseRiskMultiplier: 0.8,
    });
    const capNoUp = evaluateOrderChurnGuard({
      symbol: "BTCUSDT",
      nowMs: now,
      recentEntries: [entry(-40), entry(-30), entry(-20), entry(-10)],
      taperScale: 1.8,
    });
    const invSym = evaluateOrderChurnGuard({ symbol: "  ", nowMs: now, recentEntries: [] });
    const invTs = evaluateOrderChurnGuard({
      symbol: "BTCUSDT",
      nowMs: now,
      recentEntries: [{ symbol: "BTCUSDT", timestampMs: Number.NaN }],
    });
    const invBounds = evaluateOrderChurnGuard({
      symbol: "BTCUSDT",
      nowMs: now,
      recentEntries: [],
      taperCount: 5,
      blockCount: 3,
    });
    const reduceEx = evaluateOrderChurnGuard({
      symbol: "",
      nowMs: Number.NaN,
      recentEntries: [{ symbol: "BTCUSDT", timestampMs: Number.NaN }],
      isReduceOnly: true,
    });
    const stopEx = evaluateOrderChurnGuard({
      symbol: "BTCUSDT",
      nowMs: now,
      recentEntries: [entry(-5), entry(-4), entry(-3), entry(-2), entry(-1), entry(0)],
      isStopExit: true,
    });

    if (
      clear3.allowed && clear3.band === "CLEAR_FREQUENCY" && clear3.reason === null &&
      clear3.recentEntryCount === 3 && Math.abs(clear3.riskMultiplier - 0.8) <= 1e-6 &&
      taper4.allowed && taper4.band === "CHURN_TAPER_HALF" && taper4.reason === "CHURN_FREQUENCY_TAPER" &&
      taper4.recentEntryCount === 4 && Math.abs(taper4.riskMultiplier - 0.4) <= 1e-6 &&
      !block6.allowed && block6.band === "CHURN_RATE_BLOCKED" && block6.reason === "CHURN_RATE_BLOCKED" &&
      block6.recentEntryCount === 6 && Math.abs(block6.retryAfterMs - 10 * min) <= 1e-6 && block6.riskMultiplier === 0 &&
      capNoUp.allowed && capNoUp.scaleFactor === 1.0 &&
      !invSym.allowed && invSym.band === "INVALID_CHURN_INPUT" && invSym.reason === "INVALID_CHURN_PARAMS" &&
      !invTs.allowed && invTs.band === "INVALID_CHURN_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_CHURN_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      oc89Passed = true;
      oc89Detail = `clear3=0.8x taper4=0.4x blk6=retry10m cap1.8->1.0x inv=3xblk exit=1.0x`;
    } else {
      oc89Detail = JSON.stringify({
        clear3: [clear3.band, clear3.recentEntryCount, clear3.riskMultiplier],
        taper4: [taper4.band, taper4.recentEntryCount, taper4.riskMultiplier],
        block6: [block6.band, block6.recentEntryCount, block6.retryAfterMs],
      });
    }
  } catch (e) {
    oc89Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "order-churn-frequency-guard-parity",
      name: "Symbol-Churn & Overtrading-Frequency Guard Parity (TS == Kotlin)",
      passed: oc89Passed,
      durationMs: 0,
      detail: oc89Detail,
    },
  ];
}
