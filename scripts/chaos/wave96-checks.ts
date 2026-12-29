/**
 * Wave 96 deterministic cross-platform risk-sizing parity checks (Checks 111+).
 * Wired via `runWave93ParityChecks()` (Wave 96, Cycle 543+).
 */
import {
  evaluateOrderBookImbalanceGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave96ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 111: Order-Book Depth & Bid/Ask Imbalance Guard Parity (TS == Kotlin)
  let ob111Passed = false;
  let ob111Detail = "";
  try {
    const longClear = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 50_000, askDepthUsd: 50_000, baseRiskMultiplier: 0.8 });
    const shortClear = evaluateOrderBookImbalanceGuard({ side: "short", bidDepthUsd: 20_000, askDepthUsd: 80_000, baseRiskMultiplier: 0.8 });
    const longTaper = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 25_000, askDepthUsd: 75_000, baseRiskMultiplier: 0.8 });
    const shortBlocked = evaluateOrderBookImbalanceGuard({ side: "short", bidDepthUsd: 92_000, askDepthUsd: 8_000, baseRiskMultiplier: 0.8 });
    const capped = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 20_000, askDepthUsd: 80_000, taperScale: 1.8 });
    const invSide = evaluateOrderBookImbalanceGuard({ side: "flat" as "long", bidDepthUsd: 10, askDepthUsd: 10 });
    const invZero = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 0, askDepthUsd: 0 });
    const invBounds = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 50, askDepthUsd: 50, taperRatio: 0.9, blockRatio: 0.8 });
    const reduceEx = evaluateOrderBookImbalanceGuard({ side: "" as "long", bidDepthUsd: 0, askDepthUsd: 0, isReduceOnly: true });
    const stopEx = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 1, askDepthUsd: 99, isStopExit: true });
    if (
      longClear.allowed && longClear.band === "BOOK_BALANCED_CLEAR" && longClear.reason === null && Math.abs(longClear.opposingShare - 0.5) <= 1e-6 && Math.abs(longClear.riskMultiplier - 0.8) <= 1e-6 &&
      shortClear.allowed && shortClear.band === "BOOK_BALANCED_CLEAR" && Math.abs(shortClear.opposingShare - 0.2) <= 1e-6 && Math.abs(shortClear.riskMultiplier - 0.8) <= 1e-6 &&
      longTaper.allowed && longTaper.band === "BOOK_IMBALANCE_TAPER_HALF" && longTaper.reason === "BOOK_IMBALANCE_TAPER" && Math.abs(longTaper.opposingShare - 0.75) <= 1e-6 && Math.abs(longTaper.riskMultiplier - 0.4) <= 1e-6 &&
      !shortBlocked.allowed && shortBlocked.band === "BOOK_IMBALANCE_BLOCKED" && shortBlocked.reason === "BOOK_IMBALANCE_BLOCKED" && Math.abs(shortBlocked.opposingShare - 0.92) <= 1e-6 && shortBlocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invSide.allowed && invSide.band === "INVALID_BOOK_IMBALANCE_INPUT" && invSide.reason === "INVALID_BOOK_IMBALANCE_PARAMS" &&
      !invZero.allowed && invZero.band === "INVALID_BOOK_IMBALANCE_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_BOOK_IMBALANCE_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      ob111Passed = true;
      ob111Detail = "L50%=0.8x S20%=0.8x L75%=0.4x S92%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      ob111Detail = JSON.stringify({ longClear, shortClear, longTaper, shortBlocked });
    }
  } catch (e) {
    ob111Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "orderbook-imbalance-guard-parity",
      name: "Order-Book Depth & Bid/Ask Imbalance Guard Parity (TS == Kotlin)",
      passed: ob111Passed,
      durationMs: 0,
      detail: ob111Detail,
    },
  ];
}
