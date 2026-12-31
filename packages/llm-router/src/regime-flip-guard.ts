/**
 * Intraday Regime-Flip Whipsaw Cooldown Guard.
 * Detects rapid HTF/LTF directional regime reversals (`bull <-> bear`, skipping neutral/chop):
 *  - `>= 3` directional flips within `lookbackWindowMs` -> `WHIPSAW_TAPER` (`0.5x`)
 *  - `>= 5` directional flips with active `cooldownMs` -> `WHIPSAW_COOLDOWN_BLOCK` (`0x`)
 *  - Once `cooldownMs` expires (still inside lookback) -> cautious `WHIPSAW_TAPER` (`0.5x`)
 *  - `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Mobile `state/RegimeFlipGuard.kt`.
 */

export const REGIME_FLIP_TAPER_THRESHOLD = 3;
export const REGIME_FLIP_BLOCK_THRESHOLD = 5;
export const REGIME_FLIP_DEFAULT_TAPER_MULTIPLIER = 0.5;
export const REGIME_FLIP_DEFAULT_LOOKBACK_MS = 3_600_000; // 60m
export const REGIME_FLIP_DEFAULT_COOLDOWN_MS = 1_800_000; // 30m

export type RegimeDirection = "bull" | "bear";

export type RegimeFlipBand =
  | "EXIT_EXEMPT"
  | "WHIPSAW_COOLDOWN_BLOCK"
  | "WHIPSAW_TAPER"
  | "CLEAR";

export type RegimeFlipReason =
  | "REGIME_FLIP_COOLDOWN_BLOCK"
  | "REGIME_FLIP_WHIPSAW_TAPER";

export interface RegimeFlipEvent {
  timestampMs: number;
  direction: string;
}

