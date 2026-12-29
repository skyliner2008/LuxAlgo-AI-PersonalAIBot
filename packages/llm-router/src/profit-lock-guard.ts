/**
 * Intraday Profit-Lock & Daily-Target Ratchet Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/ProfitLockGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or invalid equity/bound inputs (`dailyStartEquity <= 0`, `currentEquity < 0`,
 *    `intradayPeakEquity < 0`, `intradayPeakEquity < currentEquity`, `dailyTargetPct <= 0`,
 *    `maxGivebackFraction <= 0`, `maxGivebackFraction >= 1`) fail closed
 *    (`INVALID_PROFIT_LOCK_INPUT`, `INVALID_PROFIT_LOCK_PARAMS`, `0x`).
 *  - When `peakProfitPct >= dailyTargetPct`:
 *      - `givebackFraction > maxGivebackFraction` -> `PROFIT_GIVEBACK_LOCKED` (`0x`).
 *      - Otherwise -> `PROFIT_TARGET_TAPER_HALF` (`PROFIT_TARGET_REACHED_TAPER`, capped `<= 1.0x`).
 *  - Otherwise -> `CLEAR_BELOW_TARGET` (`1.0x`).
 */

export const PROFIT_LOCK_DEFAULT_DAILY_TARGET_PCT = 2.0;
export const PROFIT_LOCK_DEFAULT_MAX_GIVEBACK_FRACTION = 0.40;
export const PROFIT_LOCK_DEFAULT_TAPER_SCALE = 0.5;

export type ProfitLockBand =
  | "EXIT_EXEMPT"
  | "INVALID_PROFIT_LOCK_INPUT"
  | "PROFIT_GIVEBACK_LOCKED"
  | "PROFIT_TARGET_TAPER_HALF"
  | "CLEAR_BELOW_TARGET";

export type ProfitLockReason =
  | "INVALID_PROFIT_LOCK_PARAMS"
  | "PROFIT_GIVEBACK_LOCKED"
  | "PROFIT_TARGET_REACHED_TAPER";

export interface ProfitLockInput {
  dailyStartEquity: number;
  currentEquity: number;
  intradayPeakEquity: number;
  dailyTargetPct?: number;
  maxGivebackFraction?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface ProfitLockResult {
  allowed: boolean;
  band: ProfitLockBand;
  reason: ProfitLockReason | null;
  peakProfitPct: number;
  currentProfitPct: number;
  givebackFraction: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateProfitLockGuard(input: ProfitLockInput): ProfitLockResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : PROFIT_LOCK_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      peakProfitPct: 0,
      currentProfitPct: 0,
      givebackFraction: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const dailyTargetPct = input.dailyTargetPct ?? PROFIT_LOCK_DEFAULT_DAILY_TARGET_PCT;
  const maxGivebackFraction = input.maxGivebackFraction ?? PROFIT_LOCK_DEFAULT_MAX_GIVEBACK_FRACTION;

  if (
    !Number.isFinite(input.dailyStartEquity) ||
    !Number.isFinite(input.currentEquity) ||
    !Number.isFinite(input.intradayPeakEquity) ||
    !Number.isFinite(dailyTargetPct) ||
    !Number.isFinite(maxGivebackFraction) ||
    input.dailyStartEquity <= 0 ||
    input.currentEquity < 0 ||
    input.intradayPeakEquity < 0 ||
    input.intradayPeakEquity < input.currentEquity ||
    dailyTargetPct <= 0 ||
    maxGivebackFraction <= 0 ||
    maxGivebackFraction >= 1.0
  ) {
    return {
      allowed: false,
      band: "INVALID_PROFIT_LOCK_INPUT",
      reason: "INVALID_PROFIT_LOCK_PARAMS",
      peakProfitPct: 0,
      currentProfitPct: 0,
      givebackFraction: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const peakProfitUsd = Math.max(0, input.intradayPeakEquity - input.dailyStartEquity);
  const peakProfitPct = (peakProfitUsd / input.dailyStartEquity) * 100.0;
  const currentProfitUsd = input.currentEquity - input.dailyStartEquity;
  const currentProfitPct = (currentProfitUsd / input.dailyStartEquity) * 100.0;
  const givebackUsd = peakProfitUsd > 0 ? Math.max(0, input.intradayPeakEquity - input.currentEquity) : 0;
  const givebackFraction = peakProfitUsd > 0 ? givebackUsd / peakProfitUsd : 0;

  if (peakProfitPct >= dailyTargetPct) {
    if (givebackFraction > maxGivebackFraction) {
      return {
        allowed: false,
        band: "PROFIT_GIVEBACK_LOCKED",
        reason: "PROFIT_GIVEBACK_LOCKED",
        peakProfitPct,
        currentProfitPct,
        givebackFraction,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
    return {
      allowed: true,
      band: "PROFIT_TARGET_TAPER_HALF",
      reason: "PROFIT_TARGET_REACHED_TAPER",
      peakProfitPct,
      currentProfitPct,
      givebackFraction,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_BELOW_TARGET",
    reason: null,
    peakProfitPct,
    currentProfitPct,
    givebackFraction,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
