import type {
  DrawingBox,
  DrawingLabel,
  DrawingLine,
  DrawingTable,
  IndicatorModel,
  LabelStyle,
  PriceLine,
  SeriesSpec,
  TradeExecution,
} from "@luxalgo/vela/plugin";
import type { AgentDecisionMark, PineRunResult, PriceAlert, Timeframe } from "@luxalgo-ai/shared";
import { declutterPineLabels, declutterPineTrades } from "./pineMarkers.js";
import { buildChartPositionLines, formatLevelPrice, symbolsMatchChart } from "./positionLines.js";
import type { OrderView, PositionView } from "./types.js";

export interface OverlayStateInput {
  symbol: string;
  timeframe: Timeframe;
  pineResult: PineRunResult | null;
  positions: PositionView[];
  openOrders: OrderView[];
  alerts: PriceAlert[];
}

export interface StaticPineOverlayLayer {
  key: string;
  title: string;
  series: SeriesSpec[];
  boxes: DrawingBox[];
  lines: DrawingLine[];
  labels: DrawingLabel[];
  tables: DrawingTable[];
  trades: TradeExecution[];
}

export interface OverlayCacheStats {
  pineRebuilds: number;
  modelPushes: number;
  skippedRedraws: number;
}

const DEFAULT_PLOT_COLORS = ["#22c55e", "#f59e0b", "#38bdf8", "#a855f7", "#f43f5e"];

export function computePineOverlayKey(
  pineResult: PineRunResult | null,
  symbol: string,
  timeframe: Timeframe,
): string {
  if (
    !pineResult ||
    pineResult.symbol.toUpperCase() !== symbol.toUpperCase() ||
    pineResult.timeframe !== timeframe
  ) {
    return "none";
  }
  const plots = pineResult.plots;
  const boxes = pineResult.boxes ?? [];
  const lines = pineResult.lines ?? [];
  const labels = pineResult.labels ?? [];
  const tables = pineResult.tables ?? [];
  const trades = pineResult.trades;
  const lastPlot = plots[plots.length - 1];
  const lastPlotPt = lastPlot?.data?.[lastPlot.data.length - 1];
  const lastTrade = trades[trades.length - 1];
  return [
    pineResult.strategyId,
    pineResult.symbol.toUpperCase(),
    pineResult.timeframe,
    plots.length,
    boxes.length,
    lines.length,
    labels.length,
    tables.length,
    trades.length,
    lastPlotPt ? `${lastPlotPt.time}:${lastPlotPt.value}` : "no-pt",
    lastTrade ? `${lastTrade.id}:${lastTrade.entryTime}:${lastTrade.exitTime ?? ""}` : "no-tr",
  ].join("|");
}

