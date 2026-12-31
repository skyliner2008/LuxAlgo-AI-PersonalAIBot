import { randomUUID } from "node:crypto";
import {
  createEngine,
  createNotifier,
  type BrokerPort,
  type Engine,
  type PortOrder,
  type RelayConfig,
  type SignalRecord,
  type StorageDriver,
} from "@luxalgo/trade-relay";
import type { KernelEventBus } from "@luxalgo-ai/shared";
import { buildOrderSubmitPayload, ENDPOINT_ID } from "./execution-helpers.js";
import { emitBlockedDecisionMark } from "./execution-snapshot.js";
import type { ExecutionVenueId, SubmitOrderInput } from "./execution-venue-ops.js";

/**
 * Engine construction & order/webhook ingestion delegates extracted from
 * `ExecutionEngineService` (`index.ts`, Cycle 816) — strict acyclic DAG.
 */
export function buildExecutionRelayEngine(params: {
  config: RelayConfig;
  storage: StorageDriver;
  simulator: BrokerPort;
  activeVenueId: ExecutionVenueId;
  activePort: BrokerPort;
}): Engine {
  const ports = new Map<string, BrokerPort>([["simulator", params.simulator]]);
  if (params.activeVenueId !== "simulator") {
    ports.set(params.activeVenueId, params.activePort);
  }
  const notifier = createNotifier(params.config.notifications ?? []);
  return createEngine({
    config: params.config,
    storage: params.storage,
    ports,
    notifier,
  });
}

export async function submitExecutionOrder(params: {
  input: SubmitOrderInput;
  engine: Engine;
  bus: KernelEventBus;
  activeVenueId: ExecutionVenueId;
  lastPrice: (symbol: string) => number | undefined;
  onFill: (order: PortOrder, venueId: ExecutionVenueId) => void;
}): Promise<SignalRecord> {
  const { input, engine, bus, activeVenueId, lastPrice, onFill } = params;
  const symbol = input.symbol.toUpperCase();
  const refPrice = input.price ?? lastPrice(symbol);
  const payload = buildOrderSubmitPayload(input, symbol, refPrice, `sig-${randomUUID().slice(0, 8)}`);

  const record = await engine.ingest(ENDPOINT_ID, JSON.stringify(payload), {
    sourceIp: input.source ?? "luxalgo-ai-terminal",
  });

  if (activeVenueId !== "simulator" && record.status === "executed" && record.order) {
    onFill(record.order, activeVenueId);
  }

  if (record.status === "rejected" && refPrice !== undefined) {
    emitBlockedDecisionMark({
      bus,
      symbol,
      price: refPrice,
      title: `GUARDRAIL BLOCKED ${input.action.toUpperCase()} ${symbol}`,
      record,
    });
  }

  bus.emit("executionUpdated", { reason: `signal_${record.status}`, symbol });
  return record;
}

export async function ingestTradingViewExecutionWebhook(params: {
  rawBody: string;
  sourceIp: string;
  engine: Engine;
  bus: KernelEventBus;
  activeVenueId: ExecutionVenueId;
  lastPrice: (symbol: string) => number | undefined;
  onFill: (order: PortOrder, venueId: ExecutionVenueId) => void;
}): Promise<SignalRecord> {
  const { rawBody, sourceIp, engine, bus, activeVenueId, lastPrice, onFill } = params;
  const record = await engine.ingest(ENDPOINT_ID, rawBody, { sourceIp });
  const symbol = record.signal?.symbol ?? "UNKNOWN";
  const refPrice = record.signal?.referencePrice ?? (symbol !== "UNKNOWN" ? lastPrice(symbol) : undefined);

  if (activeVenueId !== "simulator" && record.status === "executed" && record.order) {
    onFill(record.order, activeVenueId);
  }

  if (record.status === "rejected" && refPrice !== undefined) {
    emitBlockedDecisionMark({
      bus,
      symbol,
      price: refPrice,
      title: `TV WEBHOOK BLOCKED ${symbol}`,
      record,
    });
  }

  bus.emit("executionUpdated", { reason: `tv_webhook_${record.status}`, symbol });
  return record;
}
