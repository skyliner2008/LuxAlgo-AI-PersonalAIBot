/**
 * Deterministic Trailing-Stop Ratchet & Fee-Covered Breakeven-Lock Guard.
 * Combines:
 *  - `1R` breakeven + fee-buffer lock (`computeBreakevenRunnerStop`, default `+8bp`)
 *  - ATR-stepped trailing stop (`trailAtrMultiplier = 1.5`, `stepAtrFraction = 0.25`)
 *  - Optional tick-size rounding (conservative non-crossing: `floor` for LONG, `ceil` for SHORT)
 *  - Strict monotonic non-widening & non-cross-market invariants for LONG and SHORT.
 * Exact `<= 1e-6` parity with Mobile `state/TrailingStopRatchet.kt`.
 */

import { BREAKEVEN_RUNNER_BUFFER_BPS, computeBreakevenRunnerStop } from "./bracket-math.js";

export const TRAILING_RATCHET_DEFAULT_BE_TRIGGER_R = 1.0;
export const TRAILING_RATCHET_DEFAULT_FEE_BUFFER_BPS = BREAKEVEN_RUNNER_BUFFER_BPS;
export const TRAILING_RATCHET_DEFAULT_ATR_MULT = 1.5;
export const TRAILING_RATCHET_DEFAULT_STEP_ATR_FRACTION = 0.25;

export type TrailingRatchetAction = "HOLD" | "BREAKEVEN_LOCK" | "ATR_TRAIL" | "INVALID_INPUT";

export interface TrailingStopRatchetInput {
  side: "long" | "short" | "buy" | "sell";
  entryPrice: number;
  initialStopPrice: number;
  currentStopPrice: number;
  highWaterPrice: number;
  currentPrice: number;
  atrValue: number;
  breakevenTriggerR?: number;
  feeBufferBps?: number;
  trailAtrMultiplier?: number;
  stepAtrFraction?: number;
  tickSize?: number | null;
}

export interface TrailingStopRatchetResult {
  action: TrailingRatchetAction;
  updated: boolean;
  breakevenLocked: boolean;
  nextStopPrice: number;
  nextHighWaterPrice: number;
  rMultiple: number;
  oneR: number;
  breakevenStopPrice: number;
  trailDistance: number;
  stepsMoved: number;
}

function parseIsLong(side: string): boolean | null {
  switch (side.trim().toLowerCase()) {
    case "buy":
    case "long":
      return true;
    case "sell":
    case "short":
      return false;
    default:
      return null;
  }
}

