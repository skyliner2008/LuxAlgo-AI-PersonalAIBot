import { useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import type { PriceTick } from "@luxalgo-ai/shared";
import { analyzePineComplexity } from "../../pineComplexity";
import { savePineSnapshots, upsertPineSnapshot, type PineRunSnapshot } from "../../pineCompare";
import { evaluatePineDiagHealth } from "../../pineDiagHealth";
import { computePineDirtyState } from "../../pineDirtyGuard";
import { summarizePineLatency, type PineLatencySample } from "../../pineLatencyHistory";
import {
  deleteCustomPineScript,
  renameCustomPineScript,
  saveCustomPineLibrary,
  upsertCustomPineScript,
  type CustomPineScript,
} from "../../pineLibrary";
import { computePineCalmar } from "../../pineCalmarPill";
import { auditPineOpenTrades } from "../../pineOpenTradeAudit";
import { computePineRecoveryTime } from "../../pineRecoveryTime";
import { computePineRegimeDensity } from "../../pineRegimeDensity";
import { evaluatePineSignalFreshness } from "../../pineSignalFreshness";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../../pineTearsheet";
import { computePineTradeClustering } from "../../pineTradeClustering";
import { computePineWinLossStreak } from "../../pineWinLossStreak";
import { useI18n } from "../../i18n";
import type { GlobalAppState } from "../../types";

interface UsePineStudioMetricsInput {
  state: GlobalAppState;
  activeSymbol: string;
  latestTick: PriceTick | null;
  selectedStrategyId: string;
  customScripts: CustomPineScript[];
  pineCode: string;
  pineBaselineSource: string | null;
  pineLatencyHistory: PineLatencySample[];
  setPineSnapshots: Dispatch<SetStateAction<PineRunSnapshot[]>>;
}

export function usePineStudioMetrics({
  state,
  activeSymbol,
  latestTick,
  selectedStrategyId,
  customScripts,
  pineCode,
  pineBaselineSource,
  pineLatencyHistory,
  setPineSnapshots,
}: UsePineStudioMetricsInput) {
  const lastRecordedPineRef = useRef<unknown>(null);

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
    const symMatch = !!res && res.symbol.toUpperCase() === activeSymbol.toUpperCase();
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
    setPineSnapshots,
  ]);

  return {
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
  };
}

export function resolveDescriptorLabel(title: unknown, fallback: string): string {
  if (typeof title === "string") return title;
  if (
    title &&
    typeof title === "object" &&
    "fallback" in title &&
    typeof (title as { fallback?: unknown }).fallback === "string"
  ) {
    return (title as { fallback: string }).fallback;
  }
  return fallback;
}

interface UsePineLibraryHandlersInput {
  customScripts: CustomPineScript[];
  setCustomScripts: Dispatch<SetStateAction<CustomPineScript[]>>;
  activeLocalScript: CustomPineScript | null;
  selectedStrategyId: string;
  setSelectedStrategyId: Dispatch<SetStateAction<string>>;
  pineCode: string;
  setPineCode: Dispatch<SetStateAction<string>>;
  setPineBaselineSource: Dispatch<SetStateAction<string | null>>;
  pineLibName: string;
  setPineLibName: Dispatch<SetStateAction<string>>;
  setPineLibError: Dispatch<SetStateAction<string | null>>;
  renamingId: string | null;
  setRenamingId: Dispatch<SetStateAction<string | null>>;
  renameDraft: string;
  setRenameDraft: Dispatch<SetStateAction<string>>;
  fallbackStrategy: { id: string; source: string } | undefined;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function usePineLibraryHandlers({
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
  fallbackStrategy,
  onToast,
}: UsePineLibraryHandlersInput) {
  const { t } = useI18n();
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
      if (fallbackStrategy) {
        setSelectedStrategyId(fallbackStrategy.id);
        setPineCode(fallbackStrategy.source);
        setPineBaselineSource(fallbackStrategy.source);
      }
      setPineLibName("");
    }
    onToast("ok", `${t("term.pineLib.deletedToast")} ${script.name}`);
  };

  return {
    handleSaveLocalScript,
    handleCommitRenameLocal,
    handleDeleteLocalScript,
  };
}
