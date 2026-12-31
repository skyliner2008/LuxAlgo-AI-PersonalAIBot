/**
 * Session-Liquidity & Off-Hours Rollover Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/SessionLiquidityGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite / non-positive `nowMs` or blank `assetClass` fail closed (`INVALID_SESSION_LIQUIDITY_INPUT`, `0x`).
 *  - `crypto` (24/7) is exempt (`CRYPTO_24_7_EXEMPT`, `1.0x`).
 *  - Non-24/7 assets (FX / metals / equity):
 *      - `21:55–22:15 UTC` (`1315..1335`) -> `ROLLOVER_LIQUIDITY_BLOCKED` (`0x`).
 *      - `22:16–05:59 UTC` (`1336..1439` or `0..359`) -> `THIN_SESSION_TAPER_HALF` (capped `<= 1.0x`).
 *      - `06:00–21:54 UTC` (`360..1314`) -> `LIQUID_SESSION_CLEAR` (`1.0x`).
 */

export const SESSION_LIQUIDITY_DEFAULT_TAPER_SCALE = 0.5;
export const SESSION_ROLLOVER_START_MIN_UTC = 21 * 60 + 55; // 1315
export const SESSION_ROLLOVER_END_MIN_UTC = 22 * 60 + 15; // 1335
export const SESSION_LIQUID_START_MIN_UTC = 6 * 60; // 360
const SESSION_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

export type SessionLiquidityBand =
  | "EXIT_EXEMPT"
  | "INVALID_SESSION_LIQUIDITY_INPUT"
  | "CRYPTO_24_7_EXEMPT"
  | "ROLLOVER_LIQUIDITY_BLOCKED"
  | "THIN_SESSION_TAPER_HALF"
  | "LIQUID_SESSION_CLEAR";

export type SessionLiquidityReason =
  | "INVALID_SESSION_LIQUIDITY_PARAMS"
  | "ROLLOVER_LIQUIDITY_BLOCKED"
  | "THIN_SESSION_TAPER";

export interface SessionLiquidityInput {
  assetClass: string;
  nowMs: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface SessionLiquidityResult {
  allowed: boolean;
  band: SessionLiquidityBand;
  reason: SessionLiquidityReason | null;
  minuteOfDayUtc: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateSessionLiquidityGuard(
  input: SessionLiquidityInput,
): SessionLiquidityResult {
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
      : SESSION_LIQUIDITY_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      minuteOfDayUtc: -1,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const asset =
    typeof input.assetClass === "string"
      ? input.assetClass.replace(SESSION_HIDDEN_CHARS_RE, "").trim().toLowerCase()
      : "";
  if (!asset || !Number.isFinite(input.nowMs) || input.nowMs <= 0 || input.nowMs > 8.64e15) {
    return {
      allowed: false,
      band: "INVALID_SESSION_LIQUIDITY_INPUT",
      reason: "INVALID_SESSION_LIQUIDITY_PARAMS",
      minuteOfDayUtc: -1,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const totalMinutes = Math.floor(input.nowMs / 60_000);
  const minuteOfDayUtc = ((totalMinutes % 1440) + 1440) % 1440;

  if (asset === "crypto") {
    return {
      allowed: true,
      band: "CRYPTO_24_7_EXEMPT",
      reason: null,
      minuteOfDayUtc,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      exemptedExit: false,
    };
  }

  if (minuteOfDayUtc >= SESSION_ROLLOVER_START_MIN_UTC && minuteOfDayUtc <= SESSION_ROLLOVER_END_MIN_UTC) {
    return {
      allowed: false,
      band: "ROLLOVER_LIQUIDITY_BLOCKED",
      reason: "ROLLOVER_LIQUIDITY_BLOCKED",
      minuteOfDayUtc,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (minuteOfDayUtc > SESSION_ROLLOVER_END_MIN_UTC || minuteOfDayUtc < SESSION_LIQUID_START_MIN_UTC) {
    return {
      allowed: true,
      band: "THIN_SESSION_TAPER_HALF",
      reason: "THIN_SESSION_TAPER",
      minuteOfDayUtc,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "LIQUID_SESSION_CLEAR",
    reason: null,
    minuteOfDayUtc,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
