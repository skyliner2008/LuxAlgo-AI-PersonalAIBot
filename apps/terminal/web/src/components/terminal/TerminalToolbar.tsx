import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import {
  Bell,
  Calculator,
  Code2,
  Layers,
  Radio,
  RefreshCw,
  Star,
} from "lucide-react";
import type { FeedMode, Timeframe } from "@luxalgo-ai/shared";
import { formatDistancePct, summarizeChartAlerts } from "../../chartAlertsHelper";
import { computeChartExposureBanner } from "../../chartExposureBanner";
import {
  HTF_TIMEFRAMES,
  summarizeMtfConfluence,
  type MtfTrendState,
} from "../../mtfAnalysis";
import {
  saveRecentSymbols,
  shortSymbolLabel,
  togglePinRecentSymbol,
  type RecentSymbolEntry,
} from "../../recentSymbols";
import {
  countWatchlistByCategory,
  type filterAndSortWatchlist,
  type WatchlistCategory,
  type WatchlistSortMode,
} from "../../watchlistFilter";
import { TerminalWatchlistDrawer } from "./TerminalWatchlistDrawer";
import type { GlobalAppState } from "../../types";

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

export interface TerminalToolbarProps {
  state: GlobalAppState;
  activeSymbol: string;
  activeTimeframe: Timeframe;
  activeNativeIndicators: string[];
  showIndicatorPicker: boolean;
  setShowIndicatorPicker: Dispatch<SetStateAction<boolean>>;
  onSelectTimeframe: (tf: Timeframe) => Promise<void>;
  onSelectSymbol?: (symbol: string, feedMode?: FeedMode) => Promise<void>;
  onOpenAlerts: () => void;
  handleToggleScanner: () => Promise<void>;
  mtfTrends: MtfTrendState[];
  mtfLoading: boolean;
  mtfError: boolean;
  mtfConfluence: ReturnType<typeof summarizeMtfConfluence>;
  loadMtfTrends: (symbol: string) => Promise<void>;
  setQuickAtrOpen: Dispatch<SetStateAction<boolean>>;
  recentSymbols: RecentSymbolEntry[];
  setRecentSymbols: Dispatch<SetStateAction<RecentSymbolEntry[]>>;
  watchlistOpen: boolean;
  setWatchlistOpen: Dispatch<SetStateAction<boolean>>;
  wlCategory: WatchlistCategory;
  setWlCategory: (v: WatchlistCategory) => void;
  wlSort: WatchlistSortMode;
  setWlSort: (v: WatchlistSortMode) => void;
  wlCounts: ReturnType<typeof countWatchlistByCategory>;
  wlFiltered: ReturnType<typeof filterAndSortWatchlist>;
  chartAlerts: ReturnType<typeof summarizeChartAlerts>;
  chartExposure: ReturnType<typeof computeChartExposureBanner>;
  clearingSymAlerts: boolean;
  handleClearChartTriggered: () => Promise<void>;
  pineStats: NonNullable<GlobalAppState["pine"]["lastResult"]>["strategy"] | undefined;
}

export function TerminalToolbar({
  state,
  activeSymbol,
  activeTimeframe,
  activeNativeIndicators,
  showIndicatorPicker,
  setShowIndicatorPicker,
  onSelectTimeframe,
  onSelectSymbol,
  onOpenAlerts,
  handleToggleScanner,
  mtfTrends,
  mtfLoading,
  mtfError,
  mtfConfluence,
  loadMtfTrends,
  setQuickAtrOpen,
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
  chartAlerts,
  chartExposure,
  clearingSymAlerts,
  handleClearChartTriggered,
  pineStats,
}: TerminalToolbarProps) {
  const { lang, t } = useI18n();
  // Chart Toolbar + MTF Confluence + Recent/Watchlist + Net Exposure Banner
  return (
    <>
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

        <TerminalWatchlistDrawer
          activeSymbol={activeSymbol}
          activeFeedMode={state.market.feedMode}
          watchlistOpen={watchlistOpen}
          onSelectSymbol={onSelectSymbol}
          wlCategory={wlCategory}
          setWlCategory={setWlCategory}
          wlSort={wlSort}
          setWlSort={setWlSort}
          wlCounts={wlCounts}
          wlFiltered={wlFiltered}
          chartExposure={chartExposure}
        />
    </>
  );
}