export function evaluateTrailingStopRatchet(input: TrailingStopRatchetInput): TrailingStopRatchetResult {
  const isLong = parseIsLong(input.side);
  const invalid = (oneR = 0): TrailingStopRatchetResult => ({
    action: "INVALID_INPUT",
    updated: false,
    breakevenLocked: false,
    nextStopPrice: input.currentStopPrice,
    nextHighWaterPrice: input.highWaterPrice,
    rMultiple: 0,
    oneR,
    breakevenStopPrice: input.entryPrice,
    trailDistance: 0,
    stepsMoved: 0,
  });

  if (
    isLong === null ||
    !Number.isFinite(input.entryPrice) || input.entryPrice <= 0 ||
    !Number.isFinite(input.initialStopPrice) || input.initialStopPrice <= 0 ||
    !Number.isFinite(input.currentStopPrice) || input.currentStopPrice <= 0 ||
    !Number.isFinite(input.currentPrice) || input.currentPrice <= 0 ||
    !Number.isFinite(input.atrValue) || input.atrValue < 0
  ) {
    return invalid();
  }

  const oneR = isLong
    ? input.entryPrice - input.initialStopPrice
    : input.initialStopPrice - input.entryPrice;
  if (!Number.isFinite(oneR) || oneR <= 0) {
    return invalid(0);
  }

  const safeTriggerR =
    input.breakevenTriggerR !== undefined && Number.isFinite(input.breakevenTriggerR) && input.breakevenTriggerR > 0
      ? input.breakevenTriggerR
      : TRAILING_RATCHET_DEFAULT_BE_TRIGGER_R;
  const safeFeeBps =
    input.feeBufferBps !== undefined && Number.isFinite(input.feeBufferBps) && input.feeBufferBps >= 0
      ? input.feeBufferBps
      : TRAILING_RATCHET_DEFAULT_FEE_BUFFER_BPS;
  const safeAtrMult =
    input.trailAtrMultiplier !== undefined && Number.isFinite(input.trailAtrMultiplier) && input.trailAtrMultiplier > 0
      ? input.trailAtrMultiplier
      : TRAILING_RATCHET_DEFAULT_ATR_MULT;
  const safeStepFrac =
    input.stepAtrFraction !== undefined && Number.isFinite(input.stepAtrFraction) && input.stepAtrFraction >= 0
      ? input.stepAtrFraction
      : TRAILING_RATCHET_DEFAULT_STEP_ATR_FRACTION;
  const safeTick =
    typeof input.tickSize === "number" && Number.isFinite(input.tickSize) && input.tickSize > 0
      ? input.tickSize
      : 0;

  const baseHwm =
    Number.isFinite(input.highWaterPrice) && input.highWaterPrice > 0
      ? input.highWaterPrice
      : input.entryPrice;
  const nextHwm = isLong ? Math.max(baseHwm, input.currentPrice) : Math.min(baseHwm, input.currentPrice);
  const excursion = isLong ? nextHwm - input.entryPrice : input.entryPrice - nextHwm;
  const rMultiple = excursion / oneR;

  const breakevenStopPrice = computeBreakevenRunnerStop(isLong ? "buy" : "sell", input.entryPrice, safeFeeBps);
  const trailDistance = input.atrValue > 0 ? input.atrValue * safeAtrMult : 0;
  const minStep = input.atrValue > 0 ? input.atrValue * safeStepFrac : 0;

  const alreadyLockedBe = isLong
    ? input.currentStopPrice + 1e-9 >= breakevenStopPrice
    : input.currentStopPrice - 1e-9 <= breakevenStopPrice;

  const hold = (): TrailingStopRatchetResult => ({
    action: "HOLD",
    updated: false,
    breakevenLocked: alreadyLockedBe,
    nextStopPrice: input.currentStopPrice,
    nextHighWaterPrice: nextHwm,
    rMultiple,
    oneR,
    breakevenStopPrice,
    trailDistance,
    stepsMoved: 0,
  });

  if (rMultiple + 1e-9 < safeTriggerR) {
    return hold();
  }

  let steppedTrail: number | null = null;
  let trailSteps = 0;
  if (trailDistance > 0) {
    const rawTrail = isLong ? nextHwm - trailDistance : nextHwm + trailDistance;
    if (minStep > 0) {
      const rawGain = isLong ? rawTrail - input.currentStopPrice : input.currentStopPrice - rawTrail;
      if (rawGain + 1e-9 >= minStep) {
        trailSteps = Math.floor(rawGain / minStep + 1e-9);
        steppedTrail = isLong
          ? input.currentStopPrice + trailSteps * minStep
          : input.currentStopPrice - trailSteps * minStep;
      }
    } else {
      const improves = isLong
        ? rawTrail > input.currentStopPrice + 1e-9
        : rawTrail < input.currentStopPrice - 1e-9;
      if (improves) {
        steppedTrail = rawTrail;
        trailSteps = 1;
      }
    }
  }

  const beCandidate = alreadyLockedBe ? null : breakevenStopPrice;
  let candidate: number | null = null;
  let action: TrailingRatchetAction = "HOLD";
  let stepsMoved = 0;

  const trailBeatsBe =
    steppedTrail !== null &&
    (beCandidate === null || (isLong ? steppedTrail > beCandidate + 1e-9 : steppedTrail < beCandidate - 1e-9));

  if (trailBeatsBe && steppedTrail !== null) {
    candidate = steppedTrail;
    action = "ATR_TRAIL";
    stepsMoved = trailSteps;
  } else if (beCandidate !== null) {
    candidate = beCandidate;
    action = "BREAKEVEN_LOCK";
    stepsMoved = 1;
  }

  if (candidate === null) {
    return hold();
  }

  if (safeTick > 0) {
    candidate = isLong
      ? Math.floor(candidate / safeTick + 1e-9) * safeTick
      : Math.ceil(candidate / safeTick - 1e-9) * safeTick;
  }

  // Hard invariant 1: never cross the live market price.
  if (isLong ? candidate + 1e-9 >= input.currentPrice : candidate - 1e-9 <= input.currentPrice) {
    return hold();
  }

  // Hard invariant 2: strict monotonic non-widening vs currentStopPrice.
  if (isLong ? candidate <= input.currentStopPrice + 1e-9 : candidate >= input.currentStopPrice - 1e-9) {
    return hold();
  }

  const breakevenLocked = isLong
    ? candidate + 1e-9 >= breakevenStopPrice
    : candidate - 1e-9 <= breakevenStopPrice;

  return {
    action,
    updated: true,
    breakevenLocked,
    nextStopPrice: candidate,
    nextHighWaterPrice: nextHwm,
    rMultiple,
    oneR,
    breakevenStopPrice,
    trailDistance,
    stepsMoved,
  };
}
