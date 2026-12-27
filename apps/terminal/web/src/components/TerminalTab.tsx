import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  BookMarked,
  Calculator,
  Check,
  CheckCircle2,
  Code2,
  FolderUp,
  Layers,
  Pencil,
  Play,
  Radio,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from "lucide-react";
import { nativeIndicatorDescriptors } from "@luxalgo/vela";
import type { FeedMode, PriceTick, Timeframe } from "@luxalgo-ai/shared";
import { api } from "../api";
import { formatDistancePct, summarizeChartAlerts } from "../chartAlertsHelper";
import { computeChartExposureBanner } from "../chartExposureBanner";
import { evaluateCombinedExposure } from "../exposureGuard";
import { useI18n } from "../i18n";
import {
  HTF_TIMEFRAMES,
  classifyMtfTrend,
  pricePrecision,
  summarizeMtfConfluence,
  type MtfTrendState,
} from "../mtfAnalysis";
import {
  RISK_SIZE_PRESETS,
  computeNotionalFromRiskPct,
  computeOrderTicketPreview,
} from "../orderPreview";
import {
  deleteCustomPineScript,
  loadCustomPineLibrary,
  renameCustomPineScript,
  saveCustomPineLibrary,
  upsertCustomPineScript,
  utf8ByteLength,
  type CustomPineScript,
} from "../pineLibrary";
import {
  computePineSnapshotDelta,
  loadPineSnapshots,
  removePineSnapshot,
  savePineSnapshots,
  upsertPineSnapshot,
  type PineRunSnapshot,
} from "../pineCompare";
import {
  computePineCompareDelta,
  formatDeltaPf,
  formatDeltaPp,
  formatDeltaUsd,
} from "../pineCompareDelta";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../pineTearsheet";
import { computePineCalmar, formatCalmarValue } from "../pineCalmarPill";
import {
  computePineRegimeDensity,
  formatRegimePct,
  formatTradesPer100,
} from "../pineRegimeDensity";
import { computePineRecoveryTime } from "../pineRecoveryTime";
import { computePineTradeClustering } from "../pineTradeClustering";
import { computePineWinLossStreak } from "../pineWinLossStreak";
import { analyzePineComplexity, formatByteSize } from "../pineComplexity";
import { computePineDirtyState, formatPineDirtyDelta } from "../pineDirtyGuard";
import { evaluatePineSignalFreshness, formatSignalAge } from "../pineSignalFreshness";
import { auditPineOpenTrades } from "../pineOpenTradeAudit";
import {
  evaluatePineDiagHealth,
  PINE_DRAW_HEAVY_BUDGET,
} from "../pineDiagHealth";
import {
  appendPineLatencySample,
  formatLatencyMs,
  loadPineLatencyHistory,
  savePineLatencyHistory,
  summarizePineLatency,
  type PineLatencySample,
} from "../pineLatencyHistory";
import {
  getPineTemplateById,
  needsTemplateOverwriteConfirm,
  PINE_STARTER_TEMPLATES,
  type PineTemplateId,
} from "../pineTemplates";
import {
  inferFeedMode,
  loadRecentSymbols,
  pushRecentSymbol,
  saveRecentSymbols,
  shortSymbolLabel,
  togglePinRecentSymbol,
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
        {/* Chart Toolbar */}
        <div className="flex items-center justify-between gap-2 overflow-hidden border-b border-slate-800/80 bg-[#0c1018] px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                onClick={() => void onSelectTimeframe(tf)}
                className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 font-mono text-xs transition ${
                  state.market.activeTimeframe === tf
                    ? "bg-emerald-500/20 font-semibold text-emerald-300 ring-1 ring-emerald-500/40"
                    : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`}
              >
                {tf}
              </button>
            ))}

            <div className="mx-1 h-4 w-px shrink-0 bg-slate-800" />
            <button
              onClick={() => setShowIndicatorPicker((v) => !v)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-0.5 text-xs font-medium transition ${
                showIndicatorPicker || activeNativeIndicators.length > 0
                  ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40"
                  : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>
                {lang === "th" ? "อินดิเคเตอร์" : "Indicators"} ({activeNativeIndicators.length})
              </span>
            </button>
            <button
              onClick={onOpenAlerts}
              title={`${t("alert.toolbarTooltip")} (${activeSymbol}: ${chartAlerts.active} active, ${chartAlerts.triggered} triggered${chartAlerts.nearestDistancePct !== null ? ` · ${t("alert.chart.nearestPrefix")} ${formatDistancePct(chartAlerts.nearestDistancePct)}` : ""})`}
              className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium transition ${
                chartAlerts.triggered > 0
                  ? "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/40"
                  : chartAlerts.active > 0
                    ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                    : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              <Bell className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">{t("alert.toolbarLabel")}</span>
              {chartAlerts.active > 0 && (
                <span className="font-mono text-[10px] font-semibold">{chartAlerts.active}</span>
              )}
              {chartAlerts.nearestDistancePct !== null && (
                <span className="hidden font-mono text-[10px] opacity-85 xl:inline">
                  {chartAlerts.nearestCondition === "below" ? "▼" : "▲"}
                  {formatDistancePct(chartAlerts.nearestDistancePct)}
                </span>
              )}
            </button>
            {chartAlerts.triggered > 0 && (
              <button
                type="button"
                disabled={clearingSymAlerts}
                onClick={() => void handleClearChartTriggered()}
                title={t("alert.chart.clearedToast")}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/25 disabled:opacity-50"
              >
                {t("alert.chart.clearTrig")} ({chartAlerts.triggered})
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3 text-xs">
            {state.pine.lastResult && (
              <span className="hidden items-center gap-1.5 whitespace-nowrap font-mono text-[11px] text-slate-400 xl:flex">
                <Code2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                {state.pine.lastResult.strategyId}
                <span className="text-slate-600">|</span>
                <span className={(pineStats?.netProfit ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}>
                  {t("term.simPnl")} ${(pineStats?.netProfit ?? 0).toLocaleString()}
                </span>
              </span>
            )}
            <button
              onClick={() => void handleToggleScanner()}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 font-mono text-[11px] transition ${
                state.pine.liveScannerEnabled
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                  : "bg-slate-800 text-slate-400"
              }`}
            >
              <Radio className="h-3 w-3 shrink-0" />
              {state.pine.liveScannerEnabled ? t("term.scannerOn") : t("term.scannerOff")}
            </button>
          </div>
        </div>

        {/* MTF HTF Trend Confluence Strip & Quick ATR Order Trigger */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-slate-800/70 bg-[#0a0e15] px-3 py-1">
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="shrink-0 whitespace-nowrap font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {t("term.mtf.label")}
            </span>
            {HTF_TIMEFRAMES.map((tf) => {
              const trend = mtfTrends.find((item) => item.timeframe === tf);
              const dir = trend?.direction ?? "neutral";
              const isSelected = activeTimeframe === tf;
              const pillColor =
                dir === "bull"
                  ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/35"
                  : dir === "bear"
                    ? "bg-rose-500/15 text-rose-300 ring-rose-500/35"
                    : "bg-slate-800/80 text-slate-400 ring-slate-700/80";
              const arrow = dir === "bull" ? "▲" : dir === "bear" ? "▼" : "•";
              const spreadText =
                trend && Math.abs(trend.emaSpreadPct) >= 0.01
                  ? `${trend.emaSpreadPct >= 0 ? "+" : ""}${trend.emaSpreadPct.toFixed(2)}%`
                  : "";
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => void onSelectTimeframe(tf)}
                  title={`${tf} EMA 20/50 ${spreadText}`}
                  className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10.5px] ring-1 transition hover:brightness-110 ${pillColor} ${
                    isSelected ? "ring-2 ring-cyan-400/80" : ""
                  }`}
                >
                  <span className="font-semibold">{tf}</span>
                  <span className="text-[9px]">{arrow}</span>
                  {spreadText && <span className="hidden text-[9.5px] opacity-80 xl:inline">{spreadText}</span>}
                </button>
              );
            })}
            {mtfError && (
              <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-amber-400">
                {t("term.mtf.unavailable")}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {mtfTrends.length > 0 && (
              <span
                className={`hidden shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ring-1 sm:inline ${
                  mtfConfluence === "bull"
                    ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/35"
                    : mtfConfluence === "bear"
                      ? "bg-rose-500/15 text-rose-300 ring-rose-500/35"
                      : "bg-slate-800/80 text-slate-300 ring-slate-700"
                }`}
              >
                {mtfConfluence === "bull"
                  ? t("term.mtf.bull")
                  : mtfConfluence === "bear"
                    ? t("term.mtf.bear")
                    : t("term.mtf.mixed")}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadMtfTrends(activeSymbol)}
              disabled={mtfLoading}
              title={t("term.mtf.refresh")}
              aria-label={t("term.mtf.refresh")}
              className="flex shrink-0 items-center justify-center rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${mtfLoading ? "animate-spin text-cyan-400" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => setQuickAtrOpen(true)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-cyan-500/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-cyan-300 ring-1 ring-cyan-500/40 transition hover:bg-cyan-500/25"
            >
              <Calculator className="h-3 w-3 shrink-0" />
              <span>{t("term.atr.trigger")}</span>
            </button>
          </div>
        </div>

        {/* Recent / Pinned Symbols Quick-Switch Strip (localStorage, up to 6) */}
        {recentSymbols.length > 0 && onSelectSymbol && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-800/60 bg-[#080b12] px-3 py-1">
            <span className="shrink-0 whitespace-nowrap font-mono text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
              {t("term.recent.label")}
            </span>
            {recentSymbols.map((entry) => {
              const isCurrent = entry.symbol.toUpperCase() === activeSymbol.toUpperCase();
              return (
                <div
                  key={entry.symbol}
                  className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] ring-1 transition ${
                    isCurrent
                      ? "bg-cyan-500/20 font-semibold text-cyan-200 ring-cyan-500/50"
                      : "bg-slate-900/90 text-slate-300 ring-slate-800 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void onSelectSymbol(entry.symbol, entry.feedMode)}
                    className="whitespace-nowrap"
                    title={entry.symbol}
                  >
                    {shortSymbolLabel(entry.symbol)}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecentSymbols((prev) => {
                        const next = togglePinRecentSymbol(prev, entry.symbol);
                        saveRecentSymbols(next);
                        return next;
                      });
                    }}
                    title={entry.pinned ? t("term.recent.unpin") : t("term.recent.pin")}
                    aria-label={entry.pinned ? t("term.recent.unpin") : t("term.recent.pin")}
                    className={`rounded transition ${
                      entry.pinned ? "text-amber-400" : "text-slate-600 hover:text-slate-300"
                    }`}
                  >
                    <Star className="h-2.5 w-2.5" fill={entry.pinned ? "currentColor" : "none"} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => setWatchlistOpen((v) => !v)}
              className={`ml-auto shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold transition ${
                watchlistOpen
                  ? "border-cyan-500/60 bg-cyan-500/20 text-cyan-200"
                  : "border-slate-700/80 bg-slate-900/90 text-slate-400 hover:border-slate-600 hover:text-slate-200"
              }`}
            >
              {t("term.wl.toggle")} ({wlCounts.all})
            </button>
          </div>
        )}

        {/* Collapsible Watchlist Category Pills, Mover Sort & Range-Position Strip */}
        {watchlistOpen && onSelectSymbol && (
          <div className="space-y-1.5 border-b border-slate-800/70 bg-[#070a10] px-3 py-1.5 font-mono text-[10px] tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                {(["all", "crypto", "fx", "metals", "us"] as const).map((cat) => {
                  const active = wlCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setWlCategory(cat)}
                      className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                        active
                          ? "border-cyan-500/60 bg-cyan-500/20 font-bold text-cyan-200"
                          : "border-slate-800 bg-slate-900/90 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {t(`term.wl.${cat}`)} ({wlCounts[cat]})
                    </button>
                  );
                })}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    { key: "default", labelKey: "term.wl.sortDefault" },
                    { key: "gainers", labelKey: "term.wl.sortGainers" },
                    { key: "losers", labelKey: "term.wl.sortLosers" },
                  ] as const
                ).map((s) => {
                  const active = wlSort === s.key;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => setWlSort(s.key)}
                      className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] transition ${
                        active
                          ? "border-amber-500/60 bg-amber-500/20 font-bold text-amber-200"
                          : "border-slate-800 bg-slate-900/90 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {t(s.labelKey)}
                    </button>
                  );
                })}
              </div>
            </div>
            {wlFiltered.length === 0 ? (
              <div className="py-1 text-center text-[10px] text-slate-500">{t("term.wl.empty")}</div>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {wlFiltered.slice(0, 20).map((row) => {
                  const isCurrent = row.symbol.toUpperCase() === activeSymbol.toUpperCase();
                  const chg = row.change24hPct;
                  const chgColor =
                    chg === null ? "text-slate-500" : chg >= 0 ? "text-emerald-400" : "text-rose-400";
                  const mode = (row.feedMode as FeedMode | undefined) ?? inferFeedMode(row.symbol, state.market.feedMode);
                  return (
                    <button
                      key={row.symbol}
                      type="button"
                      onClick={() => void onSelectSymbol(row.symbol, mode)}
                      className={`flex min-w-[96px] shrink-0 flex-col gap-0.5 rounded border px-2 py-1 text-left transition ${
                        isCurrent
                          ? "border-cyan-500/60 bg-cyan-950/30"
                          : "border-slate-800 bg-slate-900/80 hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[10px] font-bold text-slate-100">
                          {shortSymbolLabel(row.symbol)}
                        </span>
                        <span className={`text-[9.5px] font-semibold ${chgColor}`}>
                          {chg === null ? "—" : `${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%`}
                        </span>
                      </div>
                      <div className="relative h-1 w-full overflow-hidden rounded-full bg-slate-800">
                        {row.rangePosPct !== null && (
                          <div
                            className={`h-full rounded-full ${chg !== null && chg < 0 ? "bg-rose-400" : "bg-emerald-400"}`}
                            style={{ width: `${Math.max(6, row.rangePosPct)}%` }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Active-Symbol Net Exposure & Break-Even Banner */}
        {chartExposure && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0b1019] px-3 py-1 font-mono text-[10.5px] tabular-nums">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span
                className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                  chartExposure.direction === "long"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : chartExposure.direction === "short"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-amber-500/20 text-amber-300"
                }`}
              >
                {chartExposure.direction === "long"
                  ? t("term.exp.long")
                  : chartExposure.direction === "short"
                    ? t("term.exp.short")
                    : t("term.exp.hedged")}{" "}
                {chartExposure.direction === "hedged"
                  ? chartExposure.grossQty.toFixed(4).replace(/\.?0+$/, "")
                  : chartExposure.absNetQty.toFixed(4).replace(/\.?0+$/, "")}
              </span>
              <span className="shrink-0 whitespace-nowrap text-slate-400">
                {chartExposure.positionCount} {t("term.exp.pos")}
              </span>
              <span className="shrink-0 whitespace-nowrap text-slate-300">
                {t("term.exp.avg")} {chartExposure.formattedEntry}
              </span>
              {chartExposure.formattedBreakEven !== null && (
                <span
                  className={`shrink-0 whitespace-nowrap font-semibold ${
                    chartExposure.isAboveBreakEven ? "text-emerald-300" : "text-amber-300"
                  }`}
                >
                  {t("term.exp.be")} {chartExposure.formattedBreakEven}
                  {chartExposure.distanceToBePct !== null &&
                    ` (${chartExposure.distanceToBePct >= 0 ? "+" : ""}${chartExposure.distanceToBePct.toFixed(2)}%)`}
                </span>
              )}
            </div>
            <span
              className={`shrink-0 whitespace-nowrap font-bold ${
                chartExposure.totalUnrealizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {chartExposure.formattedPnl}
            </span>
          </div>
        )}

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
                  className="flex items-center justify-between rounded border border-slate-800/90 bg-[#101521] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        pos.quantity > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {pos.quantity > 0 ? "LONG" : "SHORT"}
                    </span>
                    <span className="font-semibold text-slate-100">{pos.symbol}</span>
                    <span className="text-slate-400">Qty {Math.abs(pos.quantity)}</span>
                    <span className="text-slate-400">Avg ${pos.averageEntryPrice.toFixed(2)}</span>
                    <span className="text-slate-300">Mark ${pos.currentPrice.toFixed(2)}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={pos.unrealizedPnl >= 0 ? "font-semibold text-emerald-400" : "font-semibold text-rose-400"}>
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
                  className="flex items-center justify-between rounded border border-slate-800/60 bg-[#0e121c] px-2.5 py-1 font-mono text-[11px] tabular-nums text-slate-300"
                >
                  <div className="flex items-center gap-2">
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
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
            <div className="flex items-center justify-between rounded-md border border-slate-800 bg-[#101522] px-3 py-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">{t("term.activeSymbol")}</div>
                <div className="font-mono text-sm font-bold text-slate-100">{activeSymbol}</div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-[10px] text-slate-400">{t("term.liveMark")}</div>
                <div className="text-sm font-bold text-emerald-400">${livePrice.toFixed(2)}</div>
              </div>
            </div>

            {/* Buy / Sell Segmented Toggle */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setSide("buy")}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 font-semibold transition ${
                  side === "buy"
                    ? "bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30"
                    : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" /> {t("term.buyLong")}
              </button>
              <button
                onClick={() => setSide("sell")}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 font-semibold transition ${
                  side === "sell"
                    ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30"
                    : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                }`}
              >
                <TrendingDown className="h-3.5 w-3.5" /> {t("term.sellShort")}
              </button>
            </div>

            {/* Order Type */}
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">{t("term.orderType")}</label>
              <div className="grid grid-cols-4 gap-1">
                {(["market", "limit", "stop", "trailing_stop"] as const).map((ot) => (
                  <button
                    key={ot}
                    onClick={() => setOrderType(ot)}
                    className={`rounded py-1 font-mono text-[10px] uppercase transition ${
                      orderType === ot
                        ? "bg-slate-700 font-semibold text-white ring-1 ring-slate-500"
                        : "bg-slate-900 text-slate-400 hover:bg-slate-800"
                    }`}
                  >
                    {ot === "trailing_stop" ? "Trail" : ot}
                  </button>
                ))}
              </div>
            </div>

            {/* Sizing */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.notional")}</label>
                <input
                  type="number"
                  value={notional}
                  onChange={(e) => {
                    setNotional(e.target.value);
                    setQuantity("");
                  }}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.exactQty")}</label>
                <input
                  type="number"
                  placeholder="auto"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Size-by-Risk (0.5% / 1% / 2%) Quick Calculator */}
            {(() => {
              const parsedSl = useBracket ? Number(slPct.replace(/,/g, "")) : 0;
              const cap = !state.execution.guardrails.unlimitedPositionSize
                ? state.execution.guardrails.maxPositionSize?.notional
                : undefined;
              const equity = state.execution.equity.equity;
              const slReady = Number.isFinite(parsedSl) && parsedSl > 0;
              return (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {t("term.riskSize.label")}
                    {!slReady ? ` (${t("term.riskSize.needSl")})` : ":"}
                  </span>
                  <div className="flex items-center gap-1">
                    {RISK_SIZE_PRESETS.map((pct) => {
                      const sized = computeNotionalFromRiskPct(equity, pct, parsedSl, cap);
                      const isActive = slReady && sized.valid && Number(notional) === sized.notionalUsd && !quantity.trim();
                      return (
                        <button
                          key={pct}
                          type="button"
                          disabled={!slReady || !sized.valid}
                          title={
                            sized.valid
                              ? `$${sized.notionalUsd.toLocaleString()} (risk $${Math.round(sized.riskBudgetUsd).toLocaleString()}${sized.cappedByGuardrail || sized.cappedByEquity ? ` · ${t("term.riskSize.capped")}` : ""})`
                              : t("term.riskSize.needSl")
                          }
                          onClick={() => {
                            if (!sized.valid) return;
                            setNotional(String(sized.notionalUsd));
                            setQuantity("");
                            const suffix = sized.cappedByGuardrail || sized.cappedByEquity ? ` (${t("term.riskSize.capped")})` : "";
                            onToast("ok", `${t("term.riskSize.applied")} $${sized.notionalUsd.toLocaleString()} (${pct}% risk${suffix})`);
                          }}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                            isActive
                              ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200"
                              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {orderType === "limit" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.limitPrice")}</label>
                <input
                  type="number"
                  placeholder={livePrice.toFixed(2)}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {orderType === "stop" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.stopPrice")}</label>
                <input
                  type="number"
                  placeholder={livePrice.toFixed(2)}
                  value={stopPrice}
                  onChange={(e) => setStopPrice(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {orderType === "trailing_stop" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">{t("term.trailDist")}</label>
                <input
                  type="number"
                  step="0.1"
                  value={trailPercent}
                  onChange={(e) => setTrailPercent(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {/* OCO Bracket TP/SL */}
            <div className="rounded-md border border-slate-800 bg-[#101522] p-2.5">
              <label className="flex cursor-pointer items-center justify-between text-[11px] font-medium text-slate-200">
                <span>{t("term.attachBracket")}</span>
                <input
                  type="checkbox"
                  checked={useBracket}
                  onChange={(e) => setUseBracket(e.target.checked)}
                  className="accent-emerald-500"
                />
              </label>
              {useBracket && (
                <>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] text-emerald-400">{t("term.takeProfit")}</span>
                      <input
                        type="number"
                        step="0.25"
                        value={tpPct}
                        onChange={(e) => setTpPct(e.target.value)}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-xs text-emerald-300"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-rose-400">{t("term.stopLoss")}</span>
                      <input
                        type="number"
                        step="0.25"
                        value={slPct}
                        onChange={(e) => setSlPct(e.target.value)}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-xs text-rose-300"
                      />
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-end gap-1">
                    {([1.5, 2, 3] as const).map((rr) => (
                      <button
                        key={rr}
                        type="button"
                        onClick={() => {
                          const slNum = Number(slPct.replace(/,/g, ""));
                          if (Number.isFinite(slNum) && slNum > 0) {
                            setTpPct((slNum * rr).toFixed(2));
                          }
                        }}
                        className="rounded border border-slate-700/80 bg-[#090c13] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
                      >
                        1:{rr}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Live Risk-Reward & Round-Trip Taker Fee Preview Bar */}
            {(() => {
              const cap = !state.execution.guardrails.unlimitedPositionSize
                ? state.execution.guardrails.maxPositionSize?.notional
                : undefined;
              const preview = computeOrderTicketPreview({
                side,
                entryPrice: livePrice,
                notional,
                quantity,
                useBracket,
                tpPct,
                slPct,
                dailyHeadroom: state.risk.hud.dailyHeadroom,
                ...(typeof cap === "number" ? { notionalCap: cap } : {}),
              });
              const tierCls =
                preview.rrTier === "strong"
                  ? "border-emerald-500/35 bg-emerald-950/20 text-emerald-300"
                  : preview.rrTier === "balanced"
                    ? "border-cyan-500/35 bg-cyan-950/20 text-cyan-300"
                    : preview.rrTier === "poor"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-300"
                      : "border-slate-800 bg-[#090c12] text-slate-400";
              return (
                <div className={`space-y-1 rounded-md border p-2 font-mono text-[10px] tabular-nums ${tierCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">
                      {useBracket && preview.rrRatio !== null
                        ? `R:R 1:${preview.rrRatio.toFixed(1)} · ${t(`term.preview.${preview.rrTier}`)}`
                        : t("term.preview.estFee")}
                    </span>
                    <span className="text-slate-300">
                      {t("term.preview.estFee")}: ${preview.estRoundTripFeeUsd.toFixed(2)}
                    </span>
                  </div>
                  {useBracket && preview.tpPrice !== null && preview.slPrice !== null && (
                    <>
                      <div className="flex items-center justify-between gap-2 text-[9.5px]">
                        <span className="text-emerald-300">
                          {t("term.preview.netReward")}: +${preview.netRewardUsd.toFixed(2)}
                        </span>
                        <span className="text-rose-300">
                          {t("term.preview.netRisk")}: -${preview.netRiskUsd.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-400">
                        <span>TP {preview.tpPrice.toFixed(preview.priceDecimals)}</span>
                        <span>SL {preview.slPrice.toFixed(preview.priceDecimals)}</span>
                      </div>
                    </>
                  )}
                  {preview.exceedsHeadroom && (
                    <div className="text-[9.5px] font-semibold text-rose-300">{t("term.preview.warnHeadroom")}</div>
                  )}
                  {preview.exceedsNotionalCap && (
                    <div className="text-[9.5px] font-semibold text-amber-300">{t("term.preview.warnCap")}</div>
                  )}
                </div>
              );
            })()}

            {(() => {
              const cap = !state.execution.guardrails.unlimitedPositionSize
                ? state.execution.guardrails.maxPositionSize?.notional
                : undefined;
              const draftNotional = Number(notional) > 0 ? Number(notional) : Number(quantity) > 0 && livePrice > 0 ? Number(quantity) * livePrice : 0;
              const draftRisk = useBracket && Number(slPct) > 0 ? draftNotional * (Number(slPct) / 100) : 0;
              const exp = evaluateCombinedExposure({
                positions: state.execution.positions,
                symbol: activeSymbol,
                side,
                draftNotionalUsd: draftNotional,
                draftRiskUsd: draftRisk,
                notionalCapUsd: typeof cap === "number" ? cap : null,
                dailyHeadroomUsd: state.risk.hud.dailyHeadroom,
              });
              if (exp.existingSymbolNotional <= 0 && exp.capUtilizationPct === null) return null;
              const barPct = exp.capUtilizationPct !== null ? Math.min(100, exp.capUtilizationPct) : 0;
              const barCls =
                exp.severity === "blocked"
                  ? "bg-rose-500"
                  : exp.severity === "warning"
                    ? "bg-amber-400"
                    : "bg-cyan-400";
              return (
                <div className="space-y-1 rounded-md border border-slate-800 bg-[#090c12] p-2 font-mono text-[9.5px] tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-300">
                      {t("term.exp.title")}
                      {exp.isReducing && (
                        <span className="ml-1 rounded bg-emerald-500/20 px-1 py-0.5 text-[8px] font-bold text-emerald-300">
                          {t("term.exp.reducing")}
                        </span>
                      )}
                    </span>
                    <span className={exp.exceedsCap ? "font-bold text-rose-300" : "text-slate-400"}>
                      {t("term.exp.existing")} ${Math.round(exp.existingSymbolNotional).toLocaleString()} → {t("term.exp.projected")} ${Math.round(exp.projectedSymbolNotional).toLocaleString()}
                    </span>
                  </div>
                  {exp.capUtilizationPct !== null && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div className={`h-full transition-all ${barCls}`} style={{ width: `${barPct}%` }} />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-slate-500">
                    <span>
                      {exp.remainingCapUsd !== null ? `${t("term.exp.capLeft")}: $${Math.round(exp.remainingCapUsd).toLocaleString()}` : "—"}
                    </span>
                    {exp.capUtilizationPct !== null && (
                      <span className={exp.exceedsCap ? "font-bold text-rose-300" : exp.severity === "warning" ? "text-amber-300" : "text-cyan-300"}>
                        {exp.capUtilizationPct.toFixed(0)}% cap
                      </span>
                    )}
                  </div>
                  {exp.exceedsCap && (
                    <div className="font-semibold text-rose-300">{t("term.exp.warnCombinedCap")}</div>
                  )}
                </div>
              );
            })()}

            <button
              disabled={submitting || state.execution.status.killSwitch.on}
              onClick={() => void handleSubmitOrder()}
              className={`flex w-full items-center justify-center gap-2 rounded-md py-2.5 font-semibold transition disabled:opacity-40 ${
                side === "buy"
                  ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                  : "bg-rose-500 text-white hover:bg-rose-400"
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              {state.execution.status.killSwitch.on
                ? t("term.blockedKill")
                : submitting
                  ? t("term.routing")
                  : side === "buy"
                    ? t("term.submitBuy")
                    : t("term.submitSell")}
            </button>

            {/* Pre-Trade Safety Summary */}
            <div className="space-y-1.5 rounded-md border border-slate-800/80 bg-[#090c12] p-2.5 text-[11px] text-slate-400">
              <div className="flex items-center gap-1.5 font-semibold text-slate-300">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                {t("term.safetyPipeline")}
              </div>
              <div className="flex justify-between font-mono">
                <span>{t("term.dailyFloorHeadroom")}</span>
                <span className="text-emerald-400">${state.risk.hud.dailyHeadroom.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-mono">
                <span>{t("term.maxDdHeadroom")}</span>
                <span className="text-cyan-400">${state.risk.hud.maxHeadroom.toLocaleString()}</span>
              </div>
              <div className="flex justify-between font-mono">
                <span>{t("term.maxPosCap")}</span>
                <span className="text-slate-200">
                  ${(state.execution.guardrails.maxPositionSize?.notional ?? 50000).toLocaleString()}
                </span>
              </div>
            </div>

            {/* One-Click Signal Simulation Trigger */}
            <div className="rounded-md border border-indigo-500/30 bg-indigo-950/20 p-2.5">
              <div className="mb-1.5 text-[11px] font-semibold text-indigo-300">
                {t("term.testClosedLoop")}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => void handleTriggerPineSignal("buy")}
                  className="rounded bg-emerald-500/15 py-1.5 font-mono text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25"
                >
                  {t("term.fireBuy")}
                </button>
                <button
                  onClick={() => void handleTriggerPineSignal("sell")}
                  className="rounded bg-rose-500/15 py-1.5 font-mono text-[11px] font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/25"
                >
                  {t("term.fireSell")}
                </button>
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {t("term.modeLabel")} <strong className="text-slate-200">{t(`autonomy.${state.app.autonomyMode}`)}</strong>{" "}
                {t("term.modeHint")}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col p-3 text-xs">
            <input
              ref={pineFileInputRef}
              type="file"
              accept=".pine,.txt,.pinescript"
              className="hidden"
              onChange={(e) => {
                void handleImportPineFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="mb-2 flex items-center gap-1.5">
              <select
                value={selectedStrategyId}
                onChange={(e) => handleSelectStrategy(e.target.value)}
                className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-xs text-slate-100"
              >
                <optgroup label={t("term.pineLib.serverGroup")}>
                  {state.pine.strategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id}.pine)
                    </option>
                  ))}
                </optgroup>
                {customScripts.length > 0 && (
                  <optgroup label={t("term.pineLib.localGroup")}>
                    {customScripts.map((s) => (
                      <option key={s.id} value={s.id}>
                        ★ {s.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <button
                onClick={() => pineFileInputRef.current?.click()}
                title="Import .pine / .txt file"
                className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
              >
                <FolderUp className="h-3.5 w-3.5" />
                <span>.pine</span>
              </button>
              <button
                onClick={() => void handleSavePine()}
                title={t("term.savePineTitle")}
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
              >
                <Save className="h-3.5 w-3.5" />
              </button>
              <button
                disabled={pineRunning}
                onClick={() => void handleRunPine()}
                className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {pineRunning ? t("term.running") : t("term.run")}
              </button>
            </div>

            <div className="mb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setPineLibOpen((prev) => !prev);
                  setPineLibError(null);
                  if (!pineLibOpen && activeLocalScript && !pineLibName) {
                    setPineLibName(activeLocalScript.name);
                  }
                }}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                  pineLibOpen
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                    : "border-slate-700/80 bg-[#0b0f17] text-slate-300 hover:border-slate-600 hover:text-slate-100"
                }`}
              >
                <BookMarked className="h-3 w-3" />
                <span>{t("term.pineLib.toggle")}</span>
                <span className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[9.5px] text-slate-200">
                  {customScripts.length}
                </span>
              </button>
              {pineDirty.isDirty && pineBaselineSource !== null ? (
                <div className="flex min-w-0 items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                  <span
                    className="shrink-0 whitespace-nowrap rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-200"
                    title={
                      pineDirty.reorderedOrWhitespaceOnly
                        ? t("term.pineDirty.reorder")
                        : `${t("term.pineDirty.badge")} (${formatPineDirtyDelta(pineDirty)})`
                    }
                  >
                    ● {t("term.pineDirty.badge")} {formatPineDirtyDelta(pineDirty)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPineCode(pineBaselineSource);
                      setPineError(null);
                      onToast("ok", t("term.pineDirty.resetToast"));
                    }}
                    className="shrink-0 whitespace-nowrap rounded border border-slate-700 bg-[#0b0f17] px-1.5 py-0.5 text-slate-300 transition hover:border-amber-500/50 hover:text-amber-200"
                  >
                    {t("term.pineDirty.reset")}
                  </button>
                </div>
              ) : (
                activeLocalScript && (
                  <span className="min-w-0 truncate font-mono text-[10px] text-amber-300/90">
                    ★ {activeLocalScript.name}
                  </span>
                )
              )}
            </div>

            {pineLibOpen && (
              <div className="mb-2 rounded border border-slate-700/80 bg-[#090d15] p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={pineLibName}
                    onChange={(e) => {
                      setPineLibName(e.target.value);
                      if (pineLibError) setPineLibError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveLocalScript();
                      }
                    }}
                    placeholder={t("term.pineLib.namePlaceholder")}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#06090f] px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-amber-500/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveLocalScript}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[10.5px] font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    <Save className="h-3 w-3" />
                    <span>{t("term.pineLib.saveBtn")}</span>
                  </button>
                </div>
                {pineLibError && (
                  <div className="mt-1.5 text-[10px] text-rose-300">{pineLibError}</div>
                )}
                {customScripts.length === 0 ? (
                  <div className="mt-2 text-[10px] text-slate-400">{t("term.pineLib.empty")}</div>
                ) : (
                  <div className="mt-2 max-h-[132px] space-y-1 overflow-y-auto pr-0.5">
                    {customScripts.map((script) => {
                      const isActive = script.id === selectedStrategyId;
                      const isRenaming = renamingId === script.id;
                      const kb = (utf8ByteLength(script.source) / 1024).toFixed(1);
                      return (
                        <div
                          key={script.id}
                          className={`flex items-center gap-1.5 rounded border px-2 py-1 ${
                            isActive
                              ? "border-amber-500/50 bg-amber-500/10"
                              : "border-slate-800 bg-[#0b1019] hover:border-slate-700"
                          }`}
                        >
                          {isRenaming ? (
                            <>
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => {
                                  setRenameDraft(e.target.value);
                                  if (pineLibError) setPineLibError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleCommitRenameLocal(script.id);
                                  } else if (e.key === "Escape") {
                                    setRenamingId(null);
                                    setRenameDraft("");
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-cyan-500/50 bg-[#06090f] px-1.5 py-0.5 text-[10.5px] text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleCommitRenameLocal(script.id)}
                                className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
                                title={t("term.pineLib.saveBtn")}
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameDraft("");
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-slate-700/50"
                                title={t("term.cancel")}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSelectStrategy(script.id)}
                                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                              >
                                <span className="truncate text-[10.5px] font-medium text-slate-100">
                                  {script.name}
                                </span>
                                <span className="shrink-0 font-mono text-[9px] text-slate-400">
                                  {kb} KB
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(script.id);
                                  setRenameDraft(script.name);
                                  setPineLibError(null);
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-slate-700/50 hover:text-cyan-200"
                                title={t("term.pineLib.renameCd")}
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLocalScript(script)}
                                className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                                title={t("term.pineLib.deleteCd")}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {state.pine.lastResult &&
              ((state.pine.lastResult.boxes?.length ?? 0) +
                (state.pine.lastResult.lines?.length ?? 0) +
                (state.pine.lastResult.labels?.length ?? 0) >
                0) && (
                <div className="mb-2 flex items-center justify-between rounded border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1 font-mono text-[10px] text-emerald-300">
                  <span>{state.pine.lastResult.strategyId}</span>
                  <span>
                    Boxes {state.pine.lastResult.boxes?.length ?? 0} · Lines {state.pine.lastResult.lines?.length ?? 0} · Labels{" "}
                    {state.pine.lastResult.labels?.length ?? 0}
                  </span>
                </div>
              )}

            {/* 1-Click Starter Pine v5 Templates (with inline overwrite guard) */}
            <div className="mb-1.5 flex flex-wrap items-center gap-1 font-mono text-[9.5px]">
              <span className="mr-0.5 text-slate-500">{t("term.pineTpl.title")}:</span>
              {PINE_STARTER_TEMPLATES.map((tpl) => {
                const isSelected = pineCode.trim() === tpl.source.trim();
                const isPending = pendingTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      if (needsTemplateOverwriteConfirm(pineCode, tpl.source)) {
                        setPendingTemplateId(tpl.id);
                      } else {
                        setPineCode(tpl.source);
                        setPineBaselineSource(tpl.source);
                        setPineError(null);
                        setPendingTemplateId(null);
                        onToast("ok", `${t("term.pineTpl.loaded")}: ${lang === "th" ? tpl.labelTh : tpl.labelEn}`);
                      }
                    }}
                    className={`rounded border px-1.5 py-0.5 font-sans text-[9.5px] font-medium transition ${
                      isPending
                        ? "border-amber-400/70 bg-amber-500/20 text-amber-200"
                        : isSelected
                          ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200"
                          : "border-slate-800 bg-[#0a0f18] text-slate-300 hover:border-slate-600 hover:text-slate-100"
                    }`}
                  >
                    {lang === "th" ? tpl.labelTh : tpl.labelEn}
                  </button>
                );
              })}
            </div>
            {pendingTemplateId && (
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/45 bg-amber-950/30 px-2 py-1 text-[10px] text-amber-200">
                <span>{t("term.pineTpl.confirmMsg")}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const tpl = getPineTemplateById(pendingTemplateId);
                      if (tpl) {
                        setPineCode(tpl.source);
                        setPineBaselineSource(tpl.source);
                        setPineError(null);
                        onToast("ok", `${t("term.pineTpl.loaded")}: ${lang === "th" ? tpl.labelTh : tpl.labelEn}`);
                      }
                      setPendingTemplateId(null);
                    }}
                    className="rounded bg-amber-500/25 px-1.5 py-0.5 font-semibold text-amber-100 ring-1 ring-amber-400/50 hover:bg-amber-500/40"
                  >
                    {t("term.pineTpl.replace")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingTemplateId(null)}
                    className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800"
                  >
                    {t("term.pineTpl.cancel")}
                  </button>
                </div>
              </div>
            )}

            <textarea
              ref={pineTextareaRef}
              value={pineCode}
              onChange={(e) => setPineCode(e.target.value)}
              spellCheck={false}
              className={`min-h-[140px] flex-1 resize-none rounded border bg-[#080a10] p-2.5 font-mono text-[11px] leading-relaxed text-slate-200 focus:outline-none ${
                pineError ? "border-rose-500/70 focus:border-rose-400" : "border-slate-800 focus:border-amber-500/60"
              }`}
            />

            {/* Pre-Run Script Complexity & ≥100KB Heavy-Script Mutex Guard */}
            {pineComplexity.tier !== "empty" && (
              <div
                className={`mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded border px-2 py-1 font-mono text-[9.5px] tabular-nums ${
                  pineComplexity.heavyMutexActive || pineComplexity.tier === "heavy"
                    ? "border-amber-500/45 bg-amber-950/25 text-amber-200"
                    : pineComplexity.tier === "moderate"
                      ? "border-cyan-500/30 bg-cyan-950/15 text-slate-300"
                      : "border-slate-800 bg-[#0a0f18] text-slate-400"
                }`}
                title={
                  pineComplexity.heavyMutexActive
                    ? t("term.pineCx.mutexHint")
                    : `${t("term.pineCx.score")} ${pineComplexity.score}/100`
                }
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      pineComplexity.tier === "heavy"
                        ? "bg-rose-500/20 text-rose-300"
                        : pineComplexity.tier === "moderate"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {pineComplexity.tier === "heavy"
                      ? t("term.pineCx.heavy")
                      : pineComplexity.tier === "moderate"
                        ? t("term.pineCx.moderate")
                        : t("term.pineCx.light")}
                  </span>
                  <span className="text-slate-200">{formatByteSize(pineComplexity.bytes)}</span>
                  <span>
                    {pineComplexity.lines} {t("term.pineCx.lines")}
                  </span>
                  {pineComplexity.loops > 0 && (
                    <span>
                      {t("term.pineCx.loops")} <strong className="text-slate-200">{pineComplexity.loops}</strong>
                    </span>
                  )}
                  {pineComplexity.securityCalls > 0 && (
                    <span>
                      {t("term.pineCx.security")}{" "}
                      <strong className="text-amber-300">{pineComplexity.securityCalls}</strong>
                    </span>
                  )}
                  {pineComplexity.arrayCalls > 0 && (
                    <span>
                      {t("term.pineCx.allocs")} <strong className="text-cyan-300">{pineComplexity.arrayCalls}</strong>
                    </span>
                  )}
                </div>
                {pineComplexity.heavyMutexActive ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                    {t("term.pineCx.mutexBadge")}
                  </span>
                ) : (
                  <span className="text-[9px] text-slate-400">
                    {t("term.pineCx.score")} {pineComplexity.score}
                  </span>
                )}
              </div>
            )}

            {/* Script Diagnostics & Execution Telemetry Bar */}
            {pineError && (
              <div className="mt-2 rounded border border-rose-500/50 bg-rose-950/35 px-2.5 py-2 font-mono text-[10.5px] text-rose-200">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                    <XCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {pineError.line !== undefined
                        ? `${t("term.pineDiagLine")} ${pineError.line}${pineError.column !== undefined ? `:${pineError.column}` : ""}`
                        : "Syntax / Runtime Error"}
                    </span>
                    <span className="text-[10px] font-normal text-rose-400/80">{pineError.at}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {pineError.line !== undefined && (
                      <button
                        onClick={() => jumpToPineLine(pineError.line!, pineError.column)}
                        className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 ring-1 ring-rose-400/40 hover:bg-rose-500/35"
                      >
                        {t("term.pineDiagJump")}
                      </button>
                    )}
                    <button
                      onClick={() => setPineError(null)}
                      className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-1 break-words text-[10px] text-rose-200/90">{pineError.message}</div>
              </div>
            )}

            {state.pine.lastResult && (
              <div className="mt-2 rounded border border-slate-800 bg-[#0a0f18] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(state.pine.lastResult.warnings?.length ?? 0) > 0 ? (
                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                    )}
                    <span className="font-semibold text-slate-200">{state.pine.lastResult.durationMs}ms</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-300">
                      {state.pine.lastResult.barsEvaluated} {t("term.pineDiagBars")}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">{state.pine.lastResult.timeframe}</span>
                  </div>
                  {(state.pine.lastResult.symbol.toUpperCase() !== activeSymbol.toUpperCase() ||
                    state.pine.lastResult.timeframe !== state.market.activeTimeframe) && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300">
                      {t("term.pineDiagStale")}
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                      pineFreshness.tier === "fresh"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : pineFreshness.tier === "aging"
                          ? "bg-amber-500/15 text-amber-200"
                          : pineFreshness.tier === "stale"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {pineFreshness.tier === "none"
                      ? t("term.pineFresh.none")
                      : `${t("term.pineFresh.label")} ${pineFreshness.action === "sell" ? "S" : "B"} · ${
                          pineFreshness.tier === "fresh"
                            ? t("term.pineFresh.fresh")
                            : pineFreshness.tier === "aging"
                              ? t("term.pineFresh.aging")
                              : t("term.pineFresh.stale")
                        } (${pineFreshness.barsAgo}${t("term.pineFresh.barsAgo")} · ${formatSignalAge(pineFreshness.elapsedMs)})`}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] text-slate-400">
                  <span>
                    Plots <strong className="text-amber-300">{state.pine.lastResult.plots.length}</strong>
                  </span>
                  <span>
                    Boxes <strong className="text-cyan-300">{state.pine.lastResult.boxes?.length ?? 0}</strong>
                  </span>
                  <span>
                    Lines <strong className="text-cyan-300">{state.pine.lastResult.lines?.length ?? 0}</strong>
                  </span>
                  <span>
                    Labels <strong className="text-cyan-300">{state.pine.lastResult.labels?.length ?? 0}</strong>
                  </span>
                  <span>
                    {t("term.pineDiagTables")}{" "}
                    <strong className="text-slate-200">{state.pine.lastResult.tables?.length ?? 0}</strong>
                  </span>
                  {(state.pine.lastResult.warnings?.length ?? 0) > 0 && (
                    <span>
                      {t("term.pineDiagWarnings")}{" "}
                      <strong className="text-amber-300">{state.pine.lastResult.warnings.length}</strong>
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span>
                      {t("term.pineHealth.alerts")}{" "}
                      <strong className={pineDiagHealth.isNoisyAlerts ? "text-amber-300" : "text-slate-200"}>
                        {pineDiagHealth.alertCount}
                      </strong>
                      {pineDiagHealth.barsEvaluated > 0 && (
                        <span className="text-slate-500">
                          {" "}
                          ({pineDiagHealth.alertsPer100Bars.toFixed(1)}
                          {t("term.pineHealth.per100")})
                        </span>
                      )}
                    </span>
                    <span>
                      {t("term.pineHealth.draws")}{" "}
                      <strong
                        className={
                          pineDiagHealth.tier === "heavy"
                            ? "text-rose-300"
                            : pineDiagHealth.drawBudgetPct >= 40
                              ? "text-amber-300"
                              : "text-cyan-300"
                        }
                      >
                        {pineDiagHealth.totalDrawObjects}
                      </strong>
                      <span className="text-slate-500">
                        /{PINE_DRAW_HEAVY_BUDGET} ({Math.round(pineDiagHealth.drawBudgetPct)}%)
                      </span>
                    </span>
                    {pineDiagHealth.isNoisyAlerts && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[8.5px] font-bold text-amber-200">
                        {t("term.pineHealth.noisy")}
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      pineDiagHealth.tier === "heavy"
                        ? "bg-rose-500/20 text-rose-300"
                        : pineDiagHealth.tier === "warn"
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {pineDiagHealth.tier === "heavy"
                      ? t("term.pineHealth.heavy")
                      : pineDiagHealth.tier === "warn"
                        ? t("term.pineHealth.warn")
                        : t("term.pineHealth.clean")}
                  </span>
                </div>
                {pineOpenAudit.totalTrades > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-1 text-[9.5px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                      <span>
                        {t("term.pineOpen.open")}{" "}
                        <strong className={pineOpenAudit.openCount > 0 ? "text-cyan-300" : "text-slate-300"}>
                          {pineOpenAudit.openCount}
                        </strong>{" "}
                        / {t("term.pineOpen.closed")}{" "}
                        <strong className="text-slate-200">{pineOpenAudit.closedCount}</strong>
                      </span>
                      {pineOpenAudit.avgOpenDriftPct !== null && (
                        <span>
                          {t("term.pineOpen.drift")}{" "}
                          <strong className={pineOpenAudit.avgOpenDriftPct >= 0 ? "text-emerald-300" : "text-rose-300"}>
                            {pineOpenAudit.avgOpenDriftPct >= 0 ? "+" : ""}
                            {pineOpenAudit.avgOpenDriftPct.toFixed(2)}%
                          </strong>
                        </span>
                      )}
                      {pineOpenAudit.oldestOpenAgeMs !== null && (
                        <span>
                          {t("term.pineOpen.age")}{" "}
                          <strong className="text-slate-200">{formatSignalAge(pineOpenAudit.oldestOpenAgeMs)}</strong>
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        pineOpenAudit.netOpenBias === "long"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : pineOpenAudit.netOpenBias === "short"
                            ? "bg-rose-500/15 text-rose-300"
                            : pineOpenAudit.netOpenBias === "hedged"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {pineOpenAudit.netOpenBias === "flat"
                        ? t("term.pineOpen.flat")
                        : pineOpenAudit.netOpenBias === "hedged"
                          ? t("term.pineOpen.hedged")
                          : pineOpenAudit.netOpenBias.toUpperCase()}
                    </span>
                  </div>
                )}
                {pineLatencySummary.count > 0 && (
                  <div className="mt-1.5 border-t border-slate-800/80 pt-1.5">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9.5px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-slate-500">
                          {t("term.pineLat.title")} ({pineLatencySummary.count}):
                        </span>
                        <span>
                          {t("term.pineLat.avg")}{" "}
                          <strong className="text-slate-200">{formatLatencyMs(pineLatencySummary.avgMs)}</strong>
                        </span>
                        <span>
                          {t("term.pineLat.p95")}{" "}
                          <strong className="text-cyan-300">{formatLatencyMs(pineLatencySummary.p95Ms)}</strong>
                        </span>
                        <span>
                          {t("term.pineLat.max")}{" "}
                          <strong className={pineLatencySummary.hasSlowRun ? "text-rose-300" : "text-slate-200"}>
                            {formatLatencyMs(pineLatencySummary.maxMs)}
                          </strong>
                        </span>
                        {pineLatencySummary.hasSlowRun && (
                          <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                            {t("term.pineLat.slow")} {pineLatencySummary.slowCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPineLatencyHistory([]);
                          savePineLatencyHistory([]);
                        }}
                        title={t("term.pineLat.clear")}
                        aria-label={t("term.pineLat.clear")}
                        className="rounded px-1 text-[9px] text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                      >
                        ×
                      </button>
                    </div>
                    <div className="flex h-5 items-end gap-1">
                      {pineLatencyHistory.map((sample) => {
                        const denom = Math.max(pineLatencySummary.maxMs ?? 1, 100);
                        const heightPct = Math.max(18, Math.min(100, (sample.durationMs / denom) * 100));
                        const barColor =
                          sample.durationMs >= pineLatencySummary.slowThresholdMs
                            ? "bg-rose-400"
                            : sample.durationMs >= 2000
                              ? "bg-amber-400"
                              : "bg-emerald-400";
                        return (
                          <div
                            key={sample.id}
                            title={`${sample.strategyId} · ${sample.symbol} ${sample.timeframe} · ${formatLatencyMs(sample.durationMs)} (${sample.bars}b)`}
                            className={`flex-1 rounded-t-sm ${barColor} opacity-85 transition-all hover:opacity-100`}
                            style={{ height: `${heightPct.toFixed(0)}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {pineTearsheet && pineSvg && (
              <div className="mt-2.5 space-y-2 rounded-md border border-slate-800 bg-[#0d121d] p-2.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-sans text-[11px] font-semibold text-slate-200">
                      {t("term.tearsheetTitle")}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                        pineTearsheet.returnPct >= 0
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {pineTearsheet.returnPct >= 0 ? "+" : ""}
                      {pineTearsheet.returnPct.toFixed(2)}%
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {pineTearsheet.closedTrades} {t("term.trades")}
                  </span>
                </div>

                {/* Inline SVG Equity Curve */}
                <div className="relative h-[64px] w-full overflow-hidden rounded border border-slate-800/80 bg-[#080b12]">
                  <svg viewBox="0 0 280 64" className="h-full w-full" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="pineEqGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                          stopOpacity="0.32"
                        />
                        <stop
                          offset="100%"
                          stopColor={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                          stopOpacity="0.02"
                        />
                      </linearGradient>
                    </defs>
                    <line
                      x1="4"
                      y1={pineSvg.baselineY}
                      x2="276"
                      y2={pineSvg.baselineY}
                      stroke="#475569"
                      strokeDasharray="3 3"
                      strokeWidth="0.9"
                    />
                    {pineSvg.areaPath && <path d={pineSvg.areaPath} fill="url(#pineEqGrad)" />}
                    {pineSvg.linePath && (
                      <path
                        d={pineSvg.linePath}
                        fill="none"
                        stroke={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {pineSvg.showPeakDot && (
                      <circle cx={pineSvg.peakX} cy={pineSvg.peakY} r="2.6" fill="#f59e0b" />
                    )}
                    {pineTearsheet.equityPoints.length >= 2 && (
                      <circle
                        cx={pineSvg.endX}
                        cy={pineSvg.endY}
                        r="3"
                        fill={pineTearsheet.netProfit >= 0 ? "#34d399" : "#fb7185"}
                      />
                    )}
                  </svg>
                  {pineTearsheet.equityPoints.length < 2 && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-slate-500">
                      {t("term.tearsheetNoTrades")}
                    </div>
                  )}
                </div>

                {/* 2x3 KPI Tearsheet Grid */}
                <div className="grid grid-cols-3 gap-x-2 gap-y-1.5">
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.netProfit")}</div>
                    <div className={pineTearsheet.netProfit >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                      {pineTearsheet.netProfit >= 0 ? "+" : "-"}${Math.abs(pineTearsheet.netProfit).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.winRate")}</div>
                    <div className="font-bold text-slate-100">
                      {pineTearsheet.winRatePct !== null ? `${pineTearsheet.winRatePct.toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.profitFactor")}</div>
                    <div className="font-bold text-cyan-400">
                      {pineTearsheet.profitFactorInfinite
                        ? "∞"
                        : pineTearsheet.profitFactor !== null
                          ? pineTearsheet.profitFactor.toFixed(2)
                          : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.tearsheetExpectancy")}</div>
                    <div
                      className={
                        pineTearsheet.expectancy === null
                          ? "text-slate-400"
                          : pineTearsheet.expectancy >= 0
                            ? "font-semibold text-emerald-300"
                            : "font-semibold text-rose-300"
                      }
                    >
                      {pineTearsheet.expectancy !== null
                        ? `${pineTearsheet.expectancy >= 0 ? "+" : "-"}$${Math.abs(pineTearsheet.expectancy).toFixed(2)}`
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.maxDd")}</div>
                    <div className="text-rose-300">
                      {pineTearsheet.maxDrawdownPct.toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.plotsAlerts")}</div>
                    <div className="text-amber-300">
                      {state.pine.lastResult?.plots.length ?? 0} / {state.pine.lastResult?.alerts.length ?? 0}
                    </div>
                  </div>
                </div>
                {(pineTearsheet.avgWin !== null || pineTearsheet.avgLoss !== null) && (
                  <div className="flex items-center justify-between border-t border-slate-800/70 pt-1 text-[9.5px] text-slate-400">
                    <span>{t("term.tearsheetAvgWL")}</span>
                    <span>
                      <span className="text-emerald-300">
                        {pineTearsheet.avgWin !== null ? `+$${pineTearsheet.avgWin.toFixed(2)}` : "—"}
                      </span>
                      {" / "}
                      <span className="text-rose-300">
                        {pineTearsheet.avgLoss !== null ? `-$${Math.abs(pineTearsheet.avgLoss).toFixed(2)}` : "—"}
                      </span>
                    </span>
                  </div>
                )}
                {pineCalmar.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>
                        {t("term.calmar.title")}{" "}
                        <strong
                          className={
                            pineCalmar.tier === "strong"
                              ? "text-emerald-300"
                              : pineCalmar.tier === "moderate"
                                ? "text-cyan-300"
                                : pineCalmar.tier === "negative"
                                  ? "text-rose-300"
                                  : "text-amber-300"
                          }
                        >
                          {formatCalmarValue(pineCalmar.calmarRatio, pineCalmar.calmarIsInfinite)}
                        </strong>
                      </span>
                      <span>
                        {t("term.calmar.recovery")}{" "}
                        <strong className="text-slate-200">
                          {formatCalmarValue(pineCalmar.recoveryFactor, pineCalmar.recoveryIsInfinite)}
                        </strong>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineCalmar.tier === "strong"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : pineCalmar.tier === "moderate"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : pineCalmar.tier === "negative"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {pineCalmar.tier === "strong"
                        ? t("term.calmar.strong")
                        : pineCalmar.tier === "moderate"
                          ? t("term.calmar.moderate")
                          : pineCalmar.tier === "negative"
                            ? t("term.calmar.negative")
                            : t("term.calmar.weak")}
                    </span>
                  </div>
                )}
                {pineRegime.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>
                        {t("term.regime.range")}{" "}
                        <strong
                          className={
                            pineRegime.volRegime === "high_vol"
                              ? "text-rose-300"
                              : pineRegime.volRegime === "low_vol"
                                ? "text-amber-300"
                                : "text-slate-200"
                          }
                        >
                          {formatRegimePct(pineRegime.avgBarRangePct)}
                        </strong>
                      </span>
                      <span>
                        {t("term.regime.density")}{" "}
                        <strong className="text-slate-200">
                          {formatTradesPer100(pineRegime.tradesPer100Bars)}
                          {t("term.regime.per100")}
                        </strong>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineRegime.tier === "overactive_chop"
                          ? "bg-rose-500/20 text-rose-300"
                          : pineRegime.tier === "high_vol_active" || pineRegime.tier === "high_vol"
                            ? "bg-amber-500/20 text-amber-200"
                            : pineRegime.tier === "low_vol"
                              ? "bg-indigo-500/20 text-indigo-300"
                              : "bg-cyan-500/15 text-cyan-300"
                      }`}
                    >
                      {pineRegime.tier === "overactive_chop"
                        ? t("term.regime.chopRisk")
                        : pineRegime.tier === "high_vol_active"
                          ? t("term.regime.highVolActive")
                          : pineRegime.tier === "high_vol"
                            ? t("term.regime.highVol")
                            : pineRegime.tier === "low_vol"
                              ? t("term.regime.lowVol")
                              : t("term.regime.balanced")}
                    </span>
                  </div>
                )}
                {pineRecovery.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>{t("term.recov.title")}</span>
                      <span>
                        {t("term.recov.max")}{" "}
                        <strong className="text-slate-200">{pineRecovery.maxUnderwaterTrades}t</strong>
                      </span>
                      {pineRecovery.avgRecoveryTrades !== null && (
                        <span>
                          {t("term.recov.avg")}{" "}
                          <strong className="text-slate-200">
                            {pineRecovery.avgRecoveryTrades.toFixed(1)}t
                          </strong>
                        </span>
                      )}
                      <span>
                        {t("term.recov.uw")}{" "}
                        <strong
                          className={
                            pineRecovery.underwaterPct >= 60
                              ? "text-rose-300"
                              : pineRecovery.underwaterPct >= 30
                                ? "text-amber-300"
                                : "text-emerald-300"
                          }
                        >
                          {pineRecovery.underwaterPct.toFixed(0)}%
                        </strong>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineRecovery.tier === "at_high" || pineRecovery.tier === "fast"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : pineRecovery.tier === "recovering" || pineRecovery.tier === "prolonged"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {pineRecovery.tier === "at_high"
                        ? t("term.recov.atHigh")
                        : pineRecovery.tier === "recovering"
                          ? t("term.recov.recovering")
                          : pineRecovery.tier === "fast"
                            ? t("term.recov.fast")
                            : pineRecovery.tier === "prolonged"
                              ? t("term.recov.prolonged")
                              : t("term.recov.moderate")}
                    </span>
                  </div>
                )}
                {pineClustering.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>{t("term.clust.title")}</span>
                      <span>
                        {t("term.clust.gap")}{" "}
                        <strong className="text-slate-200">
                          {pineClustering.avgGapBars.toFixed(1)}b
                        </strong>
                      </span>
                      <span>
                        {t("term.clust.burst")}{" "}
                        <strong
                          className={
                            pineClustering.tier === "overtrading"
                              ? "text-rose-300"
                              : pineClustering.tier === "clustered"
                                ? "text-amber-300"
                                : "text-emerald-300"
                          }
                        >
                          {pineClustering.burstTrades}/{pineClustering.totalTrades} (
                          {pineClustering.burstSharePct.toFixed(0)}%)
                        </strong>
                      </span>
                      {pineClustering.maxBurstRun >= 2 && (
                        <span>
                          {t("term.clust.maxRun")}{" "}
                          <strong className="text-slate-200">{pineClustering.maxBurstRun}x</strong>
                        </span>
                      )}
                      {pineClustering.burstWinRatePct !== null && (
                        <span className="text-slate-500">
                          WR {pineClustering.burstWinRatePct.toFixed(0)}%
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineClustering.tier === "overtrading"
                          ? "bg-rose-500/20 text-rose-300"
                          : pineClustering.tier === "clustered"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {pineClustering.tier === "overtrading"
                        ? t("term.clust.overtrading")
                        : pineClustering.tier === "clustered"
                          ? t("term.clust.clustered")
                          : t("term.clust.steady")}
                    </span>
                  </div>
                )}
                {pineStreak.tier !== "no_data" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1 text-[9.5px] tabular-nums">
                    <span className="flex flex-wrap items-center gap-x-2 text-slate-400">
                      <span>{t("term.strk.title")}</span>
                      <span>
                        {t("term.strk.max")}{" "}
                        <strong className="text-emerald-300">
                          {pineStreak.maxWinStreak}W
                        </strong>
                        /
                        <strong className="text-rose-300">
                          {pineStreak.maxLossStreak}L
                        </strong>
                      </span>
                      {pineStreak.currentCount > 0 && (
                        <span>
                          {t("term.strk.now")}{" "}
                          <strong
                            className={
                              pineStreak.currentKind === "win"
                                ? "text-emerald-300"
                                : pineStreak.currentKind === "loss"
                                  ? "text-rose-300"
                                  : "text-slate-300"
                            }
                          >
                            {pineStreak.currentCount}
                            {pineStreak.currentKind === "win"
                              ? "W"
                              : pineStreak.currentKind === "loss"
                                ? "L"
                                : "F"}
                          </strong>
                        </span>
                      )}
                      {pineStreak.avgWinStreak !== null && pineStreak.avgLossStreak !== null && (
                        <span className="text-slate-500">
                          {t("term.strk.avg")} {pineStreak.avgWinStreak.toFixed(1)}W/{pineStreak.avgLossStreak.toFixed(1)}L
                        </span>
                      )}
                      {pineStreak.reboundWinRatePct !== null && (
                        <span className="text-slate-400">
                          {t("term.strk.rebound")}{" "}
                          <strong className="text-slate-200">
                            {pineStreak.reboundWinRatePct.toFixed(0)}%
                          </strong>
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        pineStreak.tier === "loss_tilt"
                          ? "bg-rose-500/20 text-rose-300"
                          : pineStreak.tier === "hot_run"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-slate-700/60 text-slate-300"
                      }`}
                    >
                      {pineStreak.tier === "loss_tilt"
                        ? t("term.strk.lossTilt")
                        : pineStreak.tier === "hot_run"
                          ? t("term.strk.hotRun")
                          : t("term.strk.balanced")}
                    </span>
                  </div>
                )}
              </div>
            )}

            {pineSnapshots.length > 0 && (
              <div className="rounded border border-slate-800 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                    {t("term.pineCmp.title")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPineSnapshots([]);
                      savePineSnapshots([]);
                    }}
                    className="rounded border border-slate-700 px-1.5 py-0.5 text-[9.5px] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                  >
                    {t("term.pineCmp.clear")}
                  </button>
                </div>
                {(() => {
                  const latestSnap = pineSnapshots[0];
                  const prevSnap = pineSnapshots[1];
                  if (!latestSnap || !prevSnap) return null;
                  const d = computePineCompareDelta(latestSnap, prevSnap);
                  return (
                    <div className="mb-1.5 flex flex-wrap items-center gap-1 rounded border border-slate-800/80 bg-[#0d121d] px-2 py-1 text-[9px]">
                      <span className="text-slate-500">{t("term.pineDelta.label")}:</span>
                      <span
                        className={`rounded px-1 py-0.5 font-bold uppercase ${
                          d.verdict === "better"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : d.verdict === "worse"
                              ? "bg-rose-500/20 text-rose-300"
                              : d.verdict === "mixed"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {d.verdict === "better"
                          ? t("term.pineDelta.better")
                          : d.verdict === "worse"
                            ? t("term.pineDelta.worse")
                            : d.verdict === "mixed"
                              ? t("term.pineDelta.mixed")
                              : t("term.pineDelta.even")}
                      </span>
                      <span className={d.netProfitUsd >= 0 ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
                        Net {formatDeltaUsd(d.netProfitUsd)}
                      </span>
                      {d.winRatePp !== null && (
                        <span className={d.winRatePp >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          WR {formatDeltaPp(d.winRatePp)}
                        </span>
                      )}
                      <span className={d.pfImproved ? "text-cyan-300" : d.pfRegressed ? "text-rose-300" : "text-slate-400"}>
                        {t("term.pineDelta.pf")} {formatDeltaPf(d)}
                      </span>
                      <span className={d.ddImproved ? "text-emerald-300" : d.maxDrawdownPp > 0.05 ? "text-rose-300" : "text-slate-400"}>
                        DD {formatDeltaPp(d.maxDrawdownPp)}
                      </span>
                    </div>
                  );
                })()}
                <div className="overflow-x-auto">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="border-b border-slate-800 text-left text-[9px] text-slate-500">
                        <th className="py-1 pr-1.5 font-medium">{t("term.pineCmp.colStrategy")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colNet")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colPf")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colDd")}</th>
                        <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colDelta")}</th>
                        <th className="w-4 py-1" />
                      </tr>
                    </thead>
                    <tbody>
                      {pineSnapshots.map((row, idx) => {
                        const latest = pineSnapshots[0];
                        const delta = latest && idx > 0 ? computePineSnapshotDelta(latest, row) : null;
                        const pfStr = row.profitFactorInfinite
                          ? "∞"
                          : row.profitFactor !== null
                            ? row.profitFactor.toFixed(2)
                            : "—";
                        return (
                          <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                            <td className="max-w-[120px] py-1 pr-1.5">
                              <div className="flex items-center gap-1 truncate text-slate-200">
                                <span className="truncate font-semibold">{row.strategyName}</span>
                                {idx === 0 && (
                                  <span className="shrink-0 rounded bg-cyan-500/20 px-1 text-[8px] font-bold text-cyan-300">
                                    {t("term.pineCmp.latest")}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-[8.5px] text-slate-500">
                                {shortSymbolLabel(row.symbol)} · {row.timeframe} · {row.closedTrades}t
                              </div>
                            </td>
                            <td className={`px-1 py-1 text-right font-bold ${row.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                              {row.netProfit >= 0 ? "+" : "-"}${Math.abs(Math.round(row.netProfit)).toLocaleString()}
                            </td>
                            <td className="px-1 py-1 text-right text-cyan-300">{pfStr}</td>
                            <td className="px-1 py-1 text-right text-rose-300">{row.maxDrawdownPct.toFixed(1)}%</td>
                            <td className="px-1 py-1 text-right">
                              {delta ? (
                                <span className={delta.netProfitUsd >= 0 ? "text-emerald-400" : "text-rose-400"}>
                                  {delta.netProfitUsd >= 0 ? "+" : "-"}${Math.abs(Math.round(delta.netProfitUsd)).toLocaleString()}
                                </span>
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                            <td className="py-1 text-right">
                              <button
                                type="button"
                                aria-label={t("term.pineCmp.removeCd")}
                                onClick={() => {
                                  setPineSnapshots((prev) => {
                                    const next = removePineSnapshot(prev, row.id);
                                    savePineSnapshots(next);
                                    return next;
                                  });
                                }}
                                className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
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
