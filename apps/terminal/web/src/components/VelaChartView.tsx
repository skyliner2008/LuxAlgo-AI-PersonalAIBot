import { useEffect, useMemo, useRef } from "react";
import { Vela, type IndicatorHandle, type TimelineMark } from "@luxalgo/vela";
import type {
  ExecutionHandlers,
  ExecutionRequest,
  MarketDataFeed,
  OHLCV,
  ScriptingEngine,
} from "@luxalgo/vela/plugin";
import type { AgentDecisionMark, MarketBar, PineRunResult, PriceAlert, PriceTick, RiskHudState, Timeframe } from "@luxalgo-ai/shared";
import {
  createOverlayLayerCache,
  serializeDecisionMarksSignature,
  type OverlayStateInput,
} from "../chartOverlayCache";
import { useI18n } from "../i18n";
import { formatPositionHudSummary } from "../positionLines";
import {
  createVelaPinetsController,
  type ClientPineIndicatorItem,
  type VelaPinetsController,
} from "../velaPinetsBridge";
import type { OrderView, PositionView } from "../types";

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
  clientPineCount?: number;
  onPinetsReady?: (controller: VelaPinetsController | null) => void;
  onClientPineIndicatorsChange?: (items: ClientPineIndicatorItem[]) => void;
}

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
  const pushOverlayRef = useRef<((force?: boolean) => void) | null>(null);
  const overlayCacheRef = useRef(createOverlayLayerCache());
  const lastMarksSigRef = useRef<string>("");
  const barsRef = useRef<MarketBar[]>(props.bars);
  const overlayStateRef = useRef<OverlayStateInput>({
    symbol: props.symbol,
    timeframe: props.timeframe,
    pineResult: props.pineResult,
    positions: props.positions,
    openOrders: props.openOrders,
    alerts: props.alerts ?? [],
  });

  const onPinetsReadyRef = useRef(props.onPinetsReady);
  const onClientPineChangeRef = useRef(props.onClientPineIndicatorsChange);
  onPinetsReadyRef.current = props.onPinetsReady;
  onClientPineChangeRef.current = props.onClientPineIndicatorsChange;

  barsRef.current = props.bars;
  overlayStateRef.current = {
    symbol: props.symbol,
    timeframe: props.timeframe,
    pineResult: props.pineResult,
    positions: props.positions,
    openOrders: props.openOrders,
    alerts: props.alerts ?? [],
  };

  // Mount & re-mount Vela cleanly when symbol or timeframe changes
  useEffect(() => {
    const el = containerRef.current;
    if (!el || barsRef.current.length === 0) return;
    overlayCacheRef.current.reset();
    lastMarksSigRef.current = "";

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
        const emit = (force = false) => {
          const result = overlayCacheRef.current.buildIfChanged(instanceId, overlayStateRef.current, force);
          if (result.changed && result.model) {
            handlers.onModel(result.model);
          }
        };
        pushOverlayRef.current = emit;
        queueMicrotask(() => emit(true));
        return {
          stop: () => {
            if (pushOverlayRef.current === emit) pushOverlayRef.current = null;
          },
          update: () => emit(false),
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
    const pinetsCtrl = createVelaPinetsController(chart, (items) => {
      onClientPineChangeRef.current?.(items);
    });
    onPinetsReadyRef.current?.(pinetsCtrl);
    onClientPineChangeRef.current?.([]);
    chart.marks.defineGroup({ id: "ai-decisions", label: "AI & Execution Decisions", visible: true });
    lastMarksSigRef.current = serializeDecisionMarksSignature(props.decisionMarks, props.symbol);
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
      pinetsCtrl.dispose();
      onPinetsReadyRef.current?.(null);
      onClientPineChangeRef.current?.([]);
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

  // Repaint only changed overlay layers (static Pine drawings are memoized; unused `riskHud` removed)
  useEffect(() => {
    pushOverlayRef.current?.(false);
  }, [props.pineResult, props.positions, props.openOrders, props.alerts]);

  // Sync AI & Execution decision timeline marks only when matching signature changes
  useEffect(() => {
    if (!chartRef.current) return;
    const nextSig = serializeDecisionMarksSignature(props.decisionMarks, props.symbol);
    if (nextSig === lastMarksSigRef.current) return;
    lastMarksSigRef.current = nextSig;
    chartRef.current.marks.set(toTimelineMarks(props.decisionMarks, props.symbol));
  }, [props.decisionMarks, props.symbol]);

  const { t } = useI18n();
  const posSummary = useMemo(
    () => formatPositionHudSummary(props.positions, props.symbol),
    [props.positions, props.symbol],
  );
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
            {(props.clientPineCount ?? 0) > 0 && (
              <span className="ml-1 rounded bg-violet-500/20 px-1 py-0.5 text-[9px] text-violet-300">
                Worker×{props.clientPineCount}
              </span>
            )}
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

        {posSummary && (
          <div className="flex items-center gap-2 rounded-md border border-cyan-500/40 bg-cyan-950/70 px-2.5 py-1 font-mono text-[11px] tabular-nums backdrop-blur">
            <span className={posSummary.isLong ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
              {posSummary.isLong ? t("term.posLong") : t("term.posShort")} {posSummary.absQty}
            </span>
            <span className="text-slate-300">
              {t("term.posEntry")} ${posSummary.formattedEntry}
            </span>
            <span className={posSummary.totalUnrealizedPnl >= 0 ? "font-semibold text-emerald-400" : "font-semibold text-rose-400"}>
              {posSummary.formattedPnl} ({posSummary.totalPnlPct >= 0 ? "+" : ""}
              {posSummary.totalPnlPct.toFixed(2)}%)
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
