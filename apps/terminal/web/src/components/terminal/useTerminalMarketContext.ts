import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nativeIndicatorDescriptors } from "@luxalgo/vela";
import type { FeedMode, Timeframe } from "@luxalgo-ai/shared";
import { api } from "../../api";
import { summarizeChartAlerts } from "../../chartAlertsHelper";
import { computeChartExposureBanner } from "../../chartExposureBanner";
import { useI18n } from "../../i18n";
import {
  HTF_TIMEFRAMES,
  classifyMtfTrend,
  summarizeMtfConfluence,
  type MtfTrendState,
} from "../../mtfAnalysis";
import {
  loadRecentSymbols,
  pushRecentSymbol,
  saveRecentSymbols,
  type RecentSymbolEntry,
} from "../../recentSymbols";
import {
  countWatchlistByCategory,
  filterAndSortWatchlist,
  type WatchlistCategory,
  type WatchlistRowInput,
  type WatchlistSortMode,
} from "../../watchlistFilter";
import { resolveDescriptorLabel } from "./usePineStudioMetrics";
import type { GlobalAppState } from "../../types";

interface UseTerminalMarketContextArgs {
  state: GlobalAppState;
  activeSymbol: string;
  activeTimeframe: Timeframe;
  livePrice: number;
  pineRunSeqRef: React.MutableRefObject<number>;
  setPineRunning: React.Dispatch<React.SetStateAction<boolean>>;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function useTerminalMarketContext({
  state,
  activeSymbol,
  activeTimeframe,
  livePrice,
  pineRunSeqRef,
  setPineRunning,
  onRefresh,
  onToast,
}: UseTerminalMarketContextArgs) {
  const { t } = useI18n();
  const [mtfTrends, setMtfTrends] = useState<MtfTrendState[]>([]);
  const [mtfLoading, setMtfLoading] = useState(false);
  const [mtfError, setMtfError] = useState(false);
  const [recentSymbols, setRecentSymbols] = useState<RecentSymbolEntry[]>(() => loadRecentSymbols());
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [wlCategory, setWlCategory] = useState<WatchlistCategory>("all");
  const [wlSort, setWlSort] = useState<WatchlistSortMode>("default");
  const [clearingSymAlerts, setClearingSymAlerts] = useState(false);
  const [showIndicatorPicker, setShowIndicatorPicker] = useState(false);
  const [indicatorSearch, setIndicatorSearch] = useState("");
  const [indicatorTab, setIndicatorTab] = useState<"all" | "active">("all");
  const [activeNativeIndicators, setActiveNativeIndicators] = useState<string[]>(["volume"]);
  const mtfLoadSeqRef = useRef(0);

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

  useEffect(() => {
    setRecentSymbols((prev) => {
      const next = pushRecentSymbol(prev, {
        symbol: activeSymbol,
        feedMode: state.market.feedMode as FeedMode,
      });
      saveRecentSymbols(next);
      return next;
    });
  }, [activeSymbol, state.market.feedMode]);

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
  }, [activeSymbol, activeTimeframe, pineRunSeqRef, setPineRunning]);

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

  return {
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
  };
}
