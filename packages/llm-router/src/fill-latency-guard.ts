/**
 * Fill-Latency & Execution-Slippage Anomaly Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/FillLatencyGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite / negative `fillLatencyMs`, invalid `realizedSlippageBps`, or invalid bounds fail closed
 *    (`INVALID_FILL_LATENCY_INPUT`, `0x`).
 *  - `fillLatencyMs > blockLatencyMs` (default `2_000`) OR `slippageBps > blockSlippageBps` (default `25`)
 *    -> `FILL_LATENCY_BLOCKED` (`0x`).
 *  - `fillLatencyMs > taperLatencyMs` (default `500`) OR `slippageBps > taperSlippageBps` (default `10`)
 *    -> `FILL_LATENCY_TAPER_HALF` (capped `<= 1.0x`).
 *  - Otherwise -> `FILL_LATENCY_CLEAR` (`1.0x`).
 */

export const FILL_LATENCY_DEFAULT_TAPER_MS = 500;
export const FILL_LATENCY_DEFAULT_BLOCK_MS = 2_000;
export const FILL_LATENCY_DEFAULT_TAPER_SLIPPAGE_BPS = 10;
export const FILL_LATENCY_DEFAULT_BLOCK_SLIPPAGE_BPS = 25;
export const FILL_LATENCY_DEFAULT_TAPER_SCALE = 0.5;

export type FillLatencyBand =
  | "EXIT_EXEMPT"
  | "INVALID_FILL_LATENCY_INPUT"
  | "FILL_LATENCY_BLOCKED"
  | "FILL_LATENCY_TAPER_HALF"
  | "FILL_LATENCY_CLEAR";

export type FillLatencyReason =
  | "INVALID_FILL_LATENCY_PARAMS"
  | "FILL_LATENCY_BLOCKED"
  | "FILL_LATENCY_TAPER";

export interface FillLatencyInput {
  fillLatencyMs: number;
  realizedSlippageBps?: number;
  taperLatencyMs?: number;
  blockLatencyMs?: number;
  taperSlippageBps?: number;
  blockSlippageBps?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface FillLatencyResult {
  allowed: boolean;
  band: FillLatencyBand;
  reason: FillLatencyReason | null;
  fillLatencyMs: number;
  realizedSlippageBps: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateFillLatencyGuard(
  input: FillLatencyInput,
): FillLatencyResult {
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
      : FILL_LATENCY_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      fillLatencyMs: 0,
      realizedSlippageBps: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperLatencyMs = input.taperLatencyMs ?? FILL_LATENCY_DEFAULT_TAPER_MS;
  const blockLatencyMs = input.blockLatencyMs ?? FILL_LATENCY_DEFAULT_BLOCK_MS;
  const taperSlippageBps = input.taperSlippageBps ?? FILL_LATENCY_DEFAULT_TAPER_SLIPPAGE_BPS;
  const blockSlippageBps = input.blockSlippageBps ?? FILL_LATENCY_DEFAULT_BLOCK_SLIPPAGE_BPS;
  const slippageBps = input.realizedSlippageBps ?? 0;

  if (
    !Number.isFinite(input.fillLatencyMs) ||
    input.fillLatencyMs < 0 ||
    !Number.isFinite(slippageBps) ||
    slippageBps < 0 ||
    !Number.isFinite(taperLatencyMs) ||
    !Number.isFinite(blockLatencyMs) ||
    taperLatencyMs <= 0 ||
    blockLatencyMs <= taperLatencyMs ||
    !Number.isFinite(taperSlippageBps) ||
    !Number.isFinite(blockSlippageBps) ||
    taperSlippageBps <= 0 ||
    blockSlippageBps <= taperSlippageBps
  ) {
    return {
      allowed: false,
      band: "INVALID_FILL_LATENCY_INPUT",
      reason: "INVALID_FILL_LATENCY_PARAMS",
      fillLatencyMs: Number.NaN,
      realizedSlippageBps: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (input.fillLatencyMs > blockLatencyMs || slippageBps > blockSlippageBps) {
    return {
      allowed: false,
      band: "FILL_LATENCY_BLOCKED",
      reason: "FILL_LATENCY_BLOCKED",
      fillLatencyMs: input.fillLatencyMs,
      realizedSlippageBps: slippageBps,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (input.fillLatencyMs > taperLatencyMs || slippageBps > taperSlippageBps) {
    return {
      allowed: true,
      band: "FILL_LATENCY_TAPER_HALF",
      reason: "FILL_LATENCY_TAPER",
      fillLatencyMs: input.fillLatencyMs,
      realizedSlippageBps: slippageBps,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "FILL_LATENCY_CLEAR",
    reason: null,
    fillLatencyMs: input.fillLatencyMs,
    realizedSlippageBps: slippageBps,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
