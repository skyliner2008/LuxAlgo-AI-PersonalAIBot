import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type { FeedMode, PriceTick, Timeframe } from "@luxalgo-ai/shared";
import type { GlobalAppState } from "../types";
import {
  loadPineEngineMode,
  savePineEngineMode,
  type ClientPineIndicatorItem,
  type PineExecutionEngineMode,
  type VelaPinetsController,
} from "../velaPinetsBridge";
import { VelaChartView } from "./VelaChartView";
import { TerminalToolbar } from "./terminal/TerminalToolbar";
import { ChartReplayBar } from "./terminal/ChartReplayBar";
import { TerminalRightDock } from "./terminal/TerminalRightDock";
import { PositionsOrdersDock, VelaIndicatorPicker } from "./terminal/TerminalChartOverlays";
import { useTerminalMarketContext } from "./terminal/useTerminalMarketContext";
import { usePineLibraryHandlers, usePineStudioMetrics } from "./terminal/usePineStudioMetrics";
import { parsePineErrorLocation, useTerminalPineActions } from "./terminal/useTerminalPineActions";
import { usePineStudioState } from "./terminal/usePineStudioState";
import { useTerminalOrderTicket } from "./terminal/useTerminalOrderTicket";

export { parsePineErrorLocation };

const QuickAtrOrderModal = lazy(() =>
  import("./QuickAtrOrderModal").then((m) => ({ default: m.QuickAtrOrderModal })),
);

interface TerminalTabProps {
  state: GlobalAppState;
  latestTick: PriceTick | null;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onSelectTimeframe: (tf: Timeframe) => Promise<void>;
  onSelectSymbol?: (symbol: string, feedMode?: FeedMode) => Promise<void>;
  onOpenAlerts: () => void;
  onQuickOrderOpenChange?: (open: boolean) => void;
}

