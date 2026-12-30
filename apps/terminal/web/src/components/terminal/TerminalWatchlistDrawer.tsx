import type { FeedMode } from "@luxalgo-ai/shared";
import { useI18n } from "../../i18n";
import { computeChartExposureBanner } from "../../chartExposureBanner";
import { inferFeedMode, shortSymbolLabel } from "../../recentSymbols";
import {
  countWatchlistByCategory,
  type filterAndSortWatchlist,
  type WatchlistCategory,
  type WatchlistSortMode,
} from "../../watchlistFilter";

export interface TerminalWatchlistDrawerProps {
  activeSymbol: string;
  activeFeedMode: FeedMode;
  watchlistOpen: boolean;
  onSelectSymbol?: (symbol: string, feedMode?: FeedMode) => Promise<void>;
  wlCategory: WatchlistCategory;
  setWlCategory: (v: WatchlistCategory) => void;
  wlSort: WatchlistSortMode;
  setWlSort: (v: WatchlistSortMode) => void;
  wlCounts: ReturnType<typeof countWatchlistByCategory>;
  wlFiltered: ReturnType<typeof filterAndSortWatchlist>;
  chartExposure: ReturnType<typeof computeChartExposureBanner>;
}

/**
 * Collapsible Watchlist category/sort strip & active-symbol net exposure banner
 * extracted from `TerminalToolbar.tsx` (Wave 105, Cycle 591) —
 * strict acyclic DAG, zero visual/i18n drift.
 */
export function TerminalWatchlistDrawer({
  activeSymbol,
  activeFeedMode,
  watchlistOpen,
  onSelectSymbol,
  wlCategory,
  setWlCategory,
  wlSort,
  setWlSort,
  wlCounts,
  wlFiltered,
  chartExposure,
}: TerminalWatchlistDrawerProps) {
  const { t } = useI18n();
  return (
    <>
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
                const mode = (row.feedMode as FeedMode | undefined) ?? inferFeedMode(row.symbol, activeFeedMode);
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
    </>
  );
}
