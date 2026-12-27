import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Activity,
  Check,
  Code2,
  Layers,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { nativeIndicatorDescriptors } from "@luxalgo/vela";
import type {
  FeedMode,
  PriceTick,
  Timeframe,
} from "@luxalgo-ai/shared";
import { api } from "../api";
import { summarizeChartAlerts } from "../chartAlertsHelper";
import { computeChartExposureBanner } from "../chartExposureBanner";
import { useI18n } from "../i18n";
import {
  HTF_TIMEFRAMES,
  classifyMtfTrend,
  pricePrecision,
  summarizeMtfConfluence,
  type MtfTrendState,
} from "../mtfAnalysis";
import {
  deleteCustomPineScript,
  loadCustomPineLibrary,
  renameCustomPineScript,
  saveCustomPineLibrary,
  upsertCustomPineScript,
  type CustomPineScript,
} from "../pineLibrary";
import {
  loadPineSnapshots,
  savePineSnapshots,
  upsertPineSnapshot,
  type PineRunSnapshot,
} from "../pineCompare";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../pineTearsheet";
import { computePineCalmar } from "../pineCalmarPill";
import { computePineRegimeDensity } from "../pineRegimeDensity";
import { computePineRecoveryTime } from "../pineRecoveryTime";
import { computePineTradeClustering } from "../pineTradeClustering";
import { computePineWinLossStreak } from "../pineWinLossStreak";
import { analyzePineComplexity } from "../pineComplexity";
import { computePineDirtyState } from "../pineDirtyGuard";
import { evaluatePineSignalFreshness } from "../pineSignalFreshness";
import { auditPineOpenTrades } from "../pineOpenTradeAudit";
import { evaluatePineDiagHealth } from "../pineDiagHealth";
import {
  appendPineLatencySample,
  loadPineLatencyHistory,
  savePineLatencyHistory,
  summarizePineLatency,
  type PineLatencySample,
} from "../pineLatencyHistory";
import { type PineTemplateId } from "../pineTemplates";
import {
  loadRecentSymbols,
  pushRecentSymbol,
  saveRecentSymbols,
  type RecentSymbolEntry,
} from "../recentSymbols";
import {
  countWatchlistByCategory,
  filterAndSortWatchlist,
  type WatchlistCategory,
  type WatchlistRowInput,
  type WatchlistSortMode,
} from "../watchlistFilter";
import type { GlobalAppState } from "../types";
import { VelaChartView } from "./VelaChartView";
import { TerminalToolbar } from "./terminal/TerminalToolbar";
import { OrderTicketPanel } from "./terminal/OrderTicketPanel";
import { PineStudioDrawer } from "./terminal/PineStudioDrawer";

const QuickAtrOrderModal = lazy(() =>
  import("./QuickAtrOrderModal").then((m) => ({ default: m.QuickAtrOrderModal })),
);

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

function resolveDescriptorLabel(title: unknown, fallback: string): string {
  if (typeof title === "string") return title;
  if (title && typeof title === "object" && "fallback" in title && typeof (title as { fallback?: unknown }).fallback === "string") {
    return (title as { fallback: string }).fallback;
  }
  return fallback;
}

export function parsePineErrorLocation(message: string): { line: number; column?: number } | null {
  const atMatch = message.match(/\bat\s+(\d+):(\d+)\b/i);
  if (atMatch) {
    return { line: Number(atMatch[1]), column: Number(atMatch[2]) };
  }
  const lineMatch = message.match(/\bline\s+(\d+)(?:\s*(?:[:,]|col(?:umn)?\s*)\s*(\d+))?/i);
  if (lineMatch) {
    return {
      line: Number(lineMatch[1]),
      ...(lineMatch[2] ? { column: Number(lineMatch[2]) } : {}),
    };
  }
  const parenMatch = message.match(/\((\d+):(\d+)\)/);
  if (parenMatch) {
    return { line: Number(parenMatch[1]), column: Number(parenMatch[2]) };
  }
  return null;
}

