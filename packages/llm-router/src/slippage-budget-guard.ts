/**
 * Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/SlippageBudgetGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or invalid bounds (`entry/exit/fee < 0`, `expectedTpEdgeBps <= 0`,
 *    `taperRatio <= 0`, `blockRatio <= taperRatio`) fail closed (`INVALID_SLIPPAGE_INPUT`).
 *  - Compares total `entry + exit` slippage bps against `expectedTpEdgeBps`:
 *    - `netEdgeBps <= 0` -> `SLIPPAGE_BUDGET_BLOCKED` (`NEGATIVE_NET_EDGE_BLOCK`, `0x`).
 *    - `slippageToEdgeRatio > 0.45` -> `SLIPPAGE_BUDGET_BLOCKED` (`SLIPPAGE_BUDGET_EXCEEDED`, `0x`).
 *    - `slippageToEdgeRatio > 0.25` -> `SLIPPAGE_TAPER_HALF` (`SLIPPAGE_BUDGET_TAPER`, capped `<= 1.0x`).
 *    - Otherwise -> `CLEAR_FULL` (`1.0x`).
 */

export const SLIPPAGE_BUDGET_TAPER_RATIO = 0.25;
export const SLIPPAGE_BUDGET_BLOCK_RATIO = 0.45;
export const SLIPPAGE_BUDGET_DEFAULT_TAPER_SCALE = 0.5;

export type SlippageBudgetBand =
  | "EXIT_EXEMPT"
  | "INVALID_SLIPPAGE_INPUT"
  | "CLEAR_FULL"
  | "SLIPPAGE_TAPER_HALF"
  | "SLIPPAGE_BUDGET_BLOCKED";

export type SlippageBudgetReason =
  | "INVALID_SLIPPAGE_PARAMS"
  | "NEGATIVE_NET_EDGE_BLOCK"
  | "SLIPPAGE_BUDGET_EXCEEDED"
  | "SLIPPAGE_BUDGET_TAPER";

export interface SlippageBudgetInput {
  entrySlippageBps: number;
  exitSlippageBps: number;
  expectedTpEdgeBps: number;
  roundTripFeeBps?: number;
  taperRatioThreshold?: number;
  blockRatioThreshold?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface SlippageBudgetResult {
  allowed: boolean;
  band: SlippageBudgetBand;
  reason: SlippageBudgetReason | null;
  totalSlippageBps: number;
  feeBps: number;
  netEdgeBps: number;
  slippageToEdgeRatio: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateSlippageBudgetGuard(input: SlippageBudgetInput): SlippageBudgetResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : SLIPPAGE_BUDGET_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      totalSlippageBps: 0,
      feeBps: 0,
      netEdgeBps: 0,
      slippageToEdgeRatio: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const feeBps = input.roundTripFeeBps ?? 0;
  const taperRatio = input.taperRatioThreshold ?? SLIPPAGE_BUDGET_TAPER_RATIO;
  const blockRatio = input.blockRatioThreshold ?? SLIPPAGE_BUDGET_BLOCK_RATIO;

  if (
    !Number.isFinite(input.entrySlippageBps) ||
    !Number.isFinite(input.exitSlippageBps) ||
    !Number.isFinite(input.expectedTpEdgeBps) ||
    !Number.isFinite(feeBps) ||
    !Number.isFinite(taperRatio) ||
    !Number.isFinite(blockRatio) ||
    input.entrySlippageBps < 0 ||
    input.exitSlippageBps < 0 ||
    feeBps < 0 ||
    input.expectedTpEdgeBps <= 0 ||
    taperRatio <= 0 ||
    blockRatio <= taperRatio
  ) {
    return {
      allowed: false,
      band: "INVALID_SLIPPAGE_INPUT",
      reason: "INVALID_SLIPPAGE_PARAMS",
      totalSlippageBps: 0,
      feeBps: 0,
      netEdgeBps: 0,
      slippageToEdgeRatio: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const totalSlippageBps = input.entrySlippageBps + input.exitSlippageBps;
  const netEdgeBps = input.expectedTpEdgeBps - totalSlippageBps - feeBps;
  const slippageToEdgeRatio = totalSlippageBps / input.expectedTpEdgeBps;

  if (
    !Number.isFinite(totalSlippageBps) ||
    !Number.isFinite(netEdgeBps) ||
    !Number.isFinite(slippageToEdgeRatio)
  ) {
    return {
      allowed: false,
      band: "INVALID_SLIPPAGE_INPUT",
      reason: "INVALID_SLIPPAGE_PARAMS",
      totalSlippageBps: 0,
      feeBps: 0,
      netEdgeBps: 0,
      slippageToEdgeRatio: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (netEdgeBps <= 0) {
    return {
      allowed: false,
      band: "SLIPPAGE_BUDGET_BLOCKED",
      reason: "NEGATIVE_NET_EDGE_BLOCK",
      totalSlippageBps,
      feeBps,
      netEdgeBps,
      slippageToEdgeRatio,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (slippageToEdgeRatio > blockRatio) {
    return {
      allowed: false,
      band: "SLIPPAGE_BUDGET_BLOCKED",
      reason: "SLIPPAGE_BUDGET_EXCEEDED",
      totalSlippageBps,
      feeBps,
      netEdgeBps,
      slippageToEdgeRatio,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (slippageToEdgeRatio > taperRatio) {
    return {
      allowed: true,
      band: "SLIPPAGE_TAPER_HALF",
      reason: "SLIPPAGE_BUDGET_TAPER",
      totalSlippageBps,
      feeBps,
      netEdgeBps,
      slippageToEdgeRatio,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_FULL",
    reason: null,
    totalSlippageBps,
    feeBps,
    netEdgeBps,
    slippageToEdgeRatio,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