export function buildStaticPineLayer(
  pineResult: PineRunResult | null,
  symbol: string,
  timeframe: Timeframe,
): StaticPineOverlayLayer {
  const key = computePineOverlayKey(pineResult, symbol, timeframe);
  if (key === "none" || !pineResult) {
    return {
      key: "none",
      title: pineResult ? `PineTS: ${pineResult.strategyId}` : "LuxAlgo-AI Overlay",
      series: [],
      boxes: [],
      lines: [],
      labels: [],
      tables: [],
      trades: [],
    };
  }

  const series: SeriesSpec[] = [];
  const boxes: DrawingBox[] = [];
  const lines: DrawingLine[] = [];
  const labels: DrawingLabel[] = [];
  const tables: DrawingTable[] = [];

  pineResult.plots.forEach((plot, idx) => {
    if (!plot.overlay) return;
    const color = plot.color || DEFAULT_PLOT_COLORS[idx % DEFAULT_PLOT_COLORS.length]!;
    series.push({
      id: `pine-plot-${idx}-${plot.key}`,
      title: plot.title,
      paneId: "price",
      kind: "line",
      style: {
        color,
        width: 2,
        lineStyle: "solid",
      },
      points: plot.data.map((pt) => ({ time: pt.time, value: pt.value })),
    });
  });

  for (const b of pineResult.boxes ?? []) {
    boxes.push({
      id: b.id,
      paneId: "price",
      xloc: b.xloc,
      left: b.left,
      top: b.top,
      right: b.right,
      bottom: b.bottom,
      extend: b.extend,
      ...(b.bgColor ? { bgColor: b.bgColor } : {}),
      ...(b.borderColor ? { borderColor: b.borderColor } : {}),
      borderWidth: b.borderWidth,
      borderStyle: b.borderStyle,
      ...(b.text ? { text: b.text } : {}),
      ...(b.textColor ? { textColor: b.textColor } : {}),
      textSize: b.textSize,
      hAlign: b.hAlign,
      vAlign: b.vAlign,
      wrap: false,
      fontFamily: "default",
      bold: false,
      italic: false,
      overlay: true,
    });
  }

  for (const l of pineResult.lines ?? []) {
    lines.push({
      id: l.id,
      paneId: "price",
      xloc: l.xloc,
      x1: l.x1,
      y1: l.y1,
      x2: l.x2,
      y2: l.y2,
      extend: l.extend,
      ...(l.color ? { color: l.color } : {}),
      invisible: false,
      width: l.width,
      style: l.style,
      arrowLeft: false,
      arrowRight: false,
      overlay: true,
    });
  }

  for (const lb of declutterPineLabels(pineResult.labels ?? [], timeframe)) {
    labels.push({
      id: lb.id,
      paneId: "price",
      xloc: lb.xloc,
      x: lb.x,
      y: lb.y,
      yloc: lb.yloc,
      ...(lb.text ? { text: lb.text } : {}),
      style: (lb.style || "label_up") as LabelStyle,
      ...(lb.color ? { color: lb.color } : {}),
      ...(lb.textColor ? { textColor: lb.textColor } : {}),
      size: lb.size,
      textAlign: "center",
      fontFamily: "default",
      noFill: Boolean(lb.noFill),
      overlay: true,
    });
  }

  for (const tb of pineResult.tables ?? []) {
    tables.push({
      id: tb.id,
      paneId: "price",
      position: tb.position,
      columns: tb.columns,
      rows: tb.rows,
      ...(tb.bgColor ? { bgColor: tb.bgColor } : {}),
      ...(tb.frameColor ? { frameColor: tb.frameColor } : {}),
      frameWidth: tb.frameWidth,
      ...(tb.borderColor ? { borderColor: tb.borderColor } : {}),
      borderWidth: tb.borderWidth,
      cells: tb.cells.map((row) =>
        row.map((cell) =>
          cell
            ? {
                ...(cell.text ? { text: cell.text } : {}),
                ...(cell.textColor ? { textColor: cell.textColor } : {}),
                ...(cell.bgColor ? { bgColor: cell.bgColor } : {}),
                hAlign: cell.hAlign,
                vAlign: cell.vAlign,
                textSize: cell.textSize,
                fontFamily: "default",
                bold: false,
                italic: false,
              }
            : null,
        ),
      ),
      merges: [],
      overlay: true,
    });
  }

  const trades = declutterPineTrades(pineResult.trades, timeframe);

  return {
    key,
    title: `PineTS: ${pineResult.strategyId}`,
    series,
    boxes,
    lines,
    labels,
    tables,
    trades,
  };
}

export function buildAlertPriceLines(alerts: readonly PriceAlert[], symbol: string): PriceLine[] {
  const out: PriceLine[] = [];
  for (const alert of alerts) {
    if (!alert.active || alert.triggered) continue;
    if (!symbolsMatchChart(alert.symbol, symbol)) continue;
    if (!Number.isFinite(alert.targetPrice) || alert.targetPrice <= 0) continue;
    const isAbove = alert.condition === "above";
    const noteSuffix = alert.note ? ` · ${alert.note.slice(0, 24)}` : "";
    out.push({
      id: `alert-${alert.id}`,
      paneId: "price",
      price: alert.targetPrice,
      color: isAbove ? "#f59e0b" : "#38bdf8",
      lineStyle: "dashed",
      width: 1.5,
      title: `ALERT ${isAbove ? ">=" : "<="} ${formatLevelPrice(alert.targetPrice)}${noteSuffix}`,
    });
  }
  return out;
}

