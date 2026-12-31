/**
 * OCO bracket and partial TP1/runner leg spawner for the Persistent Paper Simulator.
 * Extracted from `simulator-helpers.ts` (Cycle 776).
 */
import {
  BREAKEVEN_RUNNER_BUFFER_BPS,
  PARTIAL_TP_FRACTION,
  computeBreakevenRunnerStop,
  computePartialTp1Level,
  splitQuantityForPartialTp,
} from "./bracket-math.js";
import { publicSimOrder, type MakeSimOrderRequest, type SimOrder } from "./simulator-helpers.js";

export function spawnSimBracketLegs(params: {
  parent: SimOrder;
  prices: Map<string, number>;
  defaultFillPrice: number;
  enablePartialTp1Runner?: boolean;
  makeOrder: (req: MakeSimOrderRequest, parentId?: string) => SimOrder;
}): void {
  const { parent, prices, defaultFillPrice, enablePartialTp1Runner, makeOrder } = params;
  if (!parent.bracketSpec) return;
  const spec = parent.bracketSpec;
  parent.bracketSpec = undefined;
  const exitSide = parent.side === "buy" ? "sell" : "buy";
  const quantity = parent.filledQuantity;
  const entryRef = parent.filledAvgPrice ?? prices.get(parent.symbol) ?? defaultFillPrice;
  const legs: SimOrder[] = [];

  if (
    enablePartialTp1Runner &&
    spec.takeProfitPrice !== undefined &&
    spec.stopLossPrice !== undefined &&
    entryRef > 0
  ) {
    const [tp1Qty, runnerQty] = splitQuantityForPartialTp(quantity, PARTIAL_TP_FRACTION);
    if (tp1Qty > 1e-8 && runnerQty > 1e-8) {
      const tp1Price = Number(
        computePartialTp1Level(parent.side, entryRef, spec.takeProfitPrice, PARTIAL_TP_FRACTION).toFixed(8),
      );
      const beStopPrice = Number(
        computeBreakevenRunnerStop(parent.side, entryRef, BREAKEVEN_RUNNER_BUFFER_BPS).toFixed(8),
      );
      const tp1Leg = makeOrder(
        {
          symbol: parent.symbol,
          side: exitSide,
          type: "limit",
          quantity: tp1Qty,
          limitPrice: tp1Price,
          timeInForce: "gtc",
          clientOrderId: `${parent.clientOrderId ?? parent.id}:tp1`,
        },
        parent.id,
      );
      const tp2Leg = makeOrder(
        {
          symbol: parent.symbol,
          side: exitSide,
          type: "limit",
          quantity: runnerQty,
          limitPrice: spec.takeProfitPrice,
          timeInForce: "gtc",
          clientOrderId: `${parent.clientOrderId ?? parent.id}:tp2`,
        },
        parent.id,
      );
      const slLeg = makeOrder(
        {
          symbol: parent.symbol,
          side: exitSide,
          type: spec.stopLossLimitPrice !== undefined ? "stop_limit" : "stop",
          quantity,
          stopPrice: spec.stopLossPrice,
          ...(spec.stopLossLimitPrice !== undefined ? { limitPrice: spec.stopLossLimitPrice } : {}),
          timeInForce: "gtc",
          clientOrderId: `${parent.clientOrderId ?? parent.id}:sl`,
        },
        parent.id,
      );
      tp1Leg.runnerStopOrderId = slLeg.id;
      tp1Leg.runnerQty = runnerQty;
      tp1Leg.runnerBeStopPrice = beStopPrice;
      tp2Leg.ocoSiblingId = slLeg.id;
      slLeg.ocoSiblingId = tp2Leg.id;
      slLeg.ocoCancelIds = [tp1Leg.id, tp2Leg.id];
      slLeg.initialStopPrice = spec.stopLossPrice;
      slLeg.ratchetEntryPrice = entryRef;
      slLeg.ratchetHighWater = entryRef;
      legs.push(tp1Leg, tp2Leg, slLeg);
      parent.legs = legs.map(publicSimOrder);
      return;
    }
  }

  if (spec.takeProfitPrice !== undefined) {
    legs.push(
      makeOrder(
        {
          symbol: parent.symbol,
          side: exitSide,
          type: "limit",
          quantity,
          limitPrice: spec.takeProfitPrice,
          timeInForce: "gtc",
          clientOrderId: `${parent.clientOrderId ?? parent.id}:tp`,
        },
        parent.id,
      ),
    );
  }
  if (spec.stopLossPrice !== undefined) {
    const slLeg = makeOrder(
      {
        symbol: parent.symbol,
        side: exitSide,
        type: spec.stopLossLimitPrice !== undefined ? "stop_limit" : "stop",
        quantity,
        stopPrice: spec.stopLossPrice,
        ...(spec.stopLossLimitPrice !== undefined ? { limitPrice: spec.stopLossLimitPrice } : {}),
        timeInForce: "gtc",
        clientOrderId: `${parent.clientOrderId ?? parent.id}:sl`,
      },
      parent.id,
    );
    slLeg.initialStopPrice = spec.stopLossPrice;
    slLeg.ratchetEntryPrice = entryRef;
    slLeg.ratchetHighWater = entryRef;
    legs.push(slLeg);
  }
  if (legs.length === 2) {
    legs[0]!.ocoSiblingId = legs[1]!.id;
    legs[1]!.ocoSiblingId = legs[0]!.id;
  }
  parent.legs = legs.map(publicSimOrder);
}
