import type {
  AgentDecisionMark,
  AutonomyMode,
  FeedMode,
  MarketBar,
  PineRunResult,
  PineStrategyFile,
  PriceAlert,
  PriceTick,
  RiskHudState,
  SymbolSpec,
  Timeframe,
} from "@luxalgo-ai/shared";

export type WorkspaceTab =
  | "terminal"
  | "intelligence"
  | "risk"
  | "execution"
  | "journal"
  | "agents";

export interface PositionView {
  symbol: string;
  quantity: number;
  marketValue: number;
  averageEntryPrice: number;
  currentPrice: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
}

export interface OrderView {
  id: string;
  clientOrderId?: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  status: string;
  quantity?: number;
  notional?: number;
  limitPrice?: number;
  stopPrice?: number;
  filledQuantity: number;
  filledAvgPrice?: number;
  submittedAt?: string;
}

export interface SignalDecision {
  rule: string;
  outcome: "pass" | "reject" | "skip";
  reason?: string;
}

export interface SignalView {
  id: string;
  endpointId: string;
  receivedAt: string;
  status: string;
  sourceIp?: string;
  rawBody: string;
  error?: string;
  latencyMs?: number;
  decisions?: SignalDecision[];
  signal?: {
    action?: string;
    symbol?: string;
    quantity?: number;
    notional?: number;
    orderType?: string;
    takeProfit?: number;
    stopLoss?: number;
  };
  order?: OrderView;
}

export interface GuardrailsView {
  allowAnySymbol?: boolean;
  symbolAllowlist?: string[];
  maxOrdersPerDay?: number;
  maxDailyLoss?: number;
  noDailyLossLimit?: boolean;
  maxPositionSize?: { quantity?: number; notional?: number };
  unlimitedPositionSize?: boolean;
  dedupeWindowSec?: number;
  cooldownSec?: number;
}

export interface CredentialFieldView {
  key: string;
  label: string;
  secret: boolean;
}

export interface BrokerView {
  id: string;
  displayName: string;
  credentials?: CredentialFieldView[];
  readOnlySetup?: string;
  supportsBars?: boolean;
  executionSupported: boolean;
  mode: "simulator" | "execute-ready" | "watch-only";
}

export type ExecutionVenueId = "simulator" | "alpaca" | "binance-testnet" | "tradier-sandbox";

export interface ExecutionVenueView {
  id: ExecutionVenueId;
  broker: string;
  label: string;
  environment: "simulated" | "paper" | "sandbox" | "live";
  active: boolean;
  configured: boolean;
  maskedCredentials: Record<string, string>;
  capabilities: {
    orderTypes: string[];
    brackets: boolean;
    trailing: boolean;
    notionalMarket: boolean;
    fractional: boolean;
  };
  requiresLiveAcknowledgement: boolean;
  lastCheckedAt?: string;
  lastError?: string | null;
}

export interface WatchAccountView {
  id: string;
  broker: string;
  displayName: string;
  label: string;
  maskedCredentials: Record<string, string>;
  createdAt: string;
  lastSyncAt: string | null;
  lastError: string | null;
  totalEquity: number | null;
  totalCash: number | null;
  currency: string | null;
  positionsCount: number;
  tradesCount: number;
  accounts: Array<{
    accountId: string;
    name?: string;
    environment: string;
    currency: string;
    equity: number;
    cash?: number;
    positions: Array<{ symbol: string; quantity: number; marketValue?: number; averageEntryPrice?: number }>;
  }>;
}