export interface RegimeFlipGuardInput {
  events: readonly RegimeFlipEvent[];
  nowMs: number;
  lookbackWindowMs?: number;
  cooldownMs?: number;
  taperFlipThreshold?: number;
  blockFlipThreshold?: number;
  baseRiskMultiplier?: number;
  taperMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface RegimeFlipGuardResult {
  allowed: boolean;
  band: RegimeFlipBand;
  reason: RegimeFlipReason | null;
  flipCount: number;
  samplesInWindow: number;
  lastDirection: RegimeDirection | null;
  lastFlipAtMs: number;
  cooldownRemainingMs: number;
  inCooldownBlock: boolean;
  inWhipsawTaper: boolean;
  taperApplied: boolean;
  exemptedExit: boolean;
  riskMultiplier: number;
}

const REGIME_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

function normalizeRegimeDirection(raw: string): RegimeDirection | null {
  switch ((typeof raw === "string" ? raw : "").replace(REGIME_HIDDEN_CHARS_RE, "").trim().toLowerCase()) {
    case "bull":
    case "bullish":
    case "long":
    case "up":
    case "trend_up":
      return "bull";
    case "bear":
    case "bearish":
    case "short":
    case "down":
    case "trend_down":
      return "bear";
    default:
      return null;
  }
}

export function evaluateRegimeFlipGuard(input: RegimeFlipGuardInput): RegimeFlipGuardResult {
  const safeNow = Number.isFinite(input.nowMs) && input.nowMs > 0 ? input.nowMs : 0;
  const safeLookbackMs =
    input.lookbackWindowMs !== undefined && Number.isFinite(input.lookbackWindowMs) && input.lookbackWindowMs > 0
      ? input.lookbackWindowMs
      : REGIME_FLIP_DEFAULT_LOOKBACK_MS;
  const safeCooldownMs =
    input.cooldownMs !== undefined && Number.isFinite(input.cooldownMs) && input.cooldownMs >= 0
      ? input.cooldownMs
      : REGIME_FLIP_DEFAULT_COOLDOWN_MS;
  const safeTaperThreshold =
    input.taperFlipThreshold !== undefined && Number.isFinite(input.taperFlipThreshold)
      ? Math.max(1, Math.floor(input.taperFlipThreshold))
      : REGIME_FLIP_TAPER_THRESHOLD;
  const rawBlockThreshold =
    input.blockFlipThreshold !== undefined && Number.isFinite(input.blockFlipThreshold)
      ? Math.max(1, Math.floor(input.blockFlipThreshold))
      : REGIME_FLIP_BLOCK_THRESHOLD;
  const safeBlockThreshold = Math.max(safeTaperThreshold, rawBlockThreshold);
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const safeTaperMult =
    input.taperMultiplier !== undefined &&
    Number.isFinite(input.taperMultiplier) &&
    input.taperMultiplier > 0 &&
    input.taperMultiplier <= 1
      ? input.taperMultiplier
      : REGIME_FLIP_DEFAULT_TAPER_MULTIPLIER;
  const isExit = input.isReduceOnly === true || input.isStopExit === true;

  const windowStart = safeNow > 0 ? safeNow - safeLookbackMs : 0;
  const filtered: Array<{ ts: number; dir: RegimeDirection; idx: number }> = [];
  if (safeNow > 0) {
    for (let i = 0; i < input.events.length; i++) {
      const ev = input.events[i];
      if (!ev || !Number.isFinite(ev.timestampMs) || ev.timestampMs <= 0) continue;
      if (ev.timestampMs < windowStart || ev.timestampMs > safeNow) continue;
      const dir = normalizeRegimeDirection(ev.direction);
      if (dir === null) continue;
      filtered.push({ ts: ev.timestampMs, dir, idx: i });
    }
  }
  filtered.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.idx - b.idx));

  let flipCount = 0;
  let lastDirection: RegimeDirection | null = null;
  let lastFlipAtMs = 0;
  for (const item of filtered) {
    if (lastDirection !== null && item.dir !== lastDirection) {
      flipCount += 1;
      lastFlipAtMs = item.ts;
    }
    lastDirection = item.dir;
  }

  const meetsBlock = flipCount >= safeBlockThreshold;
  const cooldownRemainingMs =
    meetsBlock && lastFlipAtMs > 0
      ? Math.max(0, lastFlipAtMs + safeCooldownMs - safeNow)
      : 0;
  const inCooldownBlock = meetsBlock && cooldownRemainingMs > 0;
  const inWhipsawTaper = !inCooldownBlock && flipCount >= safeTaperThreshold;

  if (isExit) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      flipCount,
      samplesInWindow: filtered.length,
      lastDirection,
      lastFlipAtMs,
      cooldownRemainingMs,
      inCooldownBlock,
      inWhipsawTaper,
      taperApplied: false,
      exemptedExit: true,
      riskMultiplier: 1,
    };
  }
  if (inCooldownBlock) {
    return {
      allowed: false,
      band: "WHIPSAW_COOLDOWN_BLOCK",
      reason: "REGIME_FLIP_COOLDOWN_BLOCK",
      flipCount,
      samplesInWindow: filtered.length,
      lastDirection,
      lastFlipAtMs,
      cooldownRemainingMs,
      inCooldownBlock: true,
      inWhipsawTaper: false,
      taperApplied: false,
      exemptedExit: false,
      riskMultiplier: 0,
    };
  }
  if (inWhipsawTaper) {
    return {
      allowed: true,
      band: "WHIPSAW_TAPER",
      reason: "REGIME_FLIP_WHIPSAW_TAPER",
      flipCount,
      samplesInWindow: filtered.length,
      lastDirection,
      lastFlipAtMs,
      cooldownRemainingMs: 0,
      inCooldownBlock: false,
      inWhipsawTaper: true,
      taperApplied: true,
      exemptedExit: false,
      riskMultiplier: safeBase * safeTaperMult,
    };
  }
  return {
    allowed: true,
    band: "CLEAR",
    reason: null,
    flipCount,
    samplesInWindow: filtered.length,
    lastDirection,
    lastFlipAtMs,
    cooldownRemainingMs: 0,
    inCooldownBlock: false,
    inWhipsawTaper: false,
    taperApplied: false,
    exemptedExit: false,
    riskMultiplier: safeBase,
  };
}
