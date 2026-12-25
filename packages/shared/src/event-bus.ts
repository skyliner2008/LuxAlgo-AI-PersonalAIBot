import { EventEmitter } from "node:events";
import type {
  AgentDecisionMark,
  ExecutionFillEvent,
  FeedMode,
  MarketBar,
  PineRunResult,
  PriceAlert,
  PriceTick,
  RiskHudState,
  Timeframe,
} from "./types.js";

export interface KernelEventMap {
  tick: PriceTick;
  barClosed: { symbol: string; timeframe: Timeframe; bar: MarketBar; bars: MarketBar[] };
  pineSignal: {
    strategyId: string;
    symbol: string;
    timeframe: Timeframe;
    action: "buy" | "sell";
    price: number;
    time: number;
    message: string;
    runResult: PineRunResult;
  };
  fill: ExecutionFillEvent;
  executionUpdated: { reason: string; symbol?: string };
  riskUpdated: RiskHudState;
  journalUpdated: { totalTrades: number; edgeScore: number | null };
  killSwitch: { on: boolean; reason?: string };
  decisionMark: AgentDecisionMark;
  modeChanged: { feedMode: FeedMode; symbol: string; timeframe: Timeframe };
  liveInsight: unknown;
  liveStatus: unknown;
  alertTriggered: PriceAlert;
  alertsUpdated: { count: number; activeCount: number };
}

export class KernelEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit<K extends keyof KernelEventMap>(event: K, payload: KernelEventMap[K]): void {
    this.emitter.emit(event, payload);
  }

  on<K extends keyof KernelEventMap>(event: K, listener: (payload: KernelEventMap[K]) => void): () => void {
    this.emitter.on(event, listener);
    return () => {
      this.emitter.off(event, listener);
    };
  }
}
