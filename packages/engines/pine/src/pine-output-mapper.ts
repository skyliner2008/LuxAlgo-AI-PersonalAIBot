import type {
  MarketBar,
  PineAlertOutput,
  PineDrawingBox,
  PineDrawingLabel,
  PineDrawingLine,
  PineDrawingTable,
  PineDrawingTableCell,
  PinePlotSeries,
  PineRunResult,
  PineStrategyMetrics,
  PineStrategyTrade,
  Timeframe,
} from "@luxalgo-ai/shared";

export interface RawPlotEntry {
  title?: string;
  options?: { color?: string; overlay?: boolean };
  data?: Array<{ time?: number; value?: number | null; options?: { color?: string } }>;
}

export interface RawAlertEvent {
  type?: "alert" | "alertcondition" | "order_fill";
  id?: string;
  message?: string;
  bar_index?: number;
  time?: number;
  order?: {
    id: string;
    action: "buy" | "sell";
    contracts: number;
    price: number;
    comment: string;
  };
}

export interface RawTrade {
  id: string | number;
  entry_id?: string;
  entry_price?: number;
  entry_time?: number;
  exit_id?: string;
  exit_price?: number;
  exit_time?: number;
  size?: number;
  profit?: number;
  status?: "open" | "closed";
}

export interface RawStrategyState {
  initial_capital?: number;
  equity?: number;
  netprofit?: number;
  grossprofit?: number;
  grossloss?: number;
  openprofit?: number;
  max_drawdown?: number;
  max_drawdown_percent_value?: number;
  wintrades?: number;
  losstrades?: number;
  eventrades?: number;
  sharpe_ratio?: number | null;
  position_size?: number;
  position_avg_price?: number;
  closedtrades?: RawTrade[];
  opentrades?: RawTrade[];
}

export interface RawPineContext {
  plots?: Record<string, RawPlotEntry>;
  alerts?: RawAlertEvent[];
  strategy?: RawStrategyState;
  warnings?: Array<{ message: string; bar?: number }>;
}

function safeFinite(raw: unknown, fallback: number): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

function mapXLoc(raw: unknown): "bar_index" | "bar_time" {
  return raw === "bt" || raw === "bar_time" ? "bar_time" : "bar_index";
}

function mapExtend(raw: unknown): "none" | "left" | "right" | "both" {
  if (raw === "left" || raw === "right" || raw === "both") return raw;
  if (raw === "l") return "left";
  if (raw === "r") return "right";
  if (raw === "b") return "both";
  return "none";
}

function mapLineStyle(raw: unknown): "solid" | "dashed" | "dotted" {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("dash")) return "dashed";
  if (s.includes("dot")) return "dotted";
  return "solid";
}

function mapTextSize(raw: unknown): "auto" | "tiny" | "small" | "normal" | "large" | "huge" {
  const s = String(raw ?? "small").toLowerCase();
  if (s === "auto" || s === "tiny" || s === "small" || s === "normal" || s === "large" || s === "huge") {
    return s;
  }
  return "small";
}

function mapHAlign(raw: unknown): "left" | "center" | "right" {
  const s = String(raw ?? "center").toLowerCase();
  if (s === "left" || s === "right") return s;
  return "center";
}

function mapVAlign(raw: unknown): "top" | "center" | "bottom" {
  const s = String(raw ?? "center").toLowerCase();
  if (s === "top" || s === "bottom") return s;
  return "center";
}

function mapYLoc(raw: unknown): "price" | "abovebar" | "belowbar" | "top" | "bottom" {
  const s = String(raw ?? "pr").toLowerCase();
  if (s === "ab" || s === "abovebar") return "abovebar";
  if (s === "bl" || s === "belowbar") return "belowbar";
  if (s === "top") return "top";
  if (s === "bottom") return "bottom";
  return "price";
}

function mapLabelStyle(raw: unknown): string {
  const s = String(raw ?? "label_up").replace(/^style_/, "");
  return s || "label_up";
}

function mapTablePos(raw: unknown): PineDrawingTable["position"] {
  const valid = new Set([
    "top_left",
    "top_center",
    "top_right",
    "middle_left",
    "middle_center",
    "middle_right",
    "bottom_left",
    "bottom_center",
    "bottom_right",
  ]);
  const s = String(raw ?? "bottom_right").toLowerCase();
  return (valid.has(s) ? s : "bottom_right") as PineDrawingTable["position"];
}

