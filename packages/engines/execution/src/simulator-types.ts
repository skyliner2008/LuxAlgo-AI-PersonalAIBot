/**
 * Public types, capabilities, and asset-class instrument precision wrappers
 * for the Persistent Paper Simulator.
 * Extracted from `persistent-simulator.ts` (Cycle 771).
 */

import type { PortCapabilities, PortOrder, SimulatorPort } from "@luxalgo/trade-relay";
import { resolveCarryAssetClass } from "./carry-math.js";
import {
  getInstrumentPrecisionSpec,
  normalizeOrderPrecisionWithSpec,
  roundPriceToTickSize,
  roundQuantityToLotStep,
  type InstrumentPrecisionSpec,
  type OrderPrecisionResult,
} from "./instrument-precision.js";
import type { TrailingRatchetSyncOptions, TrailingRatchetSyncResult } from "./simulator-runtime-ops.js";

export type { TrailingRatchetSyncOptions, TrailingRatchetSyncResult };

export interface PersistentSimulatorOptions {
  id: string;
  dbPath: string;
  startingEquity: number;
  defaultFillPrice: number;
  currency: string;
  /** When true, market/stop/trailing_stop fills apply adverse asset-class liquidity slippage (Crypto 3bp, Metals 2.5bp, FX 1bp, Equity 2bp). */
  enableLiquiditySlippage?: boolean;
  /** When true, bracket orders split TP into 50% TP1 (moves SL to +8bp breakeven on remaining 50%) + 50% TP2 runner. */
  enablePartialTp1Runner?: boolean;
  /** When true, `applyCarryCosts(nowMs)` debits/credits 8h crypto funding & 22:00 UTC triple-Wednesday FX/metals swap. */
  enableCarryCosts?: boolean;
  /** When true, `placeOrder`/`modifyOrder`/`applyFill` enforce deterministic asset-class tick-size, lot-step & `$10` min-notional rounding. */
  enableInstrumentPrecision?: boolean;
  onFill?: (order: PortOrder) => void;
}

/** Resolves asset-class tick-size, lot-step & min-notional spec (exact parity with Mobile `QuantPaperEngine`). */
export function resolveInstrumentPrecision(rawSymbol: string): InstrumentPrecisionSpec {
  return getInstrumentPrecisionSpec(resolveCarryAssetClass(rawSymbol));
}

/** Rounds price to nearest instrument tick using half-up parity with Kotlin. */
export function roundPriceToTick(rawSymbol: string, price: number): number {
  return roundPriceToTickSize(price, resolveInstrumentPrecision(rawSymbol));
}

/** Floors quantity to instrument lot-step with exact IEEE-754 parity with Kotlin. */
export function roundQuantityToLot(rawSymbol: string, quantity: number): number {
  return roundQuantityToLotStep(quantity, resolveInstrumentPrecision(rawSymbol));
}

/** Validates & normalizes order price, quantity, and min-notional before admission. */
export function normalizeOrderPrecision(
  rawSymbol: string,
  rawQuantity: number,
  rawPrice: number,
): OrderPrecisionResult {
  return normalizeOrderPrecisionWithSpec(resolveInstrumentPrecision(rawSymbol), rawQuantity, rawPrice);
}

export interface ModifyOrderPatch {
  limitPrice?: number;
  stopPrice?: number;
  quantity?: number;
}

export type PersistentSimulatorPort = SimulatorPort & {
  reset: (newStartingEquity?: number) => void;
  getStartingEquity: () => number;
  modifyOrder: (orderId: string, patch: ModifyOrderPatch) => PortOrder;
  getRawOrderMeta: (orderId: string) => { parentId?: string; ocoSiblingId?: string } | undefined;
  applyCarryCosts: (nowMs: number, seedFromMs?: number) => number;
  getCarryAccruedUsd: () => number;
  applyTrailingRatchet: (
    symbol: string,
    atrValue: number,
    ratchetOptions?: TrailingRatchetSyncOptions,
  ) => TrailingRatchetSyncResult[];
  closeDb: () => void;
};

export const SIMULATOR_CAPABILITIES: PortCapabilities = {
  orderTypes: ["market", "limit", "stop", "stop_limit", "trailing_stop"],
  brackets: true,
  trailing: true,
  notionalMarket: true,
  fractional: true,
};
