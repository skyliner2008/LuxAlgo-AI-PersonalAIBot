/**
 * Liquidity-Depth & Volume-Participation Cap Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/VolumeParticipationGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite/invalid order notional, non-positive/illiquid rolling bar dollar volume,
 *    or invalid threshold bounds fail closed (`INVALID_VOLUME_INPUT`, `INVALID_VOLUME_PARAMS`, `0x`).
 *  - `participationPct = (orderNotionalUsd / rollingBarDollarVolumeUsd) * 100.0`:
 *      - `> blockParticipationPct` (default `5.0%`) -> `VOLUME_IMPACT_BLOCKED` (`0x`).
 *      - `> taperParticipationPct` (default `2.0%`) -> `VOLUME_IMPACT_TAPER_HALF` (capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_VOLUME_PARTICIPATION` (`1.0x`).
 */

export const VOLUME_PARTICIPATION_DEFAULT_TAPER_PCT = 2.0;
export const VOLUME_PARTICIPATION_DEFAULT_BLOCK_PCT = 5.0;
export const VOLUME_PARTICIPATION_DEFAULT_TAPER_SCALE = 0.5;

export type VolumeParticipationBand =
  | "EXIT_EXEMPT"
  | "INVALID_VOLUME_INPUT"
  | "VOLUME_IMPACT_BLOCKED"
  | "VOLUME_IMPACT_TAPER_HALF"
  | "CLEAR_VOLUME_PARTICIPATION";

export type VolumeParticipationReason =
  | "INVALID_VOLUME_PARAMS"
  | "VOLUME_IMPACT_BLOCKED"
  | "VOLUME_IMPACT_TAPER";

export interface VolumeParticipationInput {
  orderNotionalUsd: number;
  rollingBarDollarVolumeUsd: number;
  taperParticipationPct?: number;
  blockParticipationPct?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface VolumeParticipationResult {
  allowed: boolean;
  band: VolumeParticipationBand;
  reason: VolumeParticipationReason | null;
  participationPct: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateVolumeParticipationGuard(
  input: VolumeParticipationInput,
): VolumeParticipationResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : VOLUME_PARTICIPATION_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      participationPct: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperPct = input.taperParticipationPct ?? VOLUME_PARTICIPATION_DEFAULT_TAPER_PCT;
  const blockPct = input.blockParticipationPct ?? VOLUME_PARTICIPATION_DEFAULT_BLOCK_PCT;

  if (
    !Number.isFinite(input.orderNotionalUsd) ||
    input.orderNotionalUsd < 0 ||
    !Number.isFinite(input.rollingBarDollarVolumeUsd) ||
    input.rollingBarDollarVolumeUsd <= 0 ||
    !Number.isFinite(taperPct) ||
    !Number.isFinite(blockPct) ||
    taperPct < 0 ||
    blockPct <= 0 ||
    taperPct > blockPct
  ) {
    return {
      allowed: false,
      band: "INVALID_VOLUME_INPUT",
      reason: "INVALID_VOLUME_PARAMS",
      participationPct: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const participationPct = (input.orderNotionalUsd / input.rollingBarDollarVolumeUsd) * 100.0;

  if (participationPct > blockPct) {
    return {
      allowed: false,
      band: "VOLUME_IMPACT_BLOCKED",
      reason: "VOLUME_IMPACT_BLOCKED",
      participationPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (participationPct > taperPct) {
    return {
      allowed: true,
      band: "VOLUME_IMPACT_TAPER_HALF",
      reason: "VOLUME_IMPACT_TAPER",
      participationPct,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_VOLUME_PARTICIPATION",
    reason: null,
    participationPct,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
