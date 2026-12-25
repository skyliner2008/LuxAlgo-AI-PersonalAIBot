import { useEffect, useRef } from "react";
import { Vela, type IndicatorHandle, type TimelineMark } from "@luxalgo/vela";
import type {
  DrawingBox,
  DrawingLabel,
  DrawingLine,
  DrawingTable,
  ExecutionHandlers,
  ExecutionRequest,
  IndicatorModel,
  LabelStyle,
  MarketDataFeed,
  OHLCV,
  PriceLine,
  ScriptingEngine,
  SeriesSpec,
  TradeExecution,
} from "@luxalgo/vela/plugin";
import type { AgentDecisionMark, MarketBar, PineRunResult, PriceAlert, PriceTick, RiskHudState, Timeframe } from "@luxalgo-ai/shared";
import { declutterPineLabels, declutterPineTrades } from "../pineMarkers";
import type { OrderView, PositionView } from "../types";

interface OverlayState {
  symbol: string;
  timeframe: Timeframe;
  pineResult: PineRunResult | null;
  positions: PositionView[];
  openOrders: OrderView[];
  alerts: PriceAlert[];
  riskHud: RiskHudState;
}

interface VelaChartViewProps {
  symbol: string;
  timeframe: Timeframe;
  source: string;
  bars: MarketBar[];
  latestTick: PriceTick | null;
  pineResult: PineRunResult | null;
  activeNativeIndicators?: string[];
  positions: PositionView[];
  openOrders: OrderView[];
  alerts?: PriceAlert[];
  decisionMarks: AgentDecisionMark[];
  riskHud: RiskHudState;
}

const DEFAULT_PLOT_COLORS = ["#22c55e", "#f59e0b", "#38bdf8", "#a855f7", "#f43f5e"];

function timeframeToVela(tf: Timeframe): string {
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
      return "1D";
  }
}

