/**
 * Order-Book Depth & Bid/Ask Imbalance Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/OrderBookImbalanceGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite / negative / zero total depth, invalid `side`, or invalid bounds fail closed
 *    (`INVALID_BOOK_IMBALANCE_INPUT`, `0x`).
 *  - For `long`, opposing liquidity share is `askDepthUsd / (bidDepthUsd + askDepthUsd)`.
 *    For `short`, opposing liquidity share is `bidDepthUsd / (bidDepthUsd + askDepthUsd)`.
 *  - `> blockRatio` (default `0.88`) -> `BOOK_IMBALANCE_BLOCKED` (`0x`).
 *  - `> taperRatio` (default `0.70`) -> `BOOK_IMBALANCE_TAPER_HALF` (capped `<= 1.0x`).
 *  - `<= taperRatio` -> `BOOK_BALANCED_CLEAR` (`1.0x`).
 */

export const BOOK_IMBALANCE_DEFAULT_TAPER_RATIO = 0.7;
export const BOOK_IMBALANCE_DEFAULT_BLOCK_RATIO = 0.88;
export const BOOK_IMBALANCE_DEFAULT_TAPER_SCALE = 0.5;
const BOOK_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type OrderBookImbalanceBand =
  | "EXIT_EXEMPT"
  | "INVALID_BOOK_IMBALANCE_INPUT"
  | "BOOK_IMBALANCE_BLOCKED"
  | "BOOK_IMBALANCE_TAPER_HALF"
  | "BOOK_BALANCED_CLEAR";

export type OrderBookImbalanceReason =
  | "INVALID_BOOK_IMBALANCE_PARAMS"
  | "BOOK_IMBALANCE_BLOCKED"
  | "BOOK_IMBALANCE_TAPER";

export interface OrderBookImbalanceInput {
  side: "long" | "short";
  bidDepthUsd: number;
  askDepthUsd: number;
  taperRatio?: number;
  blockRatio?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface OrderBookImbalanceResult {
  allowed: boolean;
  band: OrderBookImbalanceBand;
  reason: OrderBookImbalanceReason | null;
  opposingShare: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateOrderBookImbalanceGuard(
  input: OrderBookImbalanceInput,
): OrderBookImbalanceResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined &&
    Number.isFinite(input.taperScale) &&
    input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : BOOK_IMBALANCE_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      opposingShare: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const normalizedSide =
    typeof input.side === "string"
      ? input.side.replace(BOOK_HIDDEN_CHARS_RE, "").trim().toLowerCase()
      : "";
  const taperRatio = input.taperRatio ?? BOOK_IMBALANCE_DEFAULT_TAPER_RATIO;
  const blockRatio = input.blockRatio ?? BOOK_IMBALANCE_DEFAULT_BLOCK_RATIO;
  const totalDepth = input.bidDepthUsd + input.askDepthUsd;

  if (
    (normalizedSide !== "long" && normalizedSide !== "short") ||
    !Number.isFinite(input.bidDepthUsd) ||
    !Number.isFinite(input.askDepthUsd) ||
    input.bidDepthUsd < 0 ||
    input.askDepthUsd < 0 ||
    !Number.isFinite(totalDepth) ||
    totalDepth <= 0 ||
    !Number.isFinite(taperRatio) ||
    !Number.isFinite(blockRatio) ||
    taperRatio <= 0 ||
    taperRatio >= 1 ||
    blockRatio <= taperRatio ||
    blockRatio > 1
  ) {
    return {
      allowed: false,
      band: "INVALID_BOOK_IMBALANCE_INPUT",
      reason: "INVALID_BOOK_IMBALANCE_PARAMS",
      opposingShare: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const opposingShare =
    normalizedSide === "long"
      ? input.askDepthUsd / totalDepth
      : input.bidDepthUsd / totalDepth;

  if (opposingShare > blockRatio) {
    return {
      allowed: false,
      band: "BOOK_IMBALANCE_BLOCKED",
      reason: "BOOK_IMBALANCE_BLOCKED",
      opposingShare,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (opposingShare > taperRatio) {
    return {
      allowed: true,
      band: "BOOK_IMBALANCE_TAPER_HALF",
      reason: "BOOK_IMBALANCE_TAPER",
      opposingShare,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "BOOK_BALANCED_CLEAR",
    reason: null,
    opposingShare,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
