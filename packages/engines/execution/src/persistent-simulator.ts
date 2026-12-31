import { randomUUID } from "node:crypto";
import {
  simulatedBars,
  type PortBar,
  type PortBarRequest,
  type PortEquity,
  type PortOrder,
  type PortPosition,
  type PriceAnchor,
} from "@luxalgo/trade-relay";
import { type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  MAX_ANCHORS_PER_SYMBOL,
  buildPersistedSimSnapshot,
  computeSimFillPriceAt,
  healSimBootState,
  publicSimOrder,
  reconcileOcoAndRunnerLegs,
  spawnSimBracketLegs,
  syncSimParentLegs,
  validateAndApplyOrderPatch,
  type MakeSimOrderRequest,
  type SimOrder,
  type SimPosition,
} from "./simulator-helpers.js";
import {
  applySimTrailingRatchet,
  computeSimCarryDelta,
  initAndLoadSimDb,
  validateAndNormalizeSimOrder,
  type TrailingRatchetSyncOptions,
  type TrailingRatchetSyncResult,
} from "./simulator-runtime-ops.js";
import {
  SIMULATOR_CAPABILITIES,
  roundPriceToTick,
  roundQuantityToLot,
  type ModifyOrderPatch,
  type PersistentSimulatorOptions,
  type PersistentSimulatorPort,
} from "./simulator-types.js";

export * from "./carry-math.js";
export * from "./bracket-math.js";
export * from "./trailing-ratchet.js";
export * from "./instrument-precision.js";
export * from "./simulator-types.js";