function buildOverlayModel(instanceId: string, state: OverlayState): IndicatorModel {
  const series: SeriesSpec[] = [];
  const priceLines: PriceLine[] = [];
  const trades: TradeExecution[] = [];
  const boxes: DrawingBox[] = [];
  const lines: DrawingLine[] = [];
  const labels: DrawingLabel[] = [];
  const tables: DrawingTable[] = [];

  if (
    state.pineResult &&
    state.pineResult.symbol.toUpperCase() === state.symbol.toUpperCase() &&
    state.pineResult.timeframe === state.timeframe
  ) {
    state.pineResult.plots.forEach((plot, idx) => {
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

    for (const b of state.pineResult.boxes ?? []) {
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

    for (const l of state.pineResult.lines ?? []) {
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

    for (const lb of declutterPineLabels(state.pineResult.labels ?? [], state.timeframe)) {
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

    for (const tb of state.pineResult.tables ?? []) {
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

    trades.push(...declutterPineTrades(state.pineResult.trades, state.timeframe));
  }

  // Live position avgEntry line on Vela price pane
  for (const pos of state.positions) {
    if (pos.symbol.toUpperCase() !== state.symbol.toUpperCase()) continue;
    const isLong = pos.quantity > 0;
    priceLines.push({
      id: `pos-${pos.symbol}`,
      paneId: "price",
      price: pos.averageEntryPrice,
      color: isLong ? "#06b6d4" : "#f97316",
      lineStyle: "solid",
      width: 2,
      title: `${isLong ? "LONG" : "SHORT"} ${Math.abs(pos.quantity)} @ ${pos.averageEntryPrice.toFixed(2)} (${pos.unrealizedPnl >= 0 ? "+" : ""}$${pos.unrealizedPnl.toFixed(2)})`,
    });
  }

  // Working Limit / Stop / Bracket TP & SL price lines
  for (const ord of state.openOrders) {
    if (ord.symbol.toUpperCase() !== state.symbol.toUpperCase()) continue;
    const level = ord.limitPrice ?? ord.stopPrice;
    if (!level || level <= 0) continue;
    const isTp = ord.clientOrderId?.endsWith(":tp") || ord.type === "limit";
    priceLines.push({
      id: `ord-${ord.id}`,
      paneId: "price",
      price: level,
      color: isTp ? "#10b981" : "#f43f5e",
      lineStyle: "dashed",
      width: 1.5,
      title: `${ord.clientOrderId?.endsWith(":tp") ? "TP" : ord.clientOrderId?.endsWith(":sl") ? "SL" : ord.type.toUpperCase()} ${ord.side.toUpperCase()} @ ${level.toFixed(2)}`,
    });
  }

  // Persistent Price Alert horizontal dashed lines (active & untriggered)
  for (const alert of state.alerts) {
    if (!alert.active || alert.triggered) continue;
    if (alert.symbol.toUpperCase() !== state.symbol.toUpperCase()) continue;
    if (!Number.isFinite(alert.targetPrice) || alert.targetPrice <= 0) continue;
    const isAbove = alert.condition === "above";
    const dec = alert.targetPrice < 10 ? 5 : 2;
    const noteSuffix = alert.note ? ` · ${alert.note.slice(0, 24)}` : "";
    priceLines.push({
      id: `alert-${alert.id}`,
      paneId: "price",
      price: alert.targetPrice,
      color: isAbove ? "#f59e0b" : "#38bdf8",
      lineStyle: "dashed",
      width: 1.5,
      title: `ALERT ${isAbove ? ">=" : "<="} ${alert.targetPrice.toFixed(dec)}${noteSuffix}`,
    });
  }

  return {
    id: instanceId,
    title: state.pineResult ? `PineTS: ${state.pineResult.strategyId}` : "LuxAlgo-AI Overlay",
    shorttitle: "AI Overlay",
    overlay: true,
    paneHint: "price",
    priceAxisLabel: true,
    series,
    fills: [],
    backgrounds: [],
    priceLines,
    ...(boxes.length > 0 ? { boxes } : {}),
    ...(lines.length > 0 ? { lines } : {}),
    ...(labels.length > 0 ? { labels } : {}),
    ...(tables.length > 0 ? { tables } : {}),
    trades,
    inputs: [],
    inputValues: {},
  };
}

function toTimelineMarks(marks: AgentDecisionMark[], symbol: string): TimelineMark[] {
  return marks
    .filter((m) => m.symbol.toUpperCase() === symbol.toUpperCase())
    .slice(-40)
    .map((m) => {
      const color =
        m.action === "buy"
          ? "#10b981"
          : m.action === "sell"
            ? "#f43f5e"
            : m.action === "blocked"
              ? "#f59e0b"
              : "#64748b";
      const letter =
        m.action === "buy" ? "B" : m.action === "sell" ? "S" : m.action === "blocked" ? "!" : "A";
      return {
        id: m.id,
        time: m.time,
        title: m.title,
        tooltip: `${m.title} — ${m.summary}`,
        group: "ai-decisions",
        glyph: {
          shape: m.action === "blocked" ? "diamond" : "circle",
          color,
          letter,
        },
        content: {
          panel: {
            items: [
              { type: "field", label: "Source", value: m.source.toUpperCase() },
              { type: "field", label: "Action", value: m.action.toUpperCase() },
              { type: "field", label: "Price", value: `$${m.price.toFixed(2)}` },
              { type: "text", text: m.summary },
            ],
          },
        },
      };
    });
}

export function VelaChartView(props: VelaChartViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Vela | null>(null);
  const nativeHandlesRef = useRef<Map<string, IndicatorHandle>>(new Map());
  const onBarRef = useRef<((bar: OHLCV) => void) | null>(null);
  const pushOverlayRef = useRef<(() => void) | null>(null);
  const barsRef = useRef<MarketBar[]>(props.bars);
  const overlayStateRef = useRef<OverlayState>({
    symbol: props.symbol,
    timeframe: props.timeframe,
    pineResult: props.pineResult,
    positions: props.positions,
    openOrders: props.openOrders,
    alerts: props.alerts ?? [],
    riskHud: props.riskHud,
  });

  barsRef.current = props.bars;
  overlayStateRef.current = {
    symbol: props.symbol,
    timeframe: props.timeframe,
    pineResult: props.pineResult,
    positions: props.positions,
    openOrders: props.openOrders,
    alerts: props.alerts ?? [],
    riskHud: props.riskHud,
  };

  // Mount & re-mount Vela cleanly when symbol or timeframe changes
  useEffect(() => {
    const el = containerRef.current;
    if (!el || barsRef.current.length === 0) return;

    const feed: MarketDataFeed = {
      load: async () => barsRef.current.map((b) => ({ ...b })),
      subscribe: (_cfg, onBar) => {
        onBarRef.current = onBar;
        return () => {
          onBarRef.current = null;
        };
      },
    };

    const overlayEngine: ScriptingEngine = {
      language: "luxalgo-ai-overlay",
      capabilities: { streaming: true, visibleRange: false, inputs: false },
      prepare: async (_source, instanceId) => ({
        language: "luxalgo-ai-overlay",
        meta: { title: "LuxAlgo-AI Overlay", overlay: true },
        inputs: [],
        reactsToViewport: false,
        token: instanceId,
      }),
      execute: (req: ExecutionRequest, handlers: ExecutionHandlers) => {
        const instanceId = typeof req.prepared.token === "string" ? req.prepared.token : "luxalgo-ai-overlay";
        const emit = () => {
          handlers.onModel(buildOverlayModel(instanceId, overlayStateRef.current));
        };
        pushOverlayRef.current = emit;
        queueMicrotask(emit);
        return {
          stop: () => {
            if (pushOverlayRef.current === emit) pushOverlayRef.current = null;
          },
          update: () => emit(),
          setVisibleRange: () => {},
          notifyBars: () => {},
        };
      },
    };

    const chart = new Vela(
      el,
      {
        symbol: props.symbol,
        timeframe: timeframeToVela(props.timeframe),
        live: true,
        theme: "dark",
        currentPriceLine: true,
        upColor: "#10b981",
        downColor: "#f43f5e",
        glow: 0.15,
      },
      { dataFeed: feed, engines: [overlayEngine] },
    );

    chartRef.current = chart;
    nativeHandlesRef.current.clear();
    chart.marks.defineGroup({ id: "ai-decisions", label: "AI & Execution Decisions", visible: true });
    chart.marks.set(toTimelineMarks(props.decisionMarks, props.symbol));
    void chart.addIndicator("overlay", { id: "luxalgo-ai-overlay", language: "luxalgo-ai-overlay", overlay: true });

    for (const nativeType of props.activeNativeIndicators ?? []) {
      try {
        const handle = chart.addNativeIndicator(nativeType);
        nativeHandlesRef.current.set(nativeType, handle);
      } catch {
        // ignore unknown native indicator type
      }
    }

    return () => {
      pushOverlayRef.current = null;
      onBarRef.current = null;
      nativeHandlesRef.current.clear();
      chartRef.current = null;
      chart.destroy();
    };
    // Intentionally re-init Vela on symbol/timeframe change (or initial bar load)
  }, [props.symbol, props.timeframe, props.bars.length > 0]);

  // Sync Vela built-in native indicators dynamically without recreating the chart
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const desired = new Set(props.activeNativeIndicators ?? []);
    const handles = nativeHandlesRef.current;
    for (const [type, handle] of [...handles.entries()]) {
      if (!desired.has(type)) {
        try {
          handle.remove();
        } catch {
          // ignore
        }
        handles.delete(type);
      }
    }
    for (const type of desired) {
      if (!handles.has(type)) {
        try {
          const handle = chart.addNativeIndicator(type);
          handles.set(type, handle);
        } catch {
          // ignore
        }
      }
    }
  }, [props.activeNativeIndicators]);

  // Stream live ticks directly into Vela WebGL2 canvas
  useEffect(() => {
    if (!props.latestTick) return;
    if (props.latestTick.symbol.toUpperCase() !== props.symbol.toUpperCase()) return;
    if (props.latestTick.timeframe !== props.timeframe) return;
    onBarRef.current?.({ ...props.latestTick.bar });
  }, [props.latestTick, props.symbol, props.timeframe]);

  // Repaint Pine plots, Live Positions, Bracket TP/SL & Price Alert lines whenever state updates
  useEffect(() => {
    pushOverlayRef.current?.();
  }, [props.pineResult, props.positions, props.openOrders, props.alerts, props.riskHud]);

  // Sync AI & Execution decision timeline marks
  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.marks.set(toTimelineMarks(props.decisionMarks, props.symbol));
  }, [props.decisionMarks, props.symbol]);

  const activePos = props.positions.find((p) => p.symbol.toUpperCase() === props.symbol.toUpperCase());
  const activeBar =
    props.latestTick?.symbol.toUpperCase() === props.symbol.toUpperCase() &&
    props.latestTick.timeframe === props.timeframe
      ? props.latestTick.bar
      : props.bars[props.bars.length - 1];
  const ohlcDecimals = activeBar && activeBar.close < 10 ? 5 : 2;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0a0d14]">
      {/* Vela WebGL2 Chart Canvas */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Crisp Floating Telemetry Overlay (aligned top-right of plot so Vela's top-left indicator legend is never overlapped) */}
      <div className="pointer-events-none absolute right-20 top-2 z-10 flex flex-wrap items-center justify-end gap-1.5">
        <div className="flex items-center gap-2 rounded-md border border-slate-800/90 bg-[#0d111a]/90 px-2.5 py-1 text-xs backdrop-blur">
          <span className="font-semibold tracking-wide text-slate-100">{props.symbol}</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            {props.timeframe}
          </span>
          <span className="flex items-center gap-1 font-mono text-[10px] text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            VELA WebGL2 • {props.source}
          </span>
        </div>

        {activeBar && (
          <div className="hidden items-center gap-2.5 rounded-md border border-slate-800/80 bg-[#0d111a]/85 px-2.5 py-1 font-mono text-[11px] tabular-nums backdrop-blur md:flex">
            <span className="text-slate-400">
              O <span className="text-slate-200">{activeBar.open.toFixed(ohlcDecimals)}</span>
            </span>
            <span className="text-slate-400">
              H <span className="text-emerald-400">{activeBar.high.toFixed(ohlcDecimals)}</span>
            </span>
            <span className="text-slate-400">
              L <span className="text-rose-400">{activeBar.low.toFixed(ohlcDecimals)}</span>
            </span>
            <span className="text-slate-400">
              C <span className="text-slate-100">{activeBar.close.toFixed(ohlcDecimals)}</span>
            </span>
          </div>
        )}

        {activePos && (
          <div className="flex items-center gap-2 rounded-md border border-cyan-500/40 bg-cyan-950/70 px-2.5 py-1 font-mono text-[11px] tabular-nums backdrop-blur">
            <span className={activePos.quantity > 0 ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
              {activePos.quantity > 0 ? "LONG" : "SHORT"} {Math.abs(activePos.quantity)}
            </span>
            <span className="text-slate-300">@ ${activePos.averageEntryPrice.toFixed(2)}</span>
            <span className={activePos.unrealizedPnl >= 0 ? "font-semibold text-emerald-400" : "font-semibold text-rose-400"}>
              {activePos.unrealizedPnl >= 0 ? "+" : ""}${activePos.unrealizedPnl.toFixed(2)} ({activePos.unrealizedPnlPct}%)
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