function extractDrawingList(plots: Record<string, RawPlotEntry> | undefined, key: string): Array<Record<string, unknown>> {
  const raw = plots?.[key]?.data;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const lastEntry = raw[raw.length - 1] as unknown as { value?: unknown };
  if (Array.isArray(lastEntry?.value)) {
    return lastEntry.value as Array<Record<string, unknown>>;
  }
  return [];
}

export function extractLatestPineSignal(
  alerts: PineAlertOutput[],
  trades: PineStrategyTrade[],
  bars: MarketBar[],
): PineRunResult["latestSignal"] {
  const lastPrice = bars[bars.length - 1]?.close ?? 0;
  const lastTime = bars[bars.length - 1]?.time ?? Date.now();

  for (let i = alerts.length - 1; i >= 0; i--) {
    const a = alerts[i]!;
    if (a.order) {
      return {
        action: a.order.action,
        price: a.order.price || lastPrice,
        time: a.time || lastTime,
        message: a.message || `${a.order.action.toUpperCase()} ${a.order.id}`,
      };
    }
    const upper = a.message.toUpperCase();
    if (upper.startsWith("BUY") || upper.includes("LONG")) {
      return { action: "buy", price: lastPrice, time: a.time || lastTime, message: a.message };
    }
    if (upper.startsWith("SELL") || upper.includes("SHORT")) {
      return { action: "sell", price: lastPrice, time: a.time || lastTime, message: a.message };
    }
  }

  const lastTrade = trades[trades.length - 1];
  if (lastTrade) {
    return {
      action: lastTrade.size >= 0 ? "buy" : "sell",
      price: lastTrade.entryPrice || lastPrice,
      time: lastTrade.entryTime || lastTime,
      message: `${lastTrade.entryId} @ ${lastTrade.entryPrice}`,
    };
  }
  return null;
}