export interface ChaosCheckResultView {
  id: string;
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

export interface ChaosSuiteReportView {
  ok: boolean;
  passedCount: number;
  totalCount: number;
  totalDurationMs: number;
  ranAt: string;
  checks: ChaosCheckResultView[];
}

export type TradingViewMarket = "america" | "thailand" | "crypto" | "forex" | "cfd" | "global";

export type TradingViewRating = "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG_SELL";

export interface TradingViewQuoteView {
  symbol: string;
  ticker: string;
  exchange: string;
  description: string;
  market: TradingViewMarket;
  close: number;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  changePct: number | null;
  rsi: number | null;
  macd: number | null;
  macdSignal: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  adx: number | null;
  atr: number | null;
  recommendAll: number | null;
  recommendMa: number | null;
  recommendOsc: number | null;
  rating: TradingViewRating;
  maRating: TradingViewRating;
  oscRating: TradingViewRating;
  fetchedAt: string;
}

export interface JournalOverviewView {
  metrics: {
    totalTrades: number;
    closedTrades: number;
    openTrades: number;
    wins: number;
    losses: number;
    breakevens: number;
    netPnl: number;
    grossPnl: number;
    fees: number;
    winRate: number | null;
    profitFactor: number | null;
    profitFactorIsInfinite: boolean;
    avgWin: number | null;
    avgLoss: number | null;
    avgWinLossRatio: number | null;
    expectancy: number | null;
    largestWin: number;
    largestLoss: number;
    maxDrawdown: number;
    maxDrawdownPct: number | null;
    recoveryFactor: number | null;
  };
  edgeScore: {
    version: number;
    score: number | null;
    closedTrades: number;
    components: {
      winRate: number;
      profitFactor: number;
      avgWinLoss: number;
      drawdown: number;
      recovery: number;
      consistency: number;
    };
  };
  equityCurve: Array<{ t: string; cumNetPnl: number }>;
  bySymbol: Array<{
    key: string;
    trades: number;
    netPnl: number;
    winRate: number | null;
    profitFactor: number | null;
    volume: number;
  }>;
  dailyStats: Array<{ date: string; trades: number; netPnl: number; wins: number; losses: number }>;
  trades: Array<{
    key: string;
    symbol: string;
    direction: "long" | "short";
    status: "open" | "win" | "loss" | "breakeven";
    openedAt: string;
    closedAt?: string;
    quantity: number;
    openQuantity: number;
    avgEntry: number;
    avgExit?: number;
    netPnl: number;
    executionCount: number;
    note?: string;
    annotations?: { tags?: string[]; mistakes?: string[]; rating?: number };
  }>;
  executionCount: number;
  supportedImportFormats: Array<{ id: string; name: string }>;
}

export interface RiskConfigView {
  ruleName: string;
  accountSize: number;
  dailyLossPct: number;
  maxLossPct: number;
  profitTargetPct: number;
  maxLossMode: "static-initial" | "trailing-realized-eod" | "trailing-intraday-unrealized" | "trailing-locks-at-initial";
  maxRiskPerTradePct: number;
}

export interface GlobalAppState {
  app: {
    name: string;
    version: string;
    milestone: number;
    autonomyMode: AutonomyMode;
  };
  market: {
    feedMode: FeedMode;
    activeSymbol: string;
    activeTimeframe: Timeframe;
    source: string;
    symbols: SymbolSpec[];
    ticks: PriceTick[];
    bars: MarketBar[];
  };
  pine: {
    liveScannerEnabled: boolean;
    strategies: PineStrategyFile[];
    lastResult: PineRunResult | null;
  };
  execution: {
    activeVenueId?: ExecutionVenueId;
    activeEnvironment?: string;
    brokerError?: string | null;
    liveAcknowledgementSentence?: string;
    status: {
      killSwitch: { on: boolean; reason?: string };
      pausedEndpoints: string[];
      accounts: Array<{ id: string; broker: string; environment: string }>;
    };
    equity: { equity: number; cash: number; currency: string };
    startingEquity: number;
    unrealizedPnl: number;
    positions: PositionView[];
    openOrders: OrderView[];
    recentOrders: OrderView[];
    guardrails: GuardrailsView;
    signals: SignalView[];
    brokers: BrokerView[];
    venues?: ExecutionVenueView[];
    watchAccounts?: WatchAccountView[];
  };
  risk: {
    hud: RiskHudState;
    config: RiskConfigView;
  };
  journal: JournalOverviewView;
  intel?: {
    edgeStats: { ready: boolean; presetCount: number; symbols: string[] };
    whale: { underlyings: string[] };
  };
  agents?: {
    toolCount: number;
    runs: unknown[];
    memory: unknown[];
    liveStatus?: LiveSessionStatusView;
    liveInsights?: LiveInsightView[];
  };
  decisionMarks: AgentDecisionMark[];
  alerts?: PriceAlert[];
}

export interface TpmGovernorStatusView {
  limitTpm: number;
  usedTpm: number;
  remainingTpm: number;
  utilizationPct: number;
  softLimitTpm: number;
  hardLimitTpm: number;
  compactMode: boolean;
  throttled: boolean;
  nextAvailableMs: number;
  requestsLastMin: number;
  totalTokensLifetime: number;
  totalTurnsLifetime: number;
  recommendedPulseIntervalSec: number;
}

export interface LiveSessionStatusView {
  connected: boolean;
  connecting: boolean;
  provider: "gemini-live" | "gemini" | "openai-compatible" | "local-quant";
  model: string;
  requestedModelNotice?: string | null;
  transport: "live-interactions" | "bidi-ws";
  interactionId: string | null;
  voice: string;
  thinkingLevel: "minimal" | "low" | "medium" | "high";
  outputMode: "text+audio" | "text";
  lastActivityAt: string | null;
  lastError: string | null;
  reconnections: number;
  tpm: TpmGovernorStatusView;
  realtimePulse: {
    enabled: boolean;
    intervalSec: number;
    effectiveIntervalSec: number;
    running: boolean;
    pulseCount: number;
    lastPulseAt: string | null;
    lastSymbol: string | null;
  };
}

export interface LiveInsightView {
  id: string;
  at: string;
  symbol: string;
  price: number;
  bias: "long" | "short" | "neutral";
  confidence: number;
  summary: string;
  providerUsed: string;
  modelUsed: string;
  toolCalls: Array<{ id: string; name: string; durationMs: number; ok: boolean; resultPreview: string }>;
  tokensUsed: number;
  tpmUtilizationPct: number;
  audioWavBase64?: string;
  triggeredAgentAction?: string;
}

export interface SystemDiagnosticsView {
  ok: boolean;
  timestamp: string;
  uptimeSec: number;
  mcpToolsCount: number;
  engines: {
    velaMarket: { ok: boolean; activeSymbol: string; timeframe: string; source: string };
    pineTs: { ok: boolean; strategiesCount: number; liveScannerEnabled: boolean };
    edgeStats: { ready: boolean; error: string | null; presetCount: number; symbols: string[] };
    whaleOptions: { ok: boolean; eventsCount: number };
    marketTrackers: { ok: boolean };
    propRiskGate: { ok: boolean; dailyHeadroom: number; maxHeadroom: number };
    executionRelay: { ok: boolean; venue: string; killSwitchOn: boolean; equity: number };
    tradeJournal: { ok: boolean; totalTrades: number; edgeScore: number | null };
    geminiLive: {
      ok: boolean;
      connected: boolean;
      model: string;
      transport: string;
      tpmUsed: number;
      tpmLimit: number;
      tpmUtilizationPct: number;
    };
  };
}