export function TerminalTab({
  state,
  latestTick,
  onRefresh,
  onToast,
  onSelectTimeframe,
  onSelectSymbol,
  onOpenAlerts,
  onQuickOrderOpenChange,
}: TerminalTabProps) {
  const pineState = usePineStudioState(state);
  const { rightPane, setRightPane, selectedStrategyId, pineCode, pineBaselineSource, pineRunning, pineError, pineLatencyHistory, customScripts, pineLibOpen, pineLibName, pineLibError, renamingId, renameDraft, pendingTemplateId, pineSnapshots, pineFileInputRef, pineTextareaRef, pineRunSeqRef, handleSelectStrategy, activeLocalScript } = pineState;

  const activeSymbol = state.market.activeSymbol;
  const activeTimeframe = state.market.activeTimeframe;
  const [quickAtrOpen, setQuickAtrOpen] = useState(false);

  // Vela-pinets Client Web Worker Engine Mode (alongside existing Backend PineTS)
  const [pineEngineMode, setPineEngineMode] = useState<PineExecutionEngineMode>(() => loadPineEngineMode());
  const pinetsCtrlRef = useRef<VelaPinetsController | null>(null);
  const [clientPineIndicators, setClientPineIndicators] = useState<ClientPineIndicatorItem[]>([]);

  const handleSetPineEngineMode = (next: PineExecutionEngineMode) => {
    setPineEngineMode(next);
    savePineEngineMode(next);
  };

  const handleRunPineDispatch = async () => {
    if (pineEngineMode === "backend") {
      await pineAct.handleRunPine();
      return;
    }
    const ctrl = pinetsCtrlRef.current;
    if (!ctrl) {
      onToast("warn", "Vela chart is not ready yet.");
      return;
    }
    pineState.setPineRunning(true);
    pineState.setPineError(null);
    try {
      const outcome = await ctrl.runScript(pineCode, activeLocalScript?.name ?? selectedStrategyId);
      if (!outcome.ok) {
        const msg = outcome.error ?? "Vela-pinets worker error";
        const loc = parsePineErrorLocation(msg);
        pineState.setPineError({
          message: msg,
          ...(loc ? { line: loc.line, ...(loc.column !== undefined ? { column: loc.column } : {}) } : {}),
          at: new Date().toLocaleTimeString([], { hour12: false }),
        });
        onToast("err", `Vela-pinets Worker: ${msg}`);
      } else {
        onToast("ok", `Vela-pinets Worker mounted "${outcome.title}" in ${outcome.durationMs}ms`);
      }
    } finally {
      pineState.setPineRunning(false);
    }
  };

  // Bar-by-Bar Chart Replay state
  const [replayActive, setReplayActive] = useState(false);
  const [replayIndex, setReplayIndex] = useState(60);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeedMs, setReplaySpeedMs] = useState(900);

  useEffect(() => {
    setReplayActive(false);
    setReplayPlaying(false);
  }, [activeSymbol, activeTimeframe]);

  useEffect(() => {
    if (!replayActive || !replayPlaying) return;
    const total = state.market.bars.length;
    const id = window.setInterval(() => {
      setReplayIndex((prev) => {
        if (prev >= total) {
          setReplayPlaying(false);
          return total;
        }
        return prev + 1;
      });
    }, replaySpeedMs);
    return () => window.clearInterval(id);
  }, [replayActive, replayPlaying, replaySpeedMs, state.market.bars.length]);

  const effectiveBars = replayActive
    ? state.market.bars.slice(0, Math.max(25, Math.min(replayIndex, state.market.bars.length)))
    : state.market.bars;

  useEffect(() => {
    onQuickOrderOpenChange?.(quickAtrOpen);
    return () => onQuickOrderOpenChange?.(false);
  }, [quickAtrOpen, onQuickOrderOpenChange]);

  const livePrice =
    (latestTick &&
    latestTick.symbol.toUpperCase() === activeSymbol.toUpperCase() &&
    latestTick.timeframe === activeTimeframe &&
    Number.isFinite(latestTick.price) &&
    latestTick.price > 0
      ? latestTick.price
      : undefined) ??
    state.market.bars[state.market.bars.length - 1]?.close ??
    100;

  const order = useTerminalOrderTicket({ activeSymbol, livePrice, onRefresh, onToast, setRightPane });
  const mkt = useTerminalMarketContext({
    state,
    activeSymbol,
    activeTimeframe,
    livePrice,
    pineRunSeqRef,
    setPineRunning: pineState.setPineRunning,
    onRefresh,
    onToast,
  });

  const pineLib = usePineLibraryHandlers({
    customScripts,
    setCustomScripts: pineState.setCustomScripts,
    activeLocalScript,
    selectedStrategyId,
    setSelectedStrategyId: pineState.setSelectedStrategyId,
    pineCode,
    setPineCode: pineState.setPineCode,
    setPineBaselineSource: pineState.setPineBaselineSource,
    pineLibName,
    setPineLibName: pineState.setPineLibName,
    setPineLibError: pineState.setPineLibError,
    renamingId,
    setRenamingId: pineState.setRenamingId,
    renameDraft,
    setRenameDraft: pineState.setRenameDraft,
    fallbackStrategy: state.pine.strategies[0],
    onToast,
  });

  const pineAct = useTerminalPineActions({
    state,
    activeSymbol,
    activeTimeframe,
    selectedStrategyId,
    pineCode,
    pineTextareaRef,
    pineRunSeqRef,
    setSelectedStrategyId: pineState.setSelectedStrategyId,
    setPineCode: pineState.setPineCode,
    setPineBaselineSource: pineState.setPineBaselineSource,
    setRightPane,
    setPineRunning: pineState.setPineRunning,
    setPineError: pineState.setPineError,
    setPineLatencyHistory: pineState.setPineLatencyHistory,
    onRefresh,
    onToast,
  });

  const metrics = usePineStudioMetrics({
    state,
    activeSymbol,
    latestTick,
    selectedStrategyId,
    customScripts,
    pineCode,
    pineBaselineSource,
    pineLatencyHistory,
    setPineSnapshots: pineState.setPineSnapshots,
  });

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Left Main Area: Vela Chart + Bottom Positions Strip */}
      <div className="flex min-w-0 flex-1 flex-col border-r border-slate-800/80">
        <TerminalToolbar
          state={state}
          activeSymbol={activeSymbol}
          activeTimeframe={activeTimeframe}
          activeNativeIndicators={mkt.activeNativeIndicators}
          showIndicatorPicker={mkt.showIndicatorPicker}
          setShowIndicatorPicker={mkt.setShowIndicatorPicker}
          onSelectTimeframe={onSelectTimeframe}
          onSelectSymbol={onSelectSymbol}
          onOpenAlerts={onOpenAlerts}
          handleToggleScanner={pineAct.handleToggleScanner}
          mtfTrends={mkt.mtfTrends}
          mtfLoading={mkt.mtfLoading}
          mtfError={mkt.mtfError}
          mtfConfluence={mkt.mtfConfluence}
          loadMtfTrends={mkt.loadMtfTrends}
          setQuickAtrOpen={setQuickAtrOpen}
          recentSymbols={mkt.recentSymbols}
          setRecentSymbols={mkt.setRecentSymbols}
          watchlistOpen={mkt.watchlistOpen}
          setWatchlistOpen={mkt.setWatchlistOpen}
          wlCategory={mkt.wlCategory}
          setWlCategory={mkt.setWlCategory}
          wlSort={mkt.wlSort}
          setWlSort={mkt.setWlSort}
          wlCounts={mkt.wlCounts}
          wlFiltered={mkt.wlFiltered}
          chartAlerts={mkt.chartAlerts}
          chartExposure={mkt.chartExposure}
          clearingSymAlerts={mkt.clearingSymAlerts}
          handleClearChartTriggered={mkt.handleClearChartTriggered}
          pineStats={metrics.pineStats}
        />

        {/* Bar-by-Bar Replay Bar */}
        <ChartReplayBar
          active={replayActive}
          totalBars={state.market.bars.length}
          replayIndex={replayIndex}
          playing={replayPlaying}
          speedMs={replaySpeedMs}
          currentTimeSec={effectiveBars[effectiveBars.length - 1]?.time}
          onToggle={() => {
            const total = state.market.bars.length;
            setReplayIndex(Math.max(25, Math.floor(total * 0.6)));
            setReplayPlaying(false);
            setReplayActive(true);
          }}
          onSetIndex={(idx) => setReplayIndex(idx)}
          onTogglePlay={() => setReplayPlaying((p) => !p)}
          onCycleSpeed={() => setReplaySpeedMs((ms) => (ms > 600 ? 450 : ms > 300 ? 200 : 900))}
          onStep={(d) => {
            setReplayPlaying(false);
            setReplayIndex((prev) => Math.max(25, Math.min(state.market.bars.length, prev + d)));
          }}
          onJumpLive={() => {
            setReplayPlaying(false);
            setReplayActive(false);
          }}
        />

        {/* Vela WebGL2 Canvas */}
        <div className="relative min-h-0 flex-1">
          <VelaChartView
            symbol={activeSymbol}
            timeframe={state.market.activeTimeframe}
            source={state.market.source}
            bars={effectiveBars}
            latestTick={replayActive ? null : latestTick}
            pineResult={state.pine.lastResult}
            activeNativeIndicators={mkt.activeNativeIndicators}
            positions={mkt.activePositions}
            openOrders={mkt.openOrders}
            alerts={state.alerts ?? []}
            decisionMarks={state.decisionMarks}
            riskHud={state.risk.hud}
            clientPineCount={clientPineIndicators.length}
            onPinetsReady={(ctrl) => {
              pinetsCtrlRef.current = ctrl;
            }}
            onClientPineIndicatorsChange={setClientPineIndicators}
          />

          {mkt.showIndicatorPicker && (
            <VelaIndicatorPicker
              availableVelaIndicators={mkt.availableVelaIndicators}
              filteredVelaIndicators={mkt.filteredVelaIndicators}
              activeNativeIndicators={mkt.activeNativeIndicators}
              indicatorSearch={mkt.indicatorSearch}
              setIndicatorSearch={mkt.setIndicatorSearch}
              indicatorTab={mkt.indicatorTab}
              setIndicatorTab={mkt.setIndicatorTab}
              onToggleIndicator={mkt.toggleNativeIndicator}
              onClose={() => mkt.setShowIndicatorPicker(false)}
            />
          )}
        </div>

        <PositionsOrdersDock
          activePositions={mkt.activePositions}
          openOrders={mkt.openOrders}
          onCloseSymbol={order.handleCloseSymbol}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      </div>

      {/* Right Dock: Order Ticket + PineTS Studio */}
      <TerminalRightDock
        rightPane={rightPane}
        setRightPane={setRightPane}
        orderProps={{
          state,
          activeSymbol,
          livePrice,
          side: order.side,
          setSide: order.setSide,
          orderType: order.orderType,
          setOrderType: order.setOrderType,
          notional: order.notional,
          setNotional: order.setNotional,
          quantity: order.quantity,
          setQuantity: order.setQuantity,
          limitPrice: order.limitPrice,
          setLimitPrice: order.setLimitPrice,
          stopPrice: order.stopPrice,
          setStopPrice: order.setStopPrice,
          trailPercent: order.trailPercent,
          setTrailPercent: order.setTrailPercent,
          useBracket: order.useBracket,
          setUseBracket: order.setUseBracket,
          slPct: order.slPct,
          setSlPct: order.setSlPct,
          tpPct: order.tpPct,
          setTpPct: order.setTpPct,
          submitting: order.submitting,
          handleSubmitOrder: order.handleSubmitOrder,
          handleTriggerPineSignal: pineAct.handleTriggerPineSignal,
          onToast,
        }}
        pineProps={{
          state,
          activeSymbol,
          activeTimeframe,
          selectedStrategyId,
          handleSelectStrategy,
          pineCode,
          setPineCode: pineState.setPineCode,
          pineBaselineSource,
          setPineBaselineSource: pineState.setPineBaselineSource,
          pineRunning,
          pineError,
          setPineError: pineState.setPineError,
          pineFileInputRef,
          pineTextareaRef,
          handleImportPineFile: pineAct.handleImportPineFile,
          handleSavePine: pineAct.handleSavePine,
          handleRunPine: handleRunPineDispatch,
          pineEngineMode,
          onChangePineEngineMode: handleSetPineEngineMode,
          clientPineIndicators,
          onRemoveClientPine: (id: string) => pinetsCtrlRef.current?.removeIndicator(id),
          onClearClientPines: () => pinetsCtrlRef.current?.clearAll(),
          onTerminateClientWorker: () => {
            pinetsCtrlRef.current?.terminateWorker();
            onToast("ok", "Vela-pinets Web Worker terminated.");
          },
          jumpToPineLine: pineAct.jumpToPineLine,
          pineLibOpen,
          setPineLibOpen: pineState.setPineLibOpen,
          pineLibName,
          setPineLibName: pineState.setPineLibName,
          pineLibError,
          setPineLibError: pineState.setPineLibError,
          customScripts,
          activeLocalScript,
          renamingId,
          setRenamingId: pineState.setRenamingId,
          renameDraft,
          setRenameDraft: pineState.setRenameDraft,
          pendingTemplateId,
          setPendingTemplateId: pineState.setPendingTemplateId,
          handleSaveLocalScript: pineLib.handleSaveLocalScript,
          handleCommitRenameLocal: pineLib.handleCommitRenameLocal,
          handleDeleteLocalScript: pineLib.handleDeleteLocalScript,
          pineSnapshots,
          setPineSnapshots: pineState.setPineSnapshots,
          pineTearsheet: metrics.pineTearsheet,
          pineCalmar: metrics.pineCalmar,
          pineRegime: metrics.pineRegime,
          pineRecovery: metrics.pineRecovery,
          pineClustering: metrics.pineClustering,
          pineStreak: metrics.pineStreak,
          pineSvg: metrics.pineSvg,
          pineLatencyHistory,
          setPineLatencyHistory: pineState.setPineLatencyHistory,
          pineLatencySummary: metrics.pineLatencySummary,
          pineComplexity: metrics.pineComplexity,
          pineDirty: metrics.pineDirty,
          pineFreshness: metrics.pineFreshness,
          pineOpenAudit: metrics.pineOpenAudit,
          pineDiagHealth: metrics.pineDiagHealth,
          onToast,
        }}
      />

      {quickAtrOpen && (
        <Suspense fallback={null}>
          <QuickAtrOrderModal
            symbol={activeSymbol}
            livePrice={livePrice}
            bars={state.market.bars}
            equity={state.execution.equity.equity}
            guardrailNotionalCap={
              !state.execution.guardrails.unlimitedPositionSize
                ? state.execution.guardrails.maxPositionSize?.notional
                : undefined
            }
            killSwitchOn={state.execution.status.killSwitch.on}
            trends={mkt.mtfTrends}
            onApplyToTicket={order.applyAtrPreset}
            onRefresh={onRefresh}
            onToast={onToast}
            onClose={() => setQuickAtrOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