export function createPersistentSimulator(options: PersistentSimulatorOptions): PersistentSimulatorPort {
  const positions = new Map<string, SimPosition>();
  const orders = new Map<string, SimOrder>();
  const byClientId = new Map<string, string>();
  const prices = new Map<string, number>();
  const anchors = new Map<string, PriceAnchor[]>();
  const { db, state: loaded }: { db: NodeSqliteDatabase; state: ReturnType<typeof initAndLoadSimDb>["state"] } =
    initAndLoadSimDb(options.dbPath, options.id, options.startingEquity, positions, orders, byClientId, prices, anchors);
  let startingEquity = loaded.startingEquity;
  let cash = loaded.cash;
  let lastPricePersistAt = 0;
  let lastCarryAtMs = loaded.lastCarryAtMs;
  let accruedCarryUsd = loaded.accruedCarryUsd;

  const persist = (): void => {
    const snapshot = buildPersistedSimSnapshot({
      startingEquity,
      cash,
      positions,
      orders,
      byClientId,
      prices,
      anchors,
      lastCarryAtMs,
      accruedCarryUsd,
    });
    db.prepare(
      `INSERT INTO simulator_state (id, snapshot_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET snapshot_json = excluded.snapshot_json, updated_at = excluded.updated_at`,
    ).run(options.id, JSON.stringify(snapshot), new Date().toISOString());
  };

  if (!loaded.hadSaved) {
    persist();
  }

  const syncParentLegs = (order: SimOrder): void => syncSimParentLegs(orders, order);

  // Boot crash-recovery reconciliation: restore missing clientOrderId indexes and cancel
  // orphaned open child bracket legs left behind when a symbol already went flat.
  if (loaded.hadSaved && healSimBootState(orders, byClientId, positions)) {
    persist();
  }

  const mark = (symbol: string, price: number): void => {
    prices.set(symbol, price);
    const list = anchors.get(symbol) ?? [];
    list.push({ time: Date.now(), price });
    if (list.length > MAX_ANCHORS_PER_SYMBOL) list.splice(0, list.length - MAX_ANCHORS_PER_SYMBOL);
    anchors.set(symbol, list);
  };

  const priceFor = (symbol: string, reference?: number): number => {
    if (reference !== undefined) mark(symbol, reference);
    return prices.get(symbol) ?? options.defaultFillPrice;
  };

  const makeOrder = (request: MakeSimOrderRequest, parentId?: string): SimOrder => {
    const order: SimOrder = {
      id: randomUUID(),
      ...(request.clientOrderId ? { clientOrderId: request.clientOrderId } : {}),
      symbol: request.symbol,
      side: request.side,
      type: request.type,
      status: "open",
      ...(request.quantity !== undefined ? { quantity: request.quantity } : {}),
      ...(request.notional !== undefined ? { notional: request.notional } : {}),
      ...(request.limitPrice !== undefined ? { limitPrice: request.limitPrice } : {}),
      ...(request.stopPrice !== undefined ? { stopPrice: request.stopPrice } : {}),
      filledQuantity: 0,
      submittedAt: new Date().toISOString(),
      timeInForce: request.timeInForce,
      ...(request.trailAmount !== undefined ? { trailAmount: request.trailAmount } : {}),
      ...(request.trailPercent !== undefined ? { trailPercent: request.trailPercent } : {}),
      ...(parentId ? { parentId } : {}),
    };
    orders.set(order.id, order);
    if (order.clientOrderId) byClientId.set(order.clientOrderId, order.id);
    return order;
  };

  const applyFill = (order: SimOrder, rawFillPrice: number): void => {
    const fillPrice = options.enableInstrumentPrecision
      ? roundPriceToTick(order.symbol, rawFillPrice)
      : rawFillPrice;
    const rawQty = order.quantity ?? (order.notional !== undefined ? order.notional / fillPrice : 0);
    const quantity = options.enableInstrumentPrecision
      ? roundQuantityToLot(order.symbol, rawQty)
      : Number(rawQty.toFixed(8));
    const signed = order.side === "buy" ? quantity : -quantity;
    const existing = positions.get(order.symbol) ?? { quantity: 0, avgEntryPrice: 0 };

    const increasing = existing.quantity === 0 || Math.sign(existing.quantity) === Math.sign(signed);
    const next = existing.quantity + signed;
    if (increasing) {
      const totalCost = existing.avgEntryPrice * Math.abs(existing.quantity) + fillPrice * Math.abs(signed);
      existing.avgEntryPrice = Math.abs(next) > 0 ? totalCost / Math.abs(next) : fillPrice;
    } else if (Math.sign(next) !== Math.sign(existing.quantity) && next !== 0) {
      existing.avgEntryPrice = fillPrice;
    }
    existing.quantity = Number(next.toFixed(8));
    const wentFlat = Math.abs(existing.quantity) < 1e-8;
    if (wentFlat) positions.delete(order.symbol);
    else positions.set(order.symbol, existing);

    cash -= signed * fillPrice;
    if (prices.get(order.symbol) !== fillPrice) mark(order.symbol, fillPrice);
    order.status = "filled";
    order.filledQuantity = quantity;
    order.filledAvgPrice = fillPrice;
    if (order.quantity === undefined) order.quantity = quantity;

    reconcileOcoAndRunnerLegs(orders, order, wentFlat);
    syncParentLegs(order);
    spawnSimBracketLegs({
      parent: order,
      prices,
      defaultFillPrice: options.defaultFillPrice,
      enablePartialTp1Runner: options.enablePartialTp1Runner,
      makeOrder,
    });
    persist();
    options.onFill?.(publicSimOrder(order));
  };

  const fillPriceAt = (order: SimOrder, price: number): number | undefined =>
    computeSimFillPriceAt(order, price, options.enableLiquiditySlippage);

  const sweep = (symbol: string, price: number): PortOrder[] => {
    const filled: PortOrder[] = [];
    for (const order of orders.values()) {
      if (order.symbol !== symbol || order.status !== "open") continue;
      const fillPrice = fillPriceAt(order, price);
      if (fillPrice !== undefined) {
        applyFill(order, fillPrice);
        filled.push(publicSimOrder(order));
      }
    }
    return filled;
  };

  return {
    id: options.id,
    broker: "simulator",
    environment: "simulated",
    capabilities: () => ({ ...SIMULATOR_CAPABILITIES, orderTypes: [...SIMULATOR_CAPABILITIES.orderTypes] }),

    placeOrder: async (request) => {
      const existingId = byClientId.get(request.clientOrderId);
      if (existingId) return publicSimOrder(orders.get(existingId)!);

      const price = priceFor(request.symbol, request.referencePrice);
      const normalizedReq = validateAndNormalizeSimOrder(request, price, options.enableInstrumentPrecision);
      const order = makeOrder(normalizedReq);
      if (normalizedReq.bracket) order.bracketSpec = normalizedReq.bracket;

      const fillPrice = fillPriceAt(order, price);
      if (fillPrice !== undefined) {
        applyFill(order, fillPrice);
      } else {
        persist();
      }
      return publicSimOrder(order);
    },

    getOrder: async (orderId) => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      return publicSimOrder(order);
    },

    listOrders: async (listOptions) => {
      const status = listOptions?.status ?? "open";
      const all = [...orders.values()].reverse();
      const matching = all.filter((order) =>
        status === "all" ? true : status === "open" ? order.status === "open" : order.status !== "open",
      );
      return matching.slice(0, listOptions?.limit ?? 100).map(publicSimOrder);
    },

    cancelOrder: async (orderId) => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      if (order.status === "open" || order.status === "pending") {
        order.status = "canceled";
        syncParentLegs(order);
        persist();
      }
    },

    modifyOrder: (orderId: string, patch: ModifyOrderPatch): PortOrder => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      if (order.status !== "open" && order.status !== "pending") {
        throw new Error(`simulator: cannot modify ${order.status} order ${orderId}`);
      }
      validateAndApplyOrderPatch({
        order,
        patch,
        prices,
        defaultFillPrice: options.defaultFillPrice,
        enableInstrumentPrecision: options.enableInstrumentPrecision,
      });
      syncParentLegs(order);
      persist();
      return publicSimOrder(order);
    },

    cancelAllOrders: async () => {
      let count = 0;
      for (const order of orders.values()) {
        if (order.status === "open" || order.status === "pending") {
          order.status = "canceled";
          syncParentLegs(order);
          count += 1;
        }
      }
      if (count > 0) persist();
      return count;
    },

    getPositions: async () =>
      [...positions.entries()].map(([symbol, position]): PortPosition => ({
        symbol,
        quantity: position.quantity,
        marketValue: Number((position.quantity * (prices.get(symbol) ?? position.avgEntryPrice)).toFixed(2)),
        averageEntryPrice: Number(position.avgEntryPrice.toFixed(4)),
      })),

    getEquity: async (): Promise<PortEquity> => {
      let value = cash;
      for (const [symbol, position] of positions) {
        value += position.quantity * (prices.get(symbol) ?? position.avgEntryPrice);
      }
      return {
        equity: Number(value.toFixed(2)),
        currency: options.currency,
        cash: Number(cash.toFixed(2)),
      };
    },

    getTrades: async () =>
      [...orders.values()]
        .filter((order) => order.status === "filled" && order.filledAvgPrice !== undefined && order.filledQuantity > 0)
        .map((order) => ({
          symbol: order.symbol,
          side: order.side,
          quantity: order.filledQuantity,
          price: order.filledAvgPrice!,
          ...(order.submittedAt ? { executedAt: order.submittedAt } : {}),
        })),

    getBars: async (symbol: string, request: PortBarRequest): Promise<PortBar[]> =>
      simulatedBars(symbol, anchors.get(symbol) ?? [], request),

    updatePrice: (symbol, price) => {
      mark(symbol, price);
      const filled = sweep(symbol, price);
      const nowMs = Date.now();
      if (filled.length === 0 && nowMs - lastPricePersistAt > 15_000) {
        lastPricePersistAt = nowMs;
        persist();
      }
      return filled;
    },

    lastPrice: (symbol) => prices.get(symbol),

    reset: (newStartingEquity?: number) => {
      if (newStartingEquity && newStartingEquity > 0) {
        startingEquity = newStartingEquity;
      }
      cash = startingEquity;
      positions.clear();
      orders.clear();
      byClientId.clear();
      lastCarryAtMs = 0;
      accruedCarryUsd = 0;
      persist();
    },

    getStartingEquity: () => startingEquity,

    applyCarryCosts: (nowMs: number, seedFromMs?: number): number => {
      if (!options.enableCarryCosts || !Number.isFinite(nowMs) || nowMs <= 0) return 0;
      const fromMs = lastCarryAtMs > 0 ? lastCarryAtMs : typeof seedFromMs === "number" && Number.isFinite(seedFromMs) && seedFromMs > 0 ? seedFromMs : nowMs;
      if (nowMs <= fromMs) return 0;
      const totalCashDelta = computeSimCarryDelta(positions, prices, fromMs, nowMs);
      lastCarryAtMs = nowMs;
      if (Math.abs(totalCashDelta) > 0) {
        cash += totalCashDelta;
        accruedCarryUsd += -totalCashDelta;
      }
      persist();
      return totalCashDelta;
    },

    getCarryAccruedUsd: () => accruedCarryUsd,

    applyTrailingRatchet: (
      symbol: string,
      atrValue: number,
      ratchetOptions?: TrailingRatchetSyncOptions,
    ): TrailingRatchetSyncResult[] => {
      const { results, dirty } = applySimTrailingRatchet({
        symbol,
        atrValue,
        prices,
        positions,
        orders,
        ratchetOptions,
        syncParentLegs,
      });
      if (dirty) persist();
      return results;
    },

    getRawOrderMeta: (orderId: string) => {
      const o = orders.get(orderId);
      if (!o) return undefined;
      return {
        ...(o.parentId ? { parentId: o.parentId } : {}),
        ...(o.ocoSiblingId ? { ocoSiblingId: o.ocoSiblingId } : {}),
      };
    },

    closeDb: () => {
      persist();
      db.close();
    },
  };
}