export function mapPineRunOutput(
  strategyId: string,
  params: {
    symbol: string;
    timeframe: Timeframe;
    bars: MarketBar[];
  },
  ctx: RawPineContext,
  started: number,
): PineRunResult {
  const plots: PinePlotSeries[] = [];
  if (ctx.plots) {
    for (const [key, entry] of Object.entries(ctx.plots)) {
      if (key.startsWith("__") || key.startsWith("plotcandle")) continue;
      const rawData = Array.isArray(entry?.data) ? entry.data : [];
      const points = rawData
        .map((pt, idx) => {
          const t = typeof pt?.time === "number" && Number.isFinite(pt.time) ? pt.time : params.bars[idx]?.time;
          const v = typeof pt?.value === "number" && Number.isFinite(pt.value) ? pt.value : null;
          return typeof t === "number" && Number.isFinite(t) ? { time: t, value: v } : null;
        })
        .filter((p): p is { time: number; value: number | null } => p !== null);

      if (points.some((p) => p.value !== null)) {
        const firstColor = entry?.options?.color ?? rawData.find((d) => d?.options?.color)?.options?.color;
        plots.push({
          key,
          title: entry?.title ?? key,
          ...(typeof firstColor === "string" ? { color: firstColor } : {}),
          overlay: entry?.options?.overlay ?? true,
          data: points,
        });
      }
    }
  }

  const boxes: PineDrawingBox[] = extractDrawingList(ctx.plots, "__boxes__")
    .filter((b) => !b._deleted && typeof b.top === "number" && typeof b.bottom === "number" && Number.isFinite(b.top) && Number.isFinite(b.bottom))
    .slice(-220)
    .map((b, idx) => ({
      id: `box-${b.id ?? idx}`,
      xloc: mapXLoc(b.xloc),
      left: safeFinite(b.left, 0),
      top: Number(b.top),
      right: safeFinite(b.right, 0),
      bottom: Number(b.bottom),
      extend: mapExtend(b.extend),
      ...(typeof b.bgcolor === "string" && b.bgcolor ? { bgColor: b.bgcolor } : {}),
      ...(typeof b.border_color === "string" && b.border_color ? { borderColor: b.border_color } : {}),
      borderWidth: safeFinite(b.border_width, 1),
      borderStyle: mapLineStyle(b.border_style),
      ...(typeof b.text === "string" && b.text ? { text: b.text } : {}),
      ...(typeof b.text_color === "string" && b.text_color ? { textColor: b.text_color } : {}),
      textSize: mapTextSize(b.text_size),
      hAlign: mapHAlign(b.text_halign),
      vAlign: mapVAlign(b.text_valign),
    }));

  const lines: PineDrawingLine[] = extractDrawingList(ctx.plots, "__lines__")
    .filter((l) => !l._deleted && typeof l.y1 === "number" && typeof l.y2 === "number" && Number.isFinite(l.y1) && Number.isFinite(l.y2))
    .slice(-260)
    .map((l, idx) => ({
      id: `line-${l.id ?? idx}`,
      xloc: mapXLoc(l.xloc),
      x1: safeFinite(l.x1, 0),
      y1: Number(l.y1),
      x2: safeFinite(l.x2, 0),
      y2: Number(l.y2),
      extend: mapExtend(l.extend),
      ...(typeof l.color === "string" && l.color ? { color: l.color } : {}),
      width: safeFinite(l.width, 1),
      style: mapLineStyle(l.style),
    }));

  const labels: PineDrawingLabel[] = extractDrawingList(ctx.plots, "__labels__")
    .filter((lb) => !lb._deleted && typeof lb.y === "number" && Number.isFinite(lb.y))
    .slice(-220)
    .map((lb, idx) => ({
      id: `label-${lb.id ?? idx}`,
      xloc: mapXLoc(lb.xloc),
      x: safeFinite(lb.x, 0),
      y: Number(lb.y),
      yloc: mapYLoc(lb.yloc),
      ...(typeof lb.text === "string" ? { text: lb.text } : {}),
      style: mapLabelStyle(lb.style),
      ...(typeof lb.color === "string" && lb.color ? { color: lb.color } : {}),
      ...(typeof lb.textcolor === "string" && lb.textcolor ? { textColor: lb.textcolor } : {}),
      size: mapTextSize(lb.size),
      noFill: lb.color === null || lb.color === undefined || lb.color === "",
    }));

  const tables: PineDrawingTable[] = extractDrawingList(ctx.plots, "__tables__")
    .filter((tb) => !tb._deleted && Array.isArray(tb.cells))
    .map((tb, idx) => {
      const rawRows = tb.cells as Array<Array<Record<string, unknown> | null>>;
      const cells: Array<Array<PineDrawingTableCell | null>> = rawRows.map((row) =>
        Array.isArray(row)
          ? row.map((cell) =>
              cell && typeof cell === "object" && (cell.text || cell.bgcolor)
                ? {
                    ...(typeof cell.text === "string" ? { text: cell.text } : {}),
                    ...(typeof cell.text_color === "string" && cell.text_color ? { textColor: cell.text_color } : {}),
                    ...(typeof cell.bgcolor === "string" && cell.bgcolor ? { bgColor: cell.bgcolor } : {}),
                    hAlign: mapHAlign(cell.text_halign),
                    vAlign: mapVAlign(cell.text_valign),
                    textSize: mapTextSize(cell.text_size),
                  }
                : null,
            )
          : [],
      );
      const hasAnyContent = cells.some((r) => r.some((c) => c !== null && (c.text?.trim() || c.bgColor)));
      return hasAnyContent
        ? {
            id: `table-${tb.id ?? idx}`,
            position: mapTablePos(tb.position),
            columns: safeFinite(tb.columns, cells[0]?.length ?? 0),
            rows: safeFinite(tb.rows, cells.length),
            ...(typeof tb.bgcolor === "string" && tb.bgcolor ? { bgColor: tb.bgcolor } : {}),
            ...(typeof tb.frame_color === "string" && tb.frame_color ? { frameColor: tb.frame_color } : {}),
            frameWidth: safeFinite(tb.frame_width, 0),
            ...(typeof tb.border_color === "string" && tb.border_color ? { borderColor: tb.border_color } : {}),
            borderWidth: safeFinite(tb.border_width, 1),
            cells,
          }
        : null;
    })
    .filter((t): t is PineDrawingTable => t !== null);

  const alerts: PineAlertOutput[] = (Array.isArray(ctx.alerts) ? ctx.alerts : []).map((a, idx) => ({
    type: a.type ?? "alert",
    id: a.id ?? `alert-${idx}`,
    message: typeof a.message === "string" ? a.message : "",
    barIndex: safeFinite(a.bar_index, 0),
    time: safeFinite(a.time, params.bars[a.bar_index ?? params.bars.length - 1]?.time ?? Date.now()),
    ...(a.order ? { order: { ...a.order } } : {}),
  }));

  const rawStrat = ctx.strategy;
  let strategy: PineStrategyMetrics | null = null;
  const trades: PineStrategyTrade[] = [];

  if (rawStrat && typeof rawStrat.initial_capital === "number" && Number.isFinite(rawStrat.initial_capital)) {
    const wins = safeFinite(rawStrat.wintrades, 0);
    const losses = safeFinite(rawStrat.losstrades, 0);
    const evens = safeFinite(rawStrat.eventrades, 0);
    const totalClosed = wins + losses + evens;
    const grossProfit = Number(safeFinite(rawStrat.grossprofit, 0).toFixed(2));
    const grossLoss = Number(Math.abs(safeFinite(rawStrat.grossloss, 0)).toFixed(2));
    const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : null;
    const initCap = safeFinite(rawStrat.initial_capital, 100000);

    strategy = {
      initialCapital: Number(initCap.toFixed(2)),
      equity: Number(safeFinite(rawStrat.equity, initCap).toFixed(2)),
      netProfit: Number(safeFinite(rawStrat.netprofit, 0).toFixed(2)),
      grossProfit,
      grossLoss,
      openProfit: Number(safeFinite(rawStrat.openprofit, 0).toFixed(2)),
      maxDrawdown: Number(safeFinite(rawStrat.max_drawdown, 0).toFixed(2)),
      maxDrawdownPct: Number(safeFinite(rawStrat.max_drawdown_percent_value, 0).toFixed(2)),
      winTrades: wins,
      lossTrades: losses,
      evenTrades: evens,
      totalClosedTrades: totalClosed,
      winRatePct: totalClosed > 0 ? Number(((wins / totalClosed) * 100).toFixed(1)) : 0,
      profitFactor,
      sharpeRatio: typeof rawStrat.sharpe_ratio === "number" && Number.isFinite(rawStrat.sharpe_ratio)
        ? Number(rawStrat.sharpe_ratio.toFixed(2))
        : null,
      positionSize: Number(safeFinite(rawStrat.position_size, 0).toFixed(6)),
      positionAvgPrice: Number(safeFinite(rawStrat.position_avg_price, 0).toFixed(4)),
    };

    const rawClosed = Array.isArray(rawStrat.closedtrades) ? rawStrat.closedtrades : [];
    const rawOpen = Array.isArray(rawStrat.opentrades) ? rawStrat.opentrades : [];
    for (const t of [...rawClosed, ...rawOpen]) {
      trades.push({
        id: t.id,
        entryId: t.entry_id ?? "Entry",
        entryPrice: Number(safeFinite(t.entry_price, 0).toFixed(4)),
        entryTime: safeFinite(t.entry_time, 0),
        ...(t.exit_id ? { exitId: t.exit_id } : {}),
        ...(typeof t.exit_price === "number" && Number.isFinite(t.exit_price) ? { exitPrice: Number(t.exit_price.toFixed(4)) } : {}),
        ...(typeof t.exit_time === "number" && Number.isFinite(t.exit_time) ? { exitTime: t.exit_time } : {}),
        size: Number(safeFinite(t.size, 0).toFixed(6)),
        ...(typeof t.profit === "number" && Number.isFinite(t.profit) ? { profit: Number(t.profit.toFixed(2)) } : {}),
        status: t.status ?? (t.exit_time ? "closed" : "open"),
      });
    }
  }

  const latestSignal = extractLatestPineSignal(alerts, trades, params.bars);

  return {
    strategyId,
    symbol: params.symbol,
    timeframe: params.timeframe,
    barsEvaluated: params.bars.length,
    durationMs: Number((performance.now() - started).toFixed(1)),
    plots,
    ...(boxes.length > 0 ? { boxes } : {}),
    ...(lines.length > 0 ? { lines } : {}),
    ...(labels.length > 0 ? { labels } : {}),
    ...(tables.length > 0 ? { tables } : {}),
    alerts: alerts.slice(-60),
    strategy,
    trades: trades.slice(-80),
    warnings: (Array.isArray(ctx.warnings) ? ctx.warnings : []).slice(-20).map((w) => ({
      message: String(w?.message ?? ""),
      ...(typeof w?.bar === "number" && Number.isFinite(w.bar) ? { bar: w.bar } : {}),
    })),
    latestSignal,
  };
}
