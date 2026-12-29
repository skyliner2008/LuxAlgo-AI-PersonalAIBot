/**
 * Tail-Risk CVaR / Expected-Shortfall Sizing Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/TailCvarGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite returns or invalid confidence/minSamples/threshold bounds fail closed
 *    (`INVALID_CVAR_INPUT`, `INVALID_CVAR_PARAMS`, `0x`).
 *  - Fewer than `minSamples` (default `5`) returns -> `CVAR_WARMUP` (`1.0x`).
 *  - Empirical `(1 - confidence)` worst-tail average loss `%` (`max(0, -mean(worstK))`):
 *      - `> blockCvarPct` (default `5.0%`) -> `CVAR_EXTREME_BLOCKED` (`0x`).
 *      - `> taperCvarPct` (default `3.0%`) -> `CVAR_ELEVATED_TAPER_HALF` (capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_TAIL_CVAR` (`1.0x`).
 */

export const TAIL_CVAR_DEFAULT_CONFIDENCE = 0.95;
export const TAIL_CVAR_DEFAULT_MIN_SAMPLES = 5;
export const TAIL_CVAR_DEFAULT_TAPER_PCT = 3.0;
export const TAIL_CVAR_DEFAULT_BLOCK_PCT = 5.0;
export const TAIL_CVAR_DEFAULT_TAPER_SCALE = 0.5;

export type TailCvarBand =
  | "EXIT_EXEMPT"
  | "INVALID_CVAR_INPUT"
  | "CVAR_WARMUP"
  | "CVAR_EXTREME_BLOCKED"
  | "CVAR_ELEVATED_TAPER_HALF"
  | "CLEAR_TAIL_CVAR";

export type TailCvarReason =
  | "INVALID_CVAR_PARAMS"
  | "CVAR_EXTREME_BLOCKED"
  | "CVAR_ELEVATED_TAPER";

export interface TailCvarInput {
  returnsPct: readonly number[];
  confidence?: number;
  minSamples?: number;
  taperCvarPct?: number;
  blockCvarPct?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface TailCvarResult {
  allowed: boolean;
  band: TailCvarBand;
  reason: TailCvarReason | null;
  tailCount: number;
  cvarLossPct: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateTailCvarGuard(input: TailCvarInput): TailCvarResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : TAIL_CVAR_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      tailCount: 0,
      cvarLossPct: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const confidence = input.confidence ?? TAIL_CVAR_DEFAULT_CONFIDENCE;
  const minSamples = input.minSamples ?? TAIL_CVAR_DEFAULT_MIN_SAMPLES;
  const taperPct = input.taperCvarPct ?? TAIL_CVAR_DEFAULT_TAPER_PCT;
  const blockPct = input.blockCvarPct ?? TAIL_CVAR_DEFAULT_BLOCK_PCT;

  const invalid = (): TailCvarResult => ({
    allowed: false,
    band: "INVALID_CVAR_INPUT",
    reason: "INVALID_CVAR_PARAMS",
    tailCount: 0,
    cvarLossPct: 0,
    scaleFactor: 0,
    riskMultiplier: 0,
    exemptedExit: false,
  });

  if (
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1 ||
    !Number.isInteger(minSamples) ||
    minSamples < 1 ||
    !Number.isFinite(taperPct) ||
    !Number.isFinite(blockPct) ||
    taperPct < 0 ||
    blockPct <= 0 ||
    taperPct > blockPct
  ) {
    return invalid();
  }

  for (const r of input.returnsPct) {
    if (!Number.isFinite(r)) {
      return invalid();
    }
  }

  if (input.returnsPct.length < minSamples) {
    return {
      allowed: true,
      band: "CVAR_WARMUP",
      reason: null,
      tailCount: 0,
      cvarLossPct: 0,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      exemptedExit: false,
    };
  }

  const sorted = [...input.returnsPct].sort((a, b) => a - b);
  const tailCount = Math.max(1, Math.ceil(sorted.length * (1.0 - confidence) - 1e-9));
  let tailSum = 0;
  for (let i = 0; i < tailCount; i += 1) {
    tailSum += sorted[i] ?? 0;
  }
  const cvarLossPct = Math.max(0, -(tailSum / tailCount));

  if (cvarLossPct > blockPct) {
    return {
      allowed: false,
      band: "CVAR_EXTREME_BLOCKED",
      reason: "CVAR_EXTREME_BLOCKED",
      tailCount,
      cvarLossPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (cvarLossPct > taperPct) {
    return {
      allowed: true,
      band: "CVAR_ELEVATED_TAPER_HALF",
      reason: "CVAR_ELEVATED_TAPER",
      tailCount,
      cvarLossPct,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_TAIL_CVAR",
    reason: null,
    tailCount,
    cvarLossPct,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
