/**
 * Exposure-Skew & Net-Directional Beta Cap Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/DirectionalBetaGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite/invalid equity, notional, beta, side, or threshold bounds fail closed
 *    (`INVALID_BETA_INPUT`, `INVALID_BETA_PARAMS`, `0x`).
 *  - Opposite-side hedge reducing `|netBetaPct|` passes (`HEDGE_BETA_RELIEF`, `1.0x`).
 *  - Post-order `|netBetaPct|`:
 *      - `> blockNetBetaPct` (default `180%`) -> `BETA_SKEW_BLOCKED` (`0x`).
 *      - `> taperNetBetaPct` (default `120%`) -> `BETA_SKEW_TAPER_HALF` (capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_BETA_BALANCE` (`1.0x`).
 */

export const DIRECTIONAL_BETA_DEFAULT_TAPER_PCT = 120.0;
export const DIRECTIONAL_BETA_DEFAULT_BLOCK_PCT = 180.0;
export const DIRECTIONAL_BETA_DEFAULT_TAPER_SCALE = 0.5;
const BETA_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type DirectionalBetaBand =
  | "EXIT_EXEMPT"
  | "INVALID_BETA_INPUT"
  | "HEDGE_BETA_RELIEF"
  | "BETA_SKEW_BLOCKED"
  | "BETA_SKEW_TAPER_HALF"
  | "CLEAR_BETA_BALANCE";

export type DirectionalBetaReason =
  | "INVALID_BETA_PARAMS"
  | "BETA_SKEW_BLOCKED"
  | "BETA_SKEW_TAPER";

export interface DirectionalBetaPosition {
  notionalUsd: number;
  side: "long" | "short";
  beta?: number;
}

export interface DirectionalBetaInput {
  equity: number;
  existingPositions: readonly DirectionalBetaPosition[];
  candidateNotionalUsd: number;
  candidateSide: "long" | "short";
  candidateBeta?: number;
  taperNetBetaPct?: number;
  blockNetBetaPct?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface DirectionalBetaResult {
  allowed: boolean;
  band: DirectionalBetaBand;
  reason: DirectionalBetaReason | null;
  currentNetBetaPct: number;
  postNetBetaPct: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateDirectionalBetaGuard(input: DirectionalBetaInput): DirectionalBetaResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : DIRECTIONAL_BETA_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      currentNetBetaPct: 0,
      postNetBetaPct: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperPct = input.taperNetBetaPct ?? DIRECTIONAL_BETA_DEFAULT_TAPER_PCT;
  const blockPct = input.blockNetBetaPct ?? DIRECTIONAL_BETA_DEFAULT_BLOCK_PCT;
  const candBeta = input.candidateBeta ?? 1.0;
  const candSide =
    typeof input.candidateSide === "string"
      ? input.candidateSide.replace(BETA_HIDDEN_CHARS_RE, "").trim().toLowerCase()
      : "";

  const invalid = (): DirectionalBetaResult => ({
    allowed: false,
    band: "INVALID_BETA_INPUT",
    reason: "INVALID_BETA_PARAMS",
    currentNetBetaPct: 0,
    postNetBetaPct: 0,
    scaleFactor: 0,
    riskMultiplier: 0,
    exemptedExit: false,
  });

  if (
    !Number.isFinite(input.equity) ||
    input.equity <= 0 ||
    !Number.isFinite(input.candidateNotionalUsd) ||
    input.candidateNotionalUsd < 0 ||
    !Number.isFinite(candBeta) ||
    (candSide !== "long" && candSide !== "short") ||
    !Number.isFinite(taperPct) ||
    !Number.isFinite(blockPct) ||
    taperPct < 0 ||
    blockPct <= 0 ||
    taperPct > blockPct
  ) {
    return invalid();
  }

  if (!Array.isArray(input.existingPositions)) return invalid();
  let currentNetBetaUsd = 0;
  for (const pos of input.existingPositions) {
    if (!pos || typeof pos !== "object") return invalid();
    const beta = pos.beta ?? 1.0;
    const side =
      typeof pos.side === "string"
        ? pos.side.replace(BETA_HIDDEN_CHARS_RE, "").trim().toLowerCase()
        : "";
    if (
      !Number.isFinite(pos.notionalUsd) ||
      pos.notionalUsd < 0 ||
      !Number.isFinite(beta) ||
      (side !== "long" && side !== "short")
    ) {
      return invalid();
    }
    const sign = side === "long" ? 1 : -1;
    currentNetBetaUsd += sign * pos.notionalUsd * beta;
  }

  const candSign = candSide === "long" ? 1 : -1;
  const postNetBetaUsd = currentNetBetaUsd + candSign * input.candidateNotionalUsd * candBeta;
  const currentNetBetaPct = (currentNetBetaUsd / input.equity) * 100.0;
  const postNetBetaPct = (postNetBetaUsd / input.equity) * 100.0;
  if (
    !Number.isFinite(currentNetBetaUsd) ||
    !Number.isFinite(postNetBetaUsd) ||
    !Number.isFinite(currentNetBetaPct) ||
    !Number.isFinite(postNetBetaPct)
  ) {
    return invalid();
  }

  if (Math.abs(postNetBetaPct) < Math.abs(currentNetBetaPct) - 1e-9) {
    return {
      allowed: true,
      band: "HEDGE_BETA_RELIEF",
      reason: null,
      currentNetBetaPct,
      postNetBetaPct,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      exemptedExit: false,
    };
  }

  if (Math.abs(postNetBetaPct) > blockPct) {
    return {
      allowed: false,
      band: "BETA_SKEW_BLOCKED",
      reason: "BETA_SKEW_BLOCKED",
      currentNetBetaPct,
      postNetBetaPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (Math.abs(postNetBetaPct) > taperPct) {
    return {
      allowed: true,
      band: "BETA_SKEW_TAPER_HALF",
      reason: "BETA_SKEW_TAPER",
      currentNetBetaPct,
      postNetBetaPct,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_BETA_BALANCE",
    reason: null,
    currentNetBetaPct,
    postNetBetaPct,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
