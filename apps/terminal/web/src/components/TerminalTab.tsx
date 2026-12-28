import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Activity, Code2 } from "lucide-react";
import type { FeedMode, PriceTick, Timeframe } from "@luxalgo-ai/shared";
import { api } from "../api";
import { useI18n } from "../i18n";
import { pricePrecision } from "../mtfAnalysis";
import { loadCustomPineLibrary, type CustomPineScript } from "../pineLibrary";
import { loadPineSnapshots, type PineRunSnapshot } from "../pineCompare";
import { loadPineLatencyHistory, type PineLatencySample } from "../pineLatencyHistory";
import { type PineTemplateId } from "../pineTemplates";
import type { GlobalAppState } from "../types";
import { VelaChartView } from "./VelaChartView";
import { TerminalToolbar } from "./terminal/TerminalToolbar";
import { OrderTicketPanel } from "./terminal/OrderTicketPanel";
import { PineStudioDrawer } from "./terminal/PineStudioDrawer";
import { PositionsOrdersDock, VelaIndicatorPicker } from "./terminal/TerminalChartOverlays";
import { useTerminalMarketContext } from "./terminal/useTerminalMarketContext";
import { usePineLibraryHandlers, usePineStudioMetrics } from "./terminal/usePineStudioMetrics";
import { parsePineErrorLocation, useTerminalPineActions, type PineDiagnosticError } from "./terminal/useTerminalPineActions";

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
  const { t } = useI18n();
  const [rightPane, setRightPane] = useState<"order" | "pine">("order");
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>(
    state.pine.strategies[0]?.id ?? "ema-rsi-momentum",
  );
  const [pineCode, setPineCode] = useState<string>(state.pine.strategies[0]?.source ?? "");
  const [pineBaselineSource, setPineBaselineSource] = useState<string | null>(
    state.pine.strategies[0]?.source ?? null,
  );
  const [pineRunning, setPineRunning] = useState(false);
  const [pineError, setPineError] = useState<PineDiagnosticError | null>(null);
  const [pineLatencyHistory, setPineLatencyHistory] = useState<PineLatencySample[]>(() => loadPineLatencyHistory());
  const [customScripts, setCustomScripts] = useState<CustomPineScript[]>(() => loadCustomPineLibrary());
  const [pineLibOpen, setPineLibOpen] = useState(false);
  const [pineLibName, setPineLibName] = useState("");
  const [pineLibError, setPineLibError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingTemplateId, setPendingTemplateId] = useState<PineTemplateId | null>(null);
  const [pineSnapshots, setPineSnapshots] = useState<PineRunSnapshot[]>(() => loadPineSnapshots());
  const pineFileInputRef = useRef<HTMLInputElement | null>(null);
  const pineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pineRunSeqRef = useRef(0);

  // Order Ticket state
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"market" | "limit" | "stop" | "trailing_stop">("market");
  const [notional, setNotional] = useState<string>("5000");
  const [quantity, setQuantity] = useState<string>("");
  const [limitPrice, setLimitPrice] = useState<string>("");
  const [stopPrice, setStopPrice] = useState<string>("");
  const [trailPercent, setTrailPercent] = useState<string>("1.5");
  const [useBracket, setUseBracket] = useState<boolean>(true);
  const [slPct, setSlPct] = useState<string>("1.5");
  const [tpPct, setTpPct] = useState<string>("3.0");
  const [submitting, setSubmitting] = useState(false);

  const activeSymbol = state.market.activeSymbol;
  const activeTimeframe = state.market.activeTimeframe;
  const [quickAtrOpen, setQuickAtrOpen] = useState(false);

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

  const {
    mtfTrends,
    mtfLoading,
    mtfError,
    mtfConfluence,
    loadMtfTrends,
    recentSymbols,
    setRecentSymbols,
    watchlistOpen,
    setWatchlistOpen,
    wlCategory,
    setWlCategory,
    wlSort,
    setWlSort,
    wlCounts,
    wlFiltered,
    activePositions,
    openOrders,
    chartExposure,
    chartAlerts,
    clearingSymAlerts,
    handleClearChartTriggered,
    showIndicatorPicker,
    setShowIndicatorPicker,
    indicatorSearch,
    setIndicatorSearch,
    indicatorTab,
    setIndicatorTab,
    activeNativeIndicators,
    availableVelaIndicators,
    filteredVelaIndicators,
    toggleNativeIndicator,
  } = useTerminalMarketContext({
    state,
    activeSymbol,
    activeTimeframe,
    livePrice,
    pineRunSeqRef,
    setPineRunning,
    onRefresh,
    onToast,
  });

  useEffect(() => {
    const strat = state.pine.strategies.find((s) => s.id === selectedStrategyId);
    if (strat && !pineCode) {
      setPineCode(strat.source);
      setPineBaselineSource(strat.source);
    }
  }, [state.pine.strategies, selectedStrategyId, pineCode]);

  const handleSelectStrategy = (id: string) => {
    setSelectedStrategyId(id);
    setPineError(null);
    setPineLibError(null);
    const serverFound = state.pine.strategies.find((s) => s.id === id);
    if (serverFound) {
      setPineCode(serverFound.source);
      setPineBaselineSource(serverFound.source);
      return;
    }
    const localFound = customScripts.find((s) => s.id === id);
    if (localFound) {
      setPineCode(localFound.source);
      setPineBaselineSource(localFound.source);
      setPineLibName(localFound.name);
    }
  };

  const activeLocalScript = customScripts.find((s) => s.id === selectedStrategyId) ?? null;

  const {
    handleSaveLocalScript,
    handleCommitRenameLocal,
    handleDeleteLocalScript,
  } = usePineLibraryHandlers({
    customScripts,
    setCustomScripts,
    activeLocalScript,
    selectedStrategyId,
    setSelectedStrategyId,
    pineCode,
    setPineCode,
    setPineBaselineSource,
    pineLibName,
    setPineLibName,
    setPineLibError,
    renamingId,
    setRenamingId,
    renameDraft,
    setRenameDraft,
    fallbackStrategy: state.pine.strategies[0],
    onToast,
  });

  const {
    jumpToPineLine,
    handleImportPineFile,
    handleRunPine,
    handleSavePine,
    handleToggleScanner,
    handleTriggerPineSignal,
  } = useTerminalPineActions({
    state,
    activeSymbol,
    activeTimeframe,
    selectedStrategyId,
    pineCode,
    pineTextareaRef,
    pineRunSeqRef,
    setSelectedStrategyId,
    setPineCode,
    setPineBaselineSource,
    setRightPane,
    setPineRunning,
    setPineError,
    setPineLatencyHistory,
    onRefresh,
    onToast,
  });

  const handleSubmitOrder = async () => {
    setSubmitting(true);
    try {
      const qtyVal = quantity.trim() ? Number(quantity) : undefined;
      const notionalVal = !qtyVal && notional.trim() ? Number(notional) : undefined;
      const resolvedQty =
        orderType !== "market" && !qtyVal && notionalVal
          ? Number((notionalVal / livePrice).toFixed(activeSymbol.endsWith("USDT") ? 4 : 2))
          : qtyVal;

      const dec = pricePrecision(livePrice);
      const sl = useBracket
        ? Number((side === "buy" ? livePrice * (1 - Number(slPct) / 100) : livePrice * (1 + Number(slPct) / 100)).toFixed(dec))
        : undefined;
      const tp = useBracket
        ? Number((side === "buy" ? livePrice * (1 + Number(tpPct) / 100) : livePrice * (1 - Number(tpPct) / 100)).toFixed(dec))
        : undefined;

      const res = await api.placeOrder({
        action: side,
        symbol: activeSymbol,
        ...(resolvedQty !== undefined ? { quantity: resolvedQty } : { notional: notionalVal }),
        orderType,
        ...(orderType === "limit" ? { limitPrice: Number(limitPrice || livePrice) } : {}),
        ...(orderType === "stop" ? { stopPrice: Number(stopPrice || livePrice) } : {}),
        ...(orderType === "trailing_stop" ? { trailPercent: Number(trailPercent || 1.5) } : {}),
        ...(tp !== undefined ? { takeProfit: tp } : {}),
        ...(sl !== undefined ? { stopLoss: sl } : {}),
        price: livePrice,
      });

      if (!res.ok) {
        const blockReasons = res.riskCheck && !res.riskCheck.approved
          ? res.riskCheck.reasons.join("; ")
          : res.signalRecord?.decisions
              ?.filter((d) => d.outcome === "reject")
              .map((d) => `${d.rule}: ${d.reason ?? "blocked"}`)
              .join("; ") || res.signalRecord?.error || res.error || "Order rejected";
        onToast("warn", `Blocked: ${blockReasons}`);
      } else {
        onToast("ok", `${side.toUpperCase()} ${activeSymbol} executed via trade-relay @ $${livePrice.toFixed(2)}`);
      }
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseSymbol = async (symbol: string) => {
    const res = await api.placeOrder({ action: "close", symbol });
    onToast(res.ok ? "ok" : "warn", res.ok ? `Closed ${symbol} position` : `Close failed: ${res.error ?? "blocked"}`);
    await onRefresh();
  };

  const {
    pineStats,
    pineComplexity,
    pineDirty,
    pineLatencySummary,
    pineFreshness,
    pineOpenAudit,
    pineDiagHealth,
    pineTearsheet,
    pineCalmar,
    pineRecovery,
    pineClustering,
    pineStreak,
    pineRegime,
    pineSvg,
  } = usePineStudioMetrics({
    state,
    activeSymbol,
    latestTick,
    selectedStrategyId,
    customScripts,
    pineCode,
    pineBaselineSource,
    pineLatencyHistory,
    setPineSnapshots,
  });

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Left Main Area: Vela Chart + Bottom Positions Strip */}
      <div className="flex min-w-0 flex-1 flex-col border-r border-slate-800/80">
        <TerminalToolbar
          state={state}
          activeSymbol={activeSymbol}
          activeTimeframe={activeTimeframe}
          activeNativeIndicators={activeNativeIndicators}
          showIndicatorPicker={showIndicatorPicker}
          setShowIndicatorPicker={setShowIndicatorPicker}
          onSelectTimeframe={onSelectTimeframe}
          onSelectSymbol={onSelectSymbol}
          onOpenAlerts={onOpenAlerts}
          handleToggleScanner={handleToggleScanner}
          mtfTrends={mtfTrends}
          mtfLoading={mtfLoading}
          mtfError={mtfError}
          mtfConfluence={mtfConfluence}
          loadMtfTrends={loadMtfTrends}
          setQuickAtrOpen={setQuickAtrOpen}
          recentSymbols={recentSymbols}
          setRecentSymbols={setRecentSymbols}
          watchlistOpen={watchlistOpen}
          setWatchlistOpen={setWatchlistOpen}
          wlCategory={wlCategory}
          setWlCategory={setWlCategory}
          wlSort={wlSort}
          setWlSort={setWlSort}
          wlCounts={wlCounts}
          wlFiltered={wlFiltered}
          chartAlerts={chartAlerts}
          chartExposure={chartExposure}
          clearingSymAlerts={clearingSymAlerts}
          handleClearChartTriggered={handleClearChartTriggered}
          pineStats={pineStats}
        />

        {/* Vela WebGL2 Canvas */}
        <div className="relative min-h-0 flex-1">
          <VelaChartView
            symbol={activeSymbol}
            timeframe={state.market.activeTimeframe}
            source={state.market.source}
            bars={state.market.bars}
            latestTick={latestTick}
            pineResult={state.pine.lastResult}
            activeNativeIndicators={activeNativeIndicators}
            positions={activePositions}
            openOrders={openOrders}
            alerts={state.alerts ?? []}
            decisionMarks={state.decisionMarks}
            riskHud={state.risk.hud}
          />

          {/* Vela Built-in Indicator Library Picker Overlay */}
          {showIndicatorPicker && (
            <VelaIndicatorPicker
              availableVelaIndicators={availableVelaIndicators}
              filteredVelaIndicators={filteredVelaIndicators}
              activeNativeIndicators={activeNativeIndicators}
              indicatorSearch={indicatorSearch}
              setIndicatorSearch={setIndicatorSearch}
              indicatorTab={indicatorTab}
              setIndicatorTab={setIndicatorTab}
              onToggleIndicator={toggleNativeIndicator}
              onClose={() => setShowIndicatorPicker(false)}
            />
          )}
        </div>

        {/* Bottom Dock: Live Positions & Working Brackets */}
        <PositionsOrdersDock
          activePositions={activePositions}
          openOrders={openOrders}
          onCloseSymbol={handleCloseSymbol}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      </div>

      {/* Right Dock: Order Ticket + PineTS Studio */}
      <div className="flex w-[370px] shrink-0 flex-col bg-[#0c1018]">
        <div className="grid grid-cols-2 border-b border-slate-800/80">
          <button
            onClick={() => setRightPane("order")}
            className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition ${
              rightPane === "order"
                ? "border-b-2 border-emerald-400 bg-[#111725] text-emerald-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Activity className="h-3.5 w-3.5" /> {t("term.orderBracketsTab")}
          </button>
          <button
            onClick={() => setRightPane("pine")}
            className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition ${
              rightPane === "pine"
                ? "border-b-2 border-amber-400 bg-[#111725] text-amber-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Code2 className="h-3.5 w-3.5" /> {t("term.pineStudioTab")}
          </button>
        </div>

        {rightPane === "order" ? (
          <OrderTicketPanel
            state={state}
            activeSymbol={activeSymbol}
            livePrice={livePrice}
            side={side}
            setSide={setSide}
            orderType={orderType}
            setOrderType={setOrderType}
            notional={notional}
            setNotional={setNotional}
            quantity={quantity}
            setQuantity={setQuantity}
            limitPrice={limitPrice}
            setLimitPrice={setLimitPrice}
            stopPrice={stopPrice}
            setStopPrice={setStopPrice}
            trailPercent={trailPercent}
            setTrailPercent={setTrailPercent}
            useBracket={useBracket}
            setUseBracket={setUseBracket}
            slPct={slPct}
            setSlPct={setSlPct}
            tpPct={tpPct}
            setTpPct={setTpPct}
            submitting={submitting}
            handleSubmitOrder={handleSubmitOrder}
            handleTriggerPineSignal={handleTriggerPineSignal}
            onToast={onToast}
          />
        ) : (
          <PineStudioDrawer
            state={state}
            activeSymbol={activeSymbol}
            activeTimeframe={activeTimeframe}
            selectedStrategyId={selectedStrategyId}
            handleSelectStrategy={handleSelectStrategy}
            pineCode={pineCode}
            setPineCode={setPineCode}
            pineBaselineSource={pineBaselineSource}
            setPineBaselineSource={setPineBaselineSource}
            pineRunning={pineRunning}
            pineError={pineError}
            setPineError={setPineError}
            pineFileInputRef={pineFileInputRef}
            pineTextareaRef={pineTextareaRef}
            handleImportPineFile={handleImportPineFile}
            handleSavePine={handleSavePine}
            handleRunPine={handleRunPine}
            jumpToPineLine={jumpToPineLine}
            pineLibOpen={pineLibOpen}
            setPineLibOpen={setPineLibOpen}
            pineLibName={pineLibName}
            setPineLibName={setPineLibName}
            pineLibError={pineLibError}
            setPineLibError={setPineLibError}
            customScripts={customScripts}
            activeLocalScript={activeLocalScript}
            renamingId={renamingId}
            setRenamingId={setRenamingId}
            renameDraft={renameDraft}
            setRenameDraft={setRenameDraft}
            pendingTemplateId={pendingTemplateId}
            setPendingTemplateId={setPendingTemplateId}
            handleSaveLocalScript={handleSaveLocalScript}
            handleCommitRenameLocal={handleCommitRenameLocal}
            handleDeleteLocalScript={handleDeleteLocalScript}
            pineSnapshots={pineSnapshots}
            setPineSnapshots={setPineSnapshots}
            pineTearsheet={pineTearsheet}
            pineCalmar={pineCalmar}
            pineRegime={pineRegime}
            pineRecovery={pineRecovery}
            pineClustering={pineClustering}
            pineStreak={pineStreak}
            pineSvg={pineSvg}
            pineLatencyHistory={pineLatencyHistory}
            setPineLatencyHistory={setPineLatencyHistory}
            pineLatencySummary={pineLatencySummary}
            pineComplexity={pineComplexity}
            pineDirty={pineDirty}
            pineFreshness={pineFreshness}
            pineOpenAudit={pineOpenAudit}
            pineDiagHealth={pineDiagHealth}
            onToast={onToast}
          />
        )}
      </div>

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
            trends={mtfTrends}
            onApplyToTicket={({ side: nextSide, notional: nextNotional, slPct: nextSl, tpPct: nextTp }) => {
              setSide(nextSide);
              setNotional(nextNotional);
              setQuantity("");
              setUseBracket(true);
              setSlPct(nextSl);
              setTpPct(nextTp);
              setRightPane("order");
            }}
            onRefresh={onRefresh}
            onToast={onToast}
            onClose={() => setQuickAtrOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
