export type FeedMode = "crypto-live" | "tradingview" | "synthetic-us";

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export type AutonomyMode = "full-auto" | "co-pilot" | "paused";

export interface MarketBar {
  /** Canonical UTC epoch milliseconds (open time of bar). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SymbolSpec {
  symbol: string;
  name: string;
  assetClass: "crypto" | "equity" | "etf" | "forex" | "commodity" | "index";
  feedMode: FeedMode;
  basePrice: number;
  tickSize: number;
  exchange: string;
}

export interface PriceTick {
  symbol: string;
  timeframe: Timeframe;
  price: number;
  time: number;
  change24hPct: number;
  bar: MarketBar;
  source: string;
}

export interface PinePlotPoint {
  time: number;
  value: number | null;
}

export interface PinePlotSeries {
  key: string;
  title: string;
  color?: string;
  overlay: boolean;
  data: PinePlotPoint[];
}

export interface PineAlertOutput {
  type: "alert" | "alertcondition" | "order_fill";
  id: string;
  message: string;
  barIndex: number;
  time: number;
  order?: {
    id: string;
    action: "buy" | "sell";
    contracts: number;
    price: number;
    comment: string;
  };
}

export interface PineStrategyMetrics {
  initialCapital: number;
  equity: number;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  openProfit: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  winTrades: number;
  lossTrades: number;
  evenTrades: number;
  totalClosedTrades: number;
  winRatePct: number;
  profitFactor: number | null;
  sharpeRatio: number | null;
  positionSize: number;
  positionAvgPrice: number;
}

export interface PineStrategyTrade {
  id: string | number;
  entryId: string;
  entryPrice: number;
  entryTime: number;
  exitId?: string;
  exitPrice?: number;
  exitTime?: number;
  size: number;
  profit?: number;
  status: "open" | "closed";
}

export interface PineDrawingBox {
  id: string;
  xloc: "bar_index" | "bar_time";
  left: number;
  top: number;
  right: number;
  bottom: number;
  extend: "none" | "left" | "right" | "both";
  bgColor?: string;
  borderColor?: string;
  borderWidth: number;
  borderStyle: "solid" | "dashed" | "dotted";
  text?: string;
  textColor?: string;
  textSize: "auto" | "tiny" | "small" | "normal" | "large" | "huge";
  hAlign: "left" | "center" | "right";
  vAlign: "top" | "center" | "bottom";
}

export interface PineDrawingLine {
  id: string;
  xloc: "bar_index" | "bar_time";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extend: "none" | "left" | "right" | "both";
  color?: string;
  width: number;
  style: "solid" | "dashed" | "dotted";
}

export interface PineDrawingLabel {
  id: string;
  xloc: "bar_index" | "bar_time";
  x: number;
  y: number;
  yloc: "price" | "abovebar" | "belowbar" | "top" | "bottom";
  text?: string;
  style: string;
  color?: string;
  textColor?: string;
  size: "auto" | "tiny" | "small" | "normal" | "large" | "huge";
  noFill?: boolean;
}

export interface PineDrawingTableCell {
  text?: string;
  textColor?: string;
  bgColor?: string;
  hAlign: "left" | "center" | "right";
  vAlign: "top" | "center" | "bottom";
  textSize: "auto" | "tiny" | "small" | "normal" | "large" | "huge";
}

export interface PineDrawingTable {
  id: string;
  position:
    | "top_left"
    | "top_center"
    | "top_right"
    | "middle_left"
    | "middle_center"
    | "middle_right"
    | "bottom_left"
    | "bottom_center"
    | "bottom_right";
  columns: number;
  rows: number;
  bgColor?: string;
  frameColor?: string;
  frameWidth: number;
  borderColor?: string;
  borderWidth: number;
  cells: Array<Array<PineDrawingTableCell | null>>;
}

export interface PineRunResult {
  strategyId: string;
  symbol: string;
  timeframe: Timeframe;
  barsEvaluated: number;
  durationMs: number;
  plots: PinePlotSeries[];
  boxes?: PineDrawingBox[];
  lines?: PineDrawingLine[];
  labels?: PineDrawingLabel[];
  tables?: PineDrawingTable[];
  alerts: PineAlertOutput[];
  strategy: PineStrategyMetrics | null;
  trades: PineStrategyTrade[];
  warnings: Array<{ message: string; bar?: number }>;
  latestSignal: {
    action: "buy" | "sell";
    price: number;
    time: number;
    message: string;
  } | null;
}

export interface PineStrategyFile {
  id: string;
  name: string;
  filename: string;
  source: string;
  enabledForLiveScan: boolean;
}

export interface ExecutionFillEvent {
  id: string;
  accountId: string;
  orderId: string;
  signalId?: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fee: number;
  executedAt: string;
  source: "simulator" | "broker";
  assetClass: "crypto" | "equity";
}

export interface RiskHudState {
  ruleName: string;
  accountSize: number;
  currentEquity: number;
  dailyStartEquity: number;
  dailyPnl: number;
  dailyLossLimit: number;
  dailyFloor: number;
  dailyHeadroom: number;
  dailyLossPctUsed: number;
  maxLossLimit: number;
  maxFloor: number;
  maxHeadroom: number;
  maxLossPctUsed: number;
  highWaterMark: number;
  breached: string | null;
}

export interface AgentDecisionMark {
  id: string;
  time: number;
  symbol: string;
  price: number;
  action: "buy" | "sell" | "close" | "skip" | "blocked";
  title: string;
  summary: string;
  source: "pine" | "manual" | "agent" | "relay";
  signalId?: string;
}

export type PriceAlertCondition = "above" | "below";

export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: PriceAlertCondition;
  note: string;
  active: boolean;
  triggered: boolean;
  triggeredAt: string | null;
  triggeredPrice: number | null;
  createdAt: string;
}

export interface TerminalWsEvent {
  type:
    | "tick"
    | "bar_closed"
    | "execution_update"
    | "fill"
    | "pine_signal"
    | "journal_update"
    | "risk_update"
    | "kill_switch"
    | "decision_mark"
    | "mode_changed"
    | "live_insight"
    | "live_status"
    | "alert_triggered"
    | "alerts_update";
  payload: unknown;
  at: string;
}

export function timeframeToMs(tf: Timeframe): number {
  switch (String(tf ?? "").trim().toLowerCase()) {
    case "1m":
      return 60_000;
    case "3m":
      return 3 * 60_000;
    case "5m":
      return 5 * 60_000;
    case "15m":
      return 15 * 60_000;
    case "30m":
      return 30 * 60_000;
    case "1h":
      return 60 * 60_000;
    case "2h":
      return 2 * 60 * 60_000;
    case "4h":
      return 4 * 60 * 60_000;
    case "1d":
      return 24 * 60 * 60_000;
    case "1w":
      return 7 * 24 * 60 * 60_000;
    default:
      return 15 * 60_000;
  }
}

export function timeframeToPine(tf: Timeframe): string {
  switch (tf) {
    case "1m":
      return "1";
    case "5m":
      return "5";
    case "15m":
      return "15";
    case "1h":
      return "60";
    case "4h":
      return "240";
    case "1d":
      return "D";
  }
}
