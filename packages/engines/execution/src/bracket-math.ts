/**
 * Pure bracket TP1/runner & liquidity slippage pricing math extracted from `persistent-simulator.ts`.
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine`.
 */

import { resolveCarryAssetClass } from "./carry-math.js";

export const PARTIAL_TP_FRACTION = 0.5;
export const BREAKEVEN_RUNNER_BUFFER_BPS = 8.0;

/** Computes TP1 price partway between entry and final TP2 (exact parity with Mobile `QuantPaperEngine`). */
export function computePartialTp1Level(
  side: "buy" | "sell",
  entryPrice: number,
  finalTpPrice: number,
  fraction = PARTIAL_TP_FRACTION,
): number {
  if (!Number.isFinite(entryPrice) || !Number.isFinite(finalTpPrice) || entryPrice <= 0 || finalTpPrice <= 0) {
    return finalTpPrice;
  }
  const f = Math.max(0.05, Math.min(0.95, Number.isFinite(fraction) ? fraction : PARTIAL_TP_FRACTION));
  const raw = entryPrice + (finalTpPrice - entryPrice) * f;
  return side === "buy" ? Math.min(finalTpPrice, raw) : Math.max(finalTpPrice, raw);
}

/** Computes fee-covered breakeven stop for the remaining runner (`+8bp` default; exact parity with Mobile). */
export function computeBreakevenRunnerStop(
  side: "buy" | "sell",
  entryPrice: number,
  feeBufferBps = BREAKEVEN_RUNNER_BUFFER_BPS,
): number {
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return entryPrice;
  const bps = Number.isFinite(feeBufferBps) && feeBufferBps >= 0 ? feeBufferBps : BREAKEVEN_RUNNER_BUFFER_BPS;
  const mult = bps / 10_000;
  return side === "buy" ? entryPrice * (1 + mult) : entryPrice * (1 - mult);
}

/** Splits quantity into `[tp1Qty, runnerQty]` rounded to 8dp with zero rounding dust. */
export function splitQuantityForPartialTp(
  quantity: number,
  fraction = PARTIAL_TP_FRACTION,
): [number, number] {
  if (!Number.isFinite(quantity) || quantity <= 0) return [0, 0];
  const f = Math.max(0.05, Math.min(0.95, Number.isFinite(fraction) ? fraction : PARTIAL_TP_FRACTION));
  const tp1Qty = Number((quantity * f).toFixed(8));
  const runnerQty = Number((quantity - tp1Qty).toFixed(8));
  return [tp1Qty, runnerQty];
}

/** Asset-class liquidity slippage profile matching `@luxalgo-ai/llm-router` & Mobile `QuantPaperEngine`. */
export function resolveAssetSlippageBps(rawSymbol: string): number {
  switch (resolveCarryAssetClass(rawSymbol)) {
    case "fx":
      return 1.0;
    case "crypto":
      return 3.0;
    case "metals":
      return 2.5;
    case "equity":
      return 2.0;
  }
}

export function applySlippageToFillPrice(price: number, side: "buy" | "sell", slippageBps: number): number {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(slippageBps) || slippageBps <= 0) return price;
  const rate = slippageBps / 10_000;
  return side === "buy" ? price * (1 + rate) : price * (1 - rate);
}

export interface QuantizedTrailingStopResult {
  activated: boolean;
  updated: boolean;
  nextStopPrice: number;
  nextHighWaterPrice: number;
  quantizedStepsMoved: number;
}

/**
 * Deterministic trailing-stop activation threshold + minimum step-increment quantization.
 * Avoids sub-tick stop thrashing while guaranteeing strict monotonicity & no cross-market stop placement.
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine.evaluateQuantizedTrailingStop`.
 */
export function evaluateQuantizedTrailingStop(params: {
  side: "buy" | "sell" | "long" | "short";
  entryPrice: number;
  highWaterPrice: number;
  currentPrice: number;
  currentStopPrice: number;
  trailDistance: number;
  activationDistance: number;
  minStepIncrement: number;
  tickSize?: number;
}): QuantizedTrailingStopResult {
  const {
    entryPrice,
    highWaterPrice,
    currentPrice,
    currentStopPrice,
    trailDistance,
    activationDistance,
    minStepIncrement,
    tickSize,
  } = params;
  if (
    !Number.isFinite(entryPrice) || !Number.isFinite(currentPrice) ||
    !Number.isFinite(currentStopPrice) || !Number.isFinite(trailDistance) ||
    !Number.isFinite(minStepIncrement) ||
    entryPrice <= 0 || currentPrice <= 0 || trailDistance <= 0 || minStepIncrement <= 0
  ) {
    return {
      activated: false,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: highWaterPrice,
      quantizedStepsMoved: 0,
    };
  }
  const s = params.side.trim().toLowerCase();
  const isLong = s === "buy" || s === "long";
  const baseHwm = Number.isFinite(highWaterPrice) && highWaterPrice > 0 ? highWaterPrice : entryPrice;
  const nextHwm = isLong ? Math.max(baseHwm, currentPrice) : Math.min(baseHwm, currentPrice);
  const safeAct = Number.isFinite(activationDistance) && activationDistance > 0 ? activationDistance : 0;
  const excursion = isLong ? nextHwm - entryPrice : entryPrice - nextHwm;
  if (excursion + 1e-9 < safeAct) {
    return {
      activated: false,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: nextHwm,
      quantizedStepsMoved: 0,
    };
  }

  const rawCandidate = isLong ? nextHwm - trailDistance : nextHwm + trailDistance;
  const rawGain = isLong ? rawCandidate - currentStopPrice : currentStopPrice - rawCandidate;
  if (rawGain + 1e-9 < minStepIncrement) {
    return {
      activated: true,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: nextHwm,
      quantizedStepsMoved: 0,
    };
  }
  const steps = Math.floor(rawGain / minStepIncrement + 1e-9);
  let candidate = isLong
    ? currentStopPrice + steps * minStepIncrement
    : currentStopPrice - steps * minStepIncrement;
  if (typeof tickSize === "number" && Number.isFinite(tickSize) && tickSize > 0) {
    candidate = Math.floor(candidate / tickSize + 0.5 + 1e-9) * tickSize;
  }

  const validTighten = isLong
    ? candidate > currentStopPrice + 1e-9 && candidate < currentPrice - 1e-9
    : candidate < currentStopPrice - 1e-9 && candidate > currentPrice + 1e-9;
  if (!validTighten || steps <= 0) {
    return {
      activated: true,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: nextHwm,
      quantizedStepsMoved: 0,
    };
  }
  return {
    activated: true,
    updated: true,
    nextStopPrice: candidate,
    nextHighWaterPrice: nextHwm,
    quantizedStepsMoved: steps,
  };
}
