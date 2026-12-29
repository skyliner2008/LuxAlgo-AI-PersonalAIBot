/**
 * Snapshot loading & blocked-decision telemetry helpers extracted from
 * `packages/engines/execution/src/index.ts` (Wave 104, Cycle 586) —
 * strict acyclic DAG, zero API/behavior drift.
 */
import { randomUUID } from "node:crypto";
import {
  tradeStatsForPort,
  type BrokerPort,
  type Engine,
  type PortEquity,
  type PortOrder,
  type PortPosition,
  type RiskConfig,
  type SignalRecord,
} from "@luxalgo/trade-relay";
import type { KernelEventBus } from "@luxalgo-ai/shared";
import { buildBlockedDecisionSummary, computeMarkedPositions } from "./execution-helpers.js";
import type { ExecutionVenueId, ExecutionVenueView } from "./execution-venue-ops.js";
import type { WatchAccountView } from "./watch-accounts.js";

export interface ExecutionSnapshotView {
  activeVenueId: ExecutionVenueId;
  activeEnvironment: string;
  brokerError: string | null;
  status: ReturnType<Engine["status"]>;
  equity: PortEquity;
  startingEquity: number;
  unrealizedPnl: number;
  positions: Array<PortPosition & { currentPrice: number; unrealizedPnl: number; unrealizedPnlPct: number }>;
  openOrders: PortOrder[];
  recentOrders: PortOrder[];
  guardrails: RiskConfig;
  accountStats: Awaited<ReturnType<typeof tradeStatsForPort>> | null;
  venues: ExecutionVenueView[];
  watchAccounts: WatchAccountView[];
}

export function emitBlockedDecisionMark(params: {
  bus: KernelEventBus;
  symbol: string;
  price: number;
  title: string;
  record: SignalRecord;
}): void {
  params.bus.emit("decisionMark", {
    id: randomUUID(),
    time: Date.now(),
    symbol: params.symbol,
    price: params.price,
    action: "blocked",
    title: params.title,
    summary: buildBlockedDecisionSummary(params.record),
    source: "relay",
    signalId: params.record.id,
  });
}

export async function loadExecutionSnapshot(params: {
  activeVenueId: ExecutionVenueId;
  activePort: BrokerPort;
  simulatorStartingEquity: number;
  status: ReturnType<Engine["status"]>;
  guardrails: RiskConfig;
  venues: ExecutionVenueView[];
  watchAccounts: WatchAccountView[];
  lastPrice: (symbol: string) => number | undefined;
}): Promise<ExecutionSnapshotView> {
  const { activeVenueId, activePort, simulatorStartingEquity } = params;
  let brokerError: string | null = null;
  let equity: PortEquity = { equity: simulatorStartingEquity, cash: simulatorStartingEquity, currency: "USD" };
  let rawPositions: PortPosition[] = [];
  let openOrders: PortOrder[] = [];
  let recentOrders: PortOrder[] = [];
  let accountStats: Awaited<ReturnType<typeof tradeStatsForPort>> | null = null;

  try {
    const [eq, pos, open, recent, stats] = await Promise.all([
      activePort.getEquity(),
      activePort.getPositions(),
      activePort.listOrders({ status: "open", limit: 100 }),
      activePort.listOrders({ status: "all", limit: 50 }).catch(() => []),
      tradeStatsForPort(activePort).catch(() => null),
    ]);
    equity = eq;
    rawPositions = pos;
    openOrders = open;
    recentOrders = recent;
    accountStats = stats;
  } catch (e) {
    brokerError = e instanceof Error ? e.message : String(e);
    if (activeVenueId !== "simulator") {
      // Still attempt to fetch open orders for read-limited sandboxes like Tradier
      openOrders = await activePort.listOrders({ status: "open", limit: 50 }).catch(() => []);
    }
  }

  const { positions, totalUnrealized } = computeMarkedPositions(rawPositions, params.lastPrice);

  return {
    activeVenueId,
    activeEnvironment: activePort.environment,
    brokerError,
    status: params.status,
    equity,
    startingEquity: activeVenueId === "simulator" ? simulatorStartingEquity : equity.equity,
    unrealizedPnl: totalUnrealized,
    positions,
    openOrders,
    recentOrders,
    guardrails: params.guardrails,
    accountStats,
    venues: params.venues,
    watchAccounts: params.watchAccounts,
  };
}