export function serializePriceLinesSignature(priceLines: readonly PriceLine[]): string {
  if (priceLines.length === 0) return "";
  return priceLines
    .map((l) => `${l.id}|${l.price}|${l.color ?? ""}|${l.lineStyle ?? ""}|${l.width ?? ""}|${l.title ?? ""}`)
    .join(";;");
}

export function serializeDecisionMarksSignature(marks: readonly AgentDecisionMark[], symbol: string): string {
  const upper = symbol.toUpperCase();
  const matched = marks.filter((m) => m.symbol.toUpperCase() === upper).slice(-40);
  if (matched.length === 0) return "";
  return matched.map((m) => `${m.id}|${m.time}|${m.action}|${m.price}|${m.title}`).join(";;");
}

/**
 * Memoizes static Pine overlay arrays across 1s live ticks and skips pushing
 * identical `IndicatorModel` frames into the Vela WebGL2 canvas.
 */
export function createOverlayLayerCache() {
  let cachedPineRef: PineRunResult | null | undefined;
  let cachedPineKey = "";
  let cachedPineLayer: StaticPineOverlayLayer | null = null;
  let lastModelSignature = "";
  let lastInstanceId = "";
  let pineRebuilds = 0;
  let modelPushes = 0;
  let skippedRedraws = 0;

  return {
    reset(): void {
      cachedPineRef = undefined;
      cachedPineKey = "";
      cachedPineLayer = null;
      lastModelSignature = "";
      lastInstanceId = "";
    },
    getStats(): OverlayCacheStats {
      return { pineRebuilds, modelPushes, skippedRedraws };
    },
    buildIfChanged(
      instanceId: string,
      state: OverlayStateInput,
      force = false,
    ): { changed: boolean; model: IndicatorModel | null; stats: OverlayCacheStats } {
      const pineKey = computePineOverlayKey(state.pineResult, state.symbol, state.timeframe);
      if (!cachedPineLayer || cachedPineRef !== state.pineResult || cachedPineKey !== pineKey) {
        cachedPineLayer = buildStaticPineLayer(state.pineResult, state.symbol, state.timeframe);
        cachedPineRef = state.pineResult;
        cachedPineKey = pineKey;
        pineRebuilds += 1;
      }

      const positionLines: PriceLine[] = buildChartPositionLines(
        state.positions,
        state.openOrders,
        state.symbol,
      ).map((spec) => ({
        id: spec.id,
        paneId: "price",
        price: spec.price,
        color: spec.color,
        lineStyle: spec.lineStyle,
        width: spec.width,
        title: spec.title,
      }));
      const alertLines = buildAlertPriceLines(state.alerts, state.symbol);
      const priceLines = positionLines.length > 0 || alertLines.length > 0
        ? [...positionLines, ...alertLines]
        : [];
      const modelSignature = `${instanceId}##${cachedPineLayer.key}##${pineRebuilds}##${serializePriceLinesSignature(priceLines)}`;

      if (!force && lastInstanceId === instanceId && lastModelSignature === modelSignature) {
        skippedRedraws += 1;
        return { changed: false, model: null, stats: { pineRebuilds, modelPushes, skippedRedraws } };
      }

      lastInstanceId = instanceId;
      lastModelSignature = modelSignature;
      modelPushes += 1;

      const model: IndicatorModel = {
        id: instanceId,
        title: cachedPineLayer.title,
        shorttitle: "AI Overlay",
        overlay: true,
        paneHint: "price",
        priceAxisLabel: true,
        series: cachedPineLayer.series,
        fills: [],
        backgrounds: [],
        priceLines,
        ...(cachedPineLayer.boxes.length > 0 ? { boxes: cachedPineLayer.boxes } : {}),
        ...(cachedPineLayer.lines.length > 0 ? { lines: cachedPineLayer.lines } : {}),
        ...(cachedPineLayer.labels.length > 0 ? { labels: cachedPineLayer.labels } : {}),
        ...(cachedPineLayer.tables.length > 0 ? { tables: cachedPineLayer.tables } : {}),
        trades: cachedPineLayer.trades,
        inputs: [],
        inputValues: {},
      };
      return { changed: true, model, stats: { pineRebuilds, modelPushes, skippedRedraws } };
    },
  };
}