interface PineDiagnosticError {
  message: string;
  line?: number;
  column?: number;
  at: string;
}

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
  const { lang, t } = useI18n();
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
  const recordPineLatency = (
    strategyId: string,
    symbol: string,
    timeframe: string,
    durationMs: number | undefined,
    bars: number | undefined,
  ) => {
    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return;
    setPineLatencyHistory((prev) => {
      const next = appendPineLatencySample(prev, {
        strategyId,
        symbol,
        timeframe,
        durationMs,
        bars: bars ?? 0,
      });
      savePineLatencyHistory(next);
      return next;
    });
  };
  const [customScripts, setCustomScripts] = useState<CustomPineScript[]>(() => loadCustomPineLibrary());
  const [pineLibOpen, setPineLibOpen] = useState(false);
  const [pineLibName, setPineLibName] = useState("");
  const [pineLibError, setPineLibError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingTemplateId, setPendingTemplateId] = useState<PineTemplateId | null>(null);
  const [pineSnapshots, setPineSnapshots] = useState<PineRunSnapshot[]>(() => loadPineSnapshots());
  const lastRecordedPineRef = useRef<unknown>(null);
  const pineFileInputRef = useRef<HTMLInputElement | null>(null);
  const pineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pineRunSeqRef = useRef(0);

  const recordPineError = (rawMessage: string) => {
    const loc = parsePineErrorLocation(rawMessage);
    setPineError({
      message: rawMessage,
      ...(loc ? { line: loc.line, ...(loc.column !== undefined ? { column: loc.column } : {}) } : {}),
      at: new Date().toLocaleTimeString([], { hour12: false }),
    });
  };

  const jumpToPineLine = (line: number, column?: number) => {
    const ta = pineTextareaRef.current;
    if (!ta) return;
    const lines = pineCode.split("\n");
    const targetIdx = Math.min(Math.max(0, line - 1), Math.max(0, lines.length - 1));
    let start = 0;
    for (let i = 0; i < targetIdx; i++) {
      start += (lines[i]?.length ?? 0) + 1;
    }
    const lineLen = lines[targetIdx]?.length ?? 0;
    const caret = column && column > 0 ? start + Math.min(column - 1, lineLen) : start;
    ta.focus();
    ta.setSelectionRange(caret, start + lineLen);
    const lineHeight = 17.5;
    ta.scrollTop = Math.max(0, (targetIdx - 3) * lineHeight);
  };
  const [showIndicatorPicker, setShowIndicatorPicker] = useState(false);
  const [indicatorSearch, setIndicatorSearch] = useState("");
  const [indicatorTab, setIndicatorTab] = useState<"all" | "active">("all");
  const [activeNativeIndicators, setActiveNativeIndicators] = useState<string[]>(["volume"]);

  // Re-read Vela's native indicator registry after Vela mounts (and whenever the picker opens)
  // so built-in studies (Volume, VPVR, EMA, SMA, RSI, MACD, BB, etc.) are always populated!
  const availableVelaIndicators = useMemo(() => {
    const raw = nativeIndicatorDescriptors();
    return raw
      .map((d) => ({
        type: d.type,
        title: resolveDescriptorLabel(d.title, d.type),
        shortTitle: resolveDescriptorLabel(d.shortTitle, d.type),
        overlay: d.overlay,
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [showIndicatorPicker, state.market.bars.length]);

  const filteredVelaIndicators = useMemo(() => {
    const q = indicatorSearch.trim().toLowerCase();
    const base =
      indicatorTab === "active"
        ? availableVelaIndicators.filter((ind) => activeNativeIndicators.includes(ind.type))
        : availableVelaIndicators;
    if (!q) return base;
    return base.filter(
      (ind) =>
        ind.title.toLowerCase().includes(q) ||
        ind.shortTitle.toLowerCase().includes(q) ||
        ind.type.toLowerCase().includes(q),
    );
  }, [availableVelaIndicators, indicatorSearch, indicatorTab, activeNativeIndicators]);

  const toggleNativeIndicator = (type: string) => {
    setActiveNativeIndicators((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  };

  const handleImportPineFile = async (file: File | undefined) => {
    if (!file) return;
    const seq = ++pineRunSeqRef.current;
    try {
      const source = await file.text();
      if (seq !== pineRunSeqRef.current) return;
      if (!source.trim()) {
        onToast("warn", "Empty Pine Script file.");
        return;
      }
      const baseId = file.name
        .replace(/\.(pine|txt|pinescript)$/i, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase()
        .slice(0, 60) || "imported-pine";

      setSelectedStrategyId(baseId);
      setPineCode(source);
      setPineBaselineSource(source);
      setRightPane("pine");
      await api.savePineStrategy({ id: baseId, source, enabledForLiveScan: false });
      onToast("ok", `Imported ${file.name} (${(source.length / 1024).toFixed(1)} KB) — running PineTS...`);
      await onRefresh();
      if (seq !== pineRunSeqRef.current) return;

      setPineRunning(true);
      setPineError(null);
      const res = await api.runPine({
        strategyId: baseId,
        source,
        symbol: activeSymbol,
        timeframe: state.market.activeTimeframe,
      });
      if (seq !== pineRunSeqRef.current) return;
      if (!res.ok) {
        const msg = res.error ?? "PineTS execution failed";
        recordPineError(msg);
        onToast("err", msg);
      } else {
        setPineError(null);
        recordPineLatency(
          baseId,
          activeSymbol,
          state.market.activeTimeframe,
          res.result?.durationMs,
          res.result?.barsEvaluated,
        );
        const boxes = res.result?.boxes?.length ?? 0;
        const lines = res.result?.lines?.length ?? 0;
        const labels = res.result?.labels?.length ?? 0;
        onToast(
          "ok",
          `PineTS ran ${baseId} (${res.result?.durationMs ?? 0}ms) · plots=${res.result?.plots.length ?? 0}, boxes=${boxes}, lines=${lines}, labels=${labels}`,
        );
        await onRefresh();
      }
    } catch (e) {
      if (seq !== pineRunSeqRef.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      recordPineError(msg);
      onToast("err", msg);
    } finally {
      if (seq === pineRunSeqRef.current) setPineRunning(false);
    }
  };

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
  const [mtfTrends, setMtfTrends] = useState<MtfTrendState[]>([]);
  const [mtfLoading, setMtfLoading] = useState(false);
  const [mtfError, setMtfError] = useState(false);
  const [quickAtrOpen, setQuickAtrOpen] = useState(false);
  const [recentSymbols, setRecentSymbols] = useState<RecentSymbolEntry[]>(() => loadRecentSymbols());
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [wlCategory, setWlCategory] = useState<WatchlistCategory>("all");
  const [wlSort, setWlSort] = useState<WatchlistSortMode>("default");
  const mtfLoadSeqRef = useRef(0);

  useEffect(() => {
    setRecentSymbols((prev) => {
      const next = pushRecentSymbol(prev, {
        symbol: activeSymbol,
        feedMode: state.market.feedMode,
      });
      saveRecentSymbols(next);
      return next;
    });
  }, [activeSymbol, state.market.feedMode]);

  useEffect(() => {
    onQuickOrderOpenChange?.(quickAtrOpen);
    return () => onQuickOrderOpenChange?.(false);
  }, [quickAtrOpen, onQuickOrderOpenChange]);

  const loadMtfTrends = useCallback(async (symbol: string) => {
    const seq = ++mtfLoadSeqRef.current;
    setMtfLoading(true);
    setMtfError(false);
    try {
      const results = await Promise.all(
        HTF_TIMEFRAMES.map(async (tf) => {
          try {
            const res = await api.getMarketBars(symbol, tf, 120);
            if (!res.ok || !Array.isArray(res.bars)) return null;
            return classifyMtfTrend(tf, res.bars);
          } catch {
            return null;
          }
        }),
      );
      if (seq !== mtfLoadSeqRef.current) return;
      const valid = results.filter((r): r is MtfTrendState => r !== null);
      if (valid.length === 0) {
        setMtfError(true);
        setMtfTrends([]);
      } else {
        setMtfTrends(valid);
      }
    } finally {
      if (seq === mtfLoadSeqRef.current) setMtfLoading(false);
    }
  }, []);

  useEffect(() => {
    // Key strictly on activeSymbol so TF switches (1m -> 5m -> 15m) do not re-fetch all 4 HTFs
    void loadMtfTrends(activeSymbol);
    return () => {
      mtfLoadSeqRef.current++;
    };
  }, [activeSymbol, loadMtfTrends]);

  const mtfConfluence = useMemo(() => summarizeMtfConfluence(mtfTrends), [mtfTrends]);

  useEffect(() => {
    // Invalidate any in-flight Pine run when the active symbol or timeframe changes
    pineRunSeqRef.current++;
    setPineRunning(false);
  }, [activeSymbol, activeTimeframe]);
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

  const handleSaveLocalScript = () => {
    setPineLibError(null);
    const res = upsertCustomPineScript(customScripts, {
      ...(activeLocalScript && pineLibName.trim().toLowerCase() === activeLocalScript.name.trim().toLowerCase()
        ? { id: activeLocalScript.id }
        : {}),
      name: pineLibName,
      source: pineCode,
    });
    if (!res.ok) {
      setPineLibError(t(`term.pineLib.err.${res.reason}`));
      return;
    }
    setCustomScripts(res.scripts);
    saveCustomPineLibrary(res.scripts);
    setSelectedStrategyId(res.saved.id);
    setPineBaselineSource(res.saved.source);
    setPineLibName(res.saved.name);
    onToast("ok", `${t("term.pineLib.savedToast")} ${res.saved.name}`);
  };

  const handleCommitRenameLocal = (id: string) => {
    setPineLibError(null);
    const res = renameCustomPineScript(customScripts, id, renameDraft);
    if (!res.ok) {
      setPineLibError(t(`term.pineLib.err.${res.reason}`));
      return;
    }
    setCustomScripts(res.scripts);
    saveCustomPineLibrary(res.scripts);
    if (selectedStrategyId === id) setPineLibName(res.updated.name);
    setRenamingId(null);
    setRenameDraft("");
    onToast("ok", `${t("term.pineLib.renamedToast")} ${res.updated.name}`);
  };

  const handleDeleteLocalScript = (script: CustomPineScript) => {
    const next = deleteCustomPineScript(customScripts, script.id);
    setCustomScripts(next);
    saveCustomPineLibrary(next);
    setPineLibError(null);
    if (renamingId === script.id) {
      setRenamingId(null);
      setRenameDraft("");
    }
    if (selectedStrategyId === script.id) {
      const fallback = state.pine.strategies[0];
      if (fallback) {
        setSelectedStrategyId(fallback.id);
        setPineCode(fallback.source);
        setPineBaselineSource(fallback.source);
      }
      setPineLibName("");
    }
    onToast("ok", `${t("term.pineLib.deletedToast")} ${script.name}`);
  };

  const handleRunPine = async () => {
    const seq = ++pineRunSeqRef.current;
    const reqSymbol = activeSymbol;
    const reqTf = activeTimeframe;
    setPineRunning(true);
    setPineError(null);
    try {
      const res = await api.runPine({
        strategyId: selectedStrategyId,
        source: pineCode,
        symbol: reqSymbol,
        timeframe: reqTf,
      });
      if (seq !== pineRunSeqRef.current) return;
      if (!res.ok) {
        const msg = res.error ?? "PineTS execution failed";
        recordPineError(msg);
        onToast("err", msg);
      } else {
        setPineError(null);
        recordPineLatency(
          selectedStrategyId,
          reqSymbol,
          reqTf,
          res.result?.durationMs,
          res.result?.barsEvaluated,
        );
        const boxes = res.result?.boxes?.length ?? 0;
        const lines = res.result?.lines?.length ?? 0;
        const labels = res.result?.labels?.length ?? 0;
        const drawSummary = boxes + lines + labels > 0 ? ` · boxes=${boxes}, lines=${lines}, labels=${labels}` : "";
        onToast(
          "ok",
          `PineTS ran ${res.result?.barsEvaluated ?? 0} bars in ${res.result?.durationMs ?? 0}ms (${res.result?.trades.length ?? 0} trades${drawSummary})`,
        );
        await onRefresh();
      }
    } catch (e) {
      if (seq !== pineRunSeqRef.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      recordPineError(msg);
      onToast("err", msg);
    } finally {
      if (seq === pineRunSeqRef.current) setPineRunning(false);
    }
  };

  const handleSavePine = async () => {
    try {
      await api.savePineStrategy({ id: selectedStrategyId, source: pineCode, enabledForLiveScan: true });
      onToast("ok", `Saved ${selectedStrategyId}.pine and enabled for live scan`);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggleScanner = async () => {
    const next = !state.pine.liveScannerEnabled;
    await api.setPineScanner(next);
    onToast("ok", `PineTS Live Scanner ${next ? "ENABLED" : "PAUSED"}`);
    await onRefresh();
  };

  const handleTriggerPineSignal = async (action: "buy" | "sell") => {
    try {
      const res = await api.triggerPineSignal({
        action,
        symbol: activeSymbol,
        strategyId: selectedStrategyId,
      });
      onToast(
        res.outcome.status === "executed" ? "ok" : "warn",
        `Signal -> ${res.outcome.status}: ${res.outcome.detail}`,
      );
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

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

  const pineStats = state.pine.lastResult?.strategy;
  const pineComplexity = useMemo(() => analyzePineComplexity(pineCode), [pineCode]);
  const pineDirty = useMemo(
    () => computePineDirtyState(pineBaselineSource, pineCode),
    [pineBaselineSource, pineCode],
  );
  const pineLatencySummary = useMemo(() => summarizePineLatency(pineLatencyHistory), [pineLatencyHistory]);
  const pineFreshness = useMemo(
    () =>
      evaluatePineSignalFreshness(
        state.pine.lastResult,
        latestTick?.time ?? Date.now(),
      ),
    [state.pine.lastResult, latestTick?.time],
  );
  const pineOpenAudit = useMemo(() => {
    const res = state.pine.lastResult;
    const symMatch =
      !!res && res.symbol.toUpperCase() === activeSymbol.toUpperCase();
    return auditPineOpenTrades(
      res?.trades,
      symMatch ? latestTick?.price ?? null : null,
      latestTick?.time ?? Date.now(),
    );
  }, [state.pine.lastResult, activeSymbol, latestTick?.price, latestTick?.time]);
  const pineDiagHealth = useMemo(
    () => evaluatePineDiagHealth(state.pine.lastResult),
    [state.pine.lastResult],
  );
  const pineTearsheet = useMemo(() => buildPineBacktestTearsheet(state.pine.lastResult), [state.pine.lastResult]);
  const pineCalmar = useMemo(() => computePineCalmar(pineTearsheet), [pineTearsheet]);
  const pineRecovery = useMemo(
    () => computePineRecoveryTime(pineTearsheet?.equityPoints),
    [pineTearsheet],
  );
  const pineClustering = useMemo(() => {
    const res = state.pine.lastResult;
    const matchBars =
      !!res &&
      res.symbol.toUpperCase() === activeSymbol.toUpperCase() &&
      res.timeframe === state.market.activeTimeframe
        ? state.market.bars
        : [];
    return computePineTradeClustering({
      trades: res?.trades,
      bars: matchBars,
      timeframe: res?.timeframe ?? state.market.activeTimeframe,
    });
  }, [
    state.pine.lastResult,
    state.market.bars,
    state.market.activeTimeframe,
    activeSymbol,
  ]);
  const pineStreak = useMemo(
    () => computePineWinLossStreak(state.pine.lastResult?.trades),
    [state.pine.lastResult],
  );
  const pineRegime = useMemo(() => {
    const res = state.pine.lastResult;
    const matchBars =
      !!res &&
      res.symbol.toUpperCase() === activeSymbol.toUpperCase() &&
      res.timeframe === state.market.activeTimeframe
        ? state.market.bars
        : [];
    return computePineRegimeDensity({
      bars: matchBars,
      barsEvaluated: res?.barsEvaluated ?? 0,
      closedTrades: pineTearsheet?.closedTrades ?? 0,
      openTrades: pineTearsheet?.openTrades ?? 0,
    });
  }, [
    state.pine.lastResult,
    state.market.activeTimeframe,
    state.market.bars,
    activeSymbol,
    pineTearsheet,
  ]);
  const pineSvg = useMemo(
    () => (pineTearsheet ? buildEquitySvgGeometry(pineTearsheet.equityPoints, 280, 64) : null),
    [pineTearsheet],
  );
  useEffect(() => {
    const rawRes = state.pine.lastResult;
    if (!rawRes || !pineTearsheet || lastRecordedPineRef.current === rawRes) return;
    lastRecordedPineRef.current = rawRes;
    const builtIn = state.pine.strategies.find((s) => s.id === selectedStrategyId);
    const local = customScripts.find((c) => c.id === selectedStrategyId);
    const strategyName = (builtIn?.name ?? local?.name ?? selectedStrategyId ?? "Pine").slice(0, 48);
    const snap: PineRunSnapshot = {
      id: `pine-${Date.now()}`,
      at: new Date().toISOString(),
      strategyName,
      symbol: rawRes.symbol || activeSymbol,
      timeframe: rawRes.timeframe || state.market.activeTimeframe,
      netProfit: pineTearsheet.netProfit,
      returnPct: pineTearsheet.returnPct,
      profitFactor: pineTearsheet.profitFactor,
      profitFactorInfinite: pineTearsheet.profitFactorInfinite,
      maxDrawdownPct: pineTearsheet.maxDrawdownPct,
      closedTrades: pineTearsheet.closedTrades,
      winRatePct: pineTearsheet.winRatePct,
    };
    setPineSnapshots((prev) => {
      const next = upsertPineSnapshot(prev, snap);
      savePineSnapshots(next);
      return next;
    });
  }, [
    state.pine.lastResult,
    pineTearsheet,
    state.pine.strategies,
    customScripts,
    selectedStrategyId,
    activeSymbol,
    state.market.activeTimeframe,
  ]);
  const activePositions = state.execution.positions;
  const chartExposure = useMemo(
    () => computeChartExposureBanner(activePositions, activeSymbol, livePrice),
    [activePositions, activeSymbol, livePrice],
  );
  const openOrders = state.execution.openOrders;
  const chartAlerts = useMemo(
    () => summarizeChartAlerts(state.alerts ?? [], activeSymbol, livePrice),
    [state.alerts, activeSymbol, livePrice],
  );
  const watchlistRows = useMemo<WatchlistRowInput[]>(() => {
    const tickMap = new Map<string, { price: number; change24hPct: number; high: number; low: number }>();
    for (const tk of state.market.ticks) {
      tickMap.set(tk.symbol.trim().toUpperCase(), {
        price: tk.price,
        change24hPct: tk.change24hPct,
        high: tk.bar.high,
        low: tk.bar.low,
      });
    }
    const pinnedSet = new Set(
      recentSymbols.filter((r) => r.pinned).map((r) => r.symbol.trim().toUpperCase()),
    );
    const merged = new Map<string, WatchlistRowInput>();
    for (const sym of state.market.symbols) {
      const key = sym.symbol.trim().toUpperCase();
      const tk = tickMap.get(key);
      merged.set(key, {
        symbol: sym.symbol,
        assetClass: sym.assetClass,
        feedMode: sym.feedMode,
        exchange: sym.exchange,
        name: sym.name,
        price: tk?.price ?? sym.basePrice,
        change24hPct: tk?.change24hPct ?? null,
        high: tk?.high ?? null,
        low: tk?.low ?? null,
        pinned: pinnedSet.has(key),
      });
    }
    for (const rec of recentSymbols) {
      const key = rec.symbol.trim().toUpperCase();
      if (!merged.has(key)) {
        const tk = tickMap.get(key);
        merged.set(key, {
          symbol: rec.symbol,
          feedMode: rec.feedMode,
          price: tk?.price ?? null,
          change24hPct: tk?.change24hPct ?? null,
          high: tk?.high ?? null,
          low: tk?.low ?? null,
          pinned: Boolean(rec.pinned),
        });
      }
    }
    return Array.from(merged.values());
  }, [state.market.symbols, state.market.ticks, recentSymbols]);
  const wlCounts = useMemo(() => countWatchlistByCategory(watchlistRows), [watchlistRows]);
  const wlFiltered = useMemo(
    () => filterAndSortWatchlist(watchlistRows, wlCategory, wlSort),
    [watchlistRows, wlCategory, wlSort],
  );
  const [clearingSymAlerts, setClearingSymAlerts] = useState(false);

  const handleClearChartTriggered = async () => {
    if (chartAlerts.triggeredAlerts.length === 0 || clearingSymAlerts) return;
    setClearingSymAlerts(true);
    let okCount = 0;
    let errCount = 0;
    for (const al of chartAlerts.triggeredAlerts) {
      try {
        await api.deleteAlert(al.id);
        okCount += 1;
      } catch {
        errCount += 1;
      }
    }
    setClearingSymAlerts(false);
    if (errCount > 0) {
      onToast("err", `${t("alert.chart.clearErr")} (${okCount}/${chartAlerts.triggeredAlerts.length})`);
    } else {
      onToast("ok", `${t("alert.chart.clearedToast")} (${okCount})`);
    }
    await onRefresh();
  };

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
            <div className="absolute left-4 top-3 z-30 flex max-h-[78%] w-80 flex-col rounded-xl border border-cyan-500/35 bg-[#0c111b]/95 shadow-2xl backdrop-blur">
              <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                  <Layers className="h-3.5 w-3.5" />
                  Vela Indicator Library ({availableVelaIndicators.length})
                </div>
                <button
                  onClick={() => setShowIndicatorPicker(false)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-1.5 border-b border-slate-800 p-2">
                <div className="flex items-center gap-1.5 rounded border border-slate-700 bg-[#080b12] px-2 py-1">
                  <Search className="h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={indicatorSearch}
                    onChange={(e) => setIndicatorSearch(e.target.value)}
                    placeholder="Search RSI, MACD, Supertrend, VWAP, VPVR..."
                    className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setIndicatorTab("active")}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      indicatorTab === "active"
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                        : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    On Chart ({activeNativeIndicators.length})
                  </button>
                  <button
                    onClick={() => setIndicatorTab("all")}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      indicatorTab === "all"
                        ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                        : "bg-slate-800/70 text-slate-400 hover:bg-slate-800"
                    }`}
                  >
                    All ({availableVelaIndicators.length})
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-1.5">
                {filteredVelaIndicators.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500">
                    {indicatorTab === "active" ? "No active indicators on chart" : "No matching indicators"}
                  </div>
                ) : (
                  filteredVelaIndicators.map((ind) => {
                    const active = activeNativeIndicators.includes(ind.type);
                    return (
                      <button
                        key={ind.type}
                        onClick={() => toggleNativeIndicator(ind.type)}
                        className={`mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                          active
                            ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-500/40"
                            : "text-slate-300 hover:bg-slate-800/80"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate font-medium">{ind.title}</div>
                          <div className="text-[10px] text-slate-500">
                            {ind.overlay ? "Overlay" : "Sub-Pane"} · {ind.type}
                          </div>
                        </div>
                        {active ? (
                          indicatorTab === "active" ? (
                            <span className="flex shrink-0 items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                              <X className="h-3 w-3" /> Off
                            </span>
                          ) : (
                            <Check className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                          )
                        ) : (
                          <span className="shrink-0 text-[10px] text-slate-500">+ Add</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Dock: Live Positions & Working Brackets */}
        <div className="h-44 shrink-0 overflow-y-auto border-t border-slate-800/80 bg-[#0b0e15] px-3 py-2">
          <div className="mb-1.5 flex items-center justify-between">
            <div className="flex items-center gap-3 text-xs font-medium text-slate-300">
              <span>{t("term.livePositions")} ({activePositions.length})</span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-400">{t("term.workingOrders")} ({openOrders.length})</span>
            </div>
            {(activePositions.length > 0 || openOrders.length > 0) && (
              <button
                onClick={async () => {
                  await api.flattenAll();
                  onToast("warn", "Flattened all positions & canceled open orders");
                  await onRefresh();
                }}
                className="flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/25"
              >
                <XCircle className="h-3 w-3" /> {t("term.flattenAll")}
              </button>
            )}
          </div>

          {activePositions.length === 0 && openOrders.length === 0 ? (
            <div className="flex h-24 items-center justify-center rounded border border-dashed border-slate-800 text-xs text-slate-500">
              {t("term.noPositions")}
            </div>
          ) : (
            <div className="space-y-1.5">
              {activePositions.map((pos) => (
                <div
                  key={pos.symbol}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/90 bg-[#101521] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        pos.quantity > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {pos.quantity > 0 ? "LONG" : "SHORT"}
                    </span>
                    <span className="font-semibold text-slate-100">{pos.symbol}</span>
                    <span className="whitespace-nowrap text-slate-400">Qty {Math.abs(pos.quantity)}</span>
                    <span className="whitespace-nowrap text-slate-400">Avg ${pos.averageEntryPrice.toFixed(2)}</span>
                    <span className="whitespace-nowrap text-slate-300">Mark ${pos.currentPrice.toFixed(2)}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className={pos.unrealizedPnl >= 0 ? "whitespace-nowrap font-semibold text-emerald-400" : "whitespace-nowrap font-semibold text-rose-400"}>
                      {pos.unrealizedPnl >= 0 ? "+" : ""}${pos.unrealizedPnl.toFixed(2)} ({pos.unrealizedPnlPct}%)
                    </span>
                    <button
                      onClick={() => void handleCloseSymbol(pos.symbol)}
                      className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-rose-600/80"
                    >
                      {t("term.close")}
                    </button>
                  </div>
                </div>
              ))}

              {openOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/60 bg-[#0e121c] px-2.5 py-1 font-mono text-[11px] tabular-nums text-slate-300"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">
                      {ord.clientOrderId?.endsWith(":tp")
                        ? "OCO TP"
                        : ord.clientOrderId?.endsWith(":sl")
                          ? "OCO SL"
                          : ord.type}
                    </span>
                    <span>{ord.side.toUpperCase()}</span>
                    <span className="font-semibold text-slate-100">{ord.symbol}</span>
                    <span className="text-slate-400">
                      Qty {ord.quantity !== undefined ? Number(ord.quantity.toFixed(6)) : "—"}
                    </span>
                    <span className="text-slate-300">
                      @ ${(ord.limitPrice ?? ord.stopPrice ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <button
                    onClick={async () => {
                      await api.cancelOrder(ord.id);
                      onToast("warn", `Canceled ${ord.symbol} order`);
                      await onRefresh();
                    }}
                    className="text-slate-400 hover:text-rose-400"
                  >
                    {t("term.cancel")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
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
