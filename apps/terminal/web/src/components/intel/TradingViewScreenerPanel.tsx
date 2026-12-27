import { AlertTriangle, CandlestickChart, Search, TrendingUp } from "lucide-react";
import { useI18n } from "../../i18n";
import type { TradingViewQuoteView } from "../../types";
import type { MarketPulseSummary } from "../../intelMarketPulse";
import type { RatingBreadthSummary } from "../../intelRatingBreadth";
import { ratingBadgeClass } from "../TradingViewSearchModal";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { formatQuotePrice, type IntelSummaryData } from "./intelTypes";

export type TvMarketId = "america" | "thailand" | "crypto" | "forex" | "cfd";

export interface TradingViewScreenerPanelProps {
  data: IntelSummaryData;
  tvMarket: TvMarketId;
  setTvMarket: (market: TvMarketId) => void;
  tvQuery: string;
  setTvQuery: (query: string) => void;
  tvRows: TradingViewQuoteView[];
  tvLoading: boolean;
  marketPulse: MarketPulseSummary;
  ratingBreadth: RatingBreadthSummary;
  onOpenTradingViewSymbol?: (symbol: string) => void;
}

export function TradingViewScreenerPanel({
  data,
  tvMarket,
  setTvMarket,
  tvQuery,
  setTvQuery,
  tvRows,
  tvLoading,
  marketPulse,
  ratingBreadth,
  onOpenTradingViewSymbol,
}: TradingViewScreenerPanelProps) {
  const { t } = useI18n();
  const hasBreadth = Boolean(ratingBreadth.topGroupLabel || ratingBreadth.advancers + ratingBreadth.decliners > 0);
  const pulseCount = (marketPulse.total > 0 ? 1 : 0) + (hasBreadth ? 1 : 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {!data.tradingviewTa && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{t("intel.emptyTvTa")}</span>
        </div>
      )}
      {data.tradingviewTa && (
        <div className="rounded-lg border border-sky-500/30 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                {t("tv.taTitle")} — {data.tradingviewTa.symbol}
              </h3>
              <span className="text-xs text-slate-400">{data.tradingviewTa.description}</span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <span className="font-bold text-slate-100">{formatQuotePrice(data.tradingviewTa.close)}</span>
              {data.tradingviewTa.changePct !== null && (
                <span className={data.tradingviewTa.changePct >= 0 ? "text-emerald-400" : "text-rose-400"}>
                  {data.tradingviewTa.changePct >= 0 ? "+" : ""}
                  {data.tradingviewTa.changePct.toFixed(2)}%
                </span>
              )}
            </div>
          </div>

          {/* 3 TradingView Rating Gauges */}
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: t("tv.overall"), rating: data.tradingviewTa.rating, score: data.tradingviewTa.recommendAll },
              { label: t("tv.movingAvg"), rating: data.tradingviewTa.maRating, score: data.tradingviewTa.recommendMa },
              { label: t("tv.oscillators"), rating: data.tradingviewTa.oscRating, score: data.tradingviewTa.recommendOsc },
            ].map((g) => (
              <div key={g.label} className="flex items-center justify-between rounded border border-slate-800 bg-[#090c13] px-3 py-2.5">
                <div>
                  <div className="text-[10px] text-slate-400">{g.label}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    Score: {g.score !== null ? g.score.toFixed(2) : "—"}
                  </div>
                </div>
                <span className={`rounded px-2 py-1 font-mono text-xs font-bold ${ratingBadgeClass(g.rating)}`}>
                  {g.rating.replace("_", " ")}
                </span>
              </div>
            ))}
          </div>

          {/* Key Technical Indicators */}
          <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-4 lg:grid-cols-7">
            {[
              { k: "RSI (14)", v: data.tradingviewTa.rsi?.toFixed(1) ?? "—" },
              { k: "MACD", v: data.tradingviewTa.macd?.toFixed(3) ?? "—" },
              { k: "MACD Sig", v: data.tradingviewTa.macdSignal?.toFixed(3) ?? "—" },
              { k: "EMA 20", v: data.tradingviewTa.ema20?.toLocaleString() ?? "—" },
              { k: "EMA 50", v: data.tradingviewTa.ema50?.toLocaleString() ?? "—" },
              { k: "EMA 200", v: data.tradingviewTa.ema200?.toLocaleString() ?? "—" },
              { k: "ADX (14)", v: data.tradingviewTa.adx?.toFixed(1) ?? "—" },
            ].map((ind) => (
              <div key={ind.k} className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
                <div className="text-[10px] text-slate-500">{ind.k}</div>
                <div className="mt-0.5 font-semibold text-slate-200">{ind.v}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Market TradingView Screener */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{t("tv.screenerTitle")}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "america", label: t("tv.mktUs") },
                { id: "thailand", label: t("tv.mktTh") },
                { id: "crypto", label: t("tv.mktCrypto") },
                { id: "forex", label: t("tv.mktForex") },
                { id: "cfd", label: t("tv.mktCfd") },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  setTvMarket(m.id);
                  setTvQuery("");
                }}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  tvMarket === m.id
                    ? "bg-sky-500/25 text-sky-300 ring-1 ring-sky-500/40"
                    : "bg-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3 flex items-center gap-2 rounded-md border border-slate-800 bg-[#090c13] px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input
            value={tvQuery}
            onChange={(e) => setTvQuery(e.target.value)}
            placeholder={t("tv.searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
        </div>

        {/* Market Pulse & Rating Breadth (Progressive Disclosure) */}
        {!tvLoading && pulseCount > 0 && (
          <div className="mb-3">
            <CollapsibleAuditSection
              compact
              storageKey="intel.tv.deepBreadth"
              title={t("intel.deepBreadth.title")}
              count={pulseCount}
            >
              <div className="rounded-md border border-slate-800/80 bg-[#090c13] px-3 py-2 font-mono text-[10px] tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                      {t("intel.mp.title")} ({marketPulse.total})
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        marketPulse.regime === "risk_on"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : marketPulse.regime === "risk_off"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-amber-500/15 text-amber-200"
                      }`}
                    >
                      {marketPulse.regime === "risk_on"
                        ? t("intel.mp.riskOn")
                        : marketPulse.regime === "risk_off"
                          ? t("intel.mp.riskOff")
                          : t("intel.mp.mixed")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] text-slate-400">
                    <span className="text-emerald-300">
                      {t("intel.mp.bull")} {marketPulse.bullPct.toFixed(0)}% ({marketPulse.bullCount})
                    </span>
                    <span className="text-slate-300">
                      {t("intel.mp.neutral")} {marketPulse.neutralPct.toFixed(0)}% ({marketPulse.neutralCount})
                    </span>
                    <span className="text-rose-300">
                      {t("intel.mp.bear")} {marketPulse.bearPct.toFixed(0)}% ({marketPulse.bearCount})
                    </span>
                    {marketPulse.avgRsi !== null && (
                      <span className="text-cyan-300">
                        {t("intel.mp.avgRsi")} {marketPulse.avgRsi.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  {marketPulse.bullPct > 0 && (
                    <div className="h-full bg-emerald-400" style={{ width: `${marketPulse.bullPct.toFixed(1)}%` }} />
                  )}
                  {marketPulse.neutralPct > 0 && (
                    <div className="h-full bg-slate-500" style={{ width: `${marketPulse.neutralPct.toFixed(1)}%` }} />
                  )}
                  {marketPulse.bearPct > 0 && (
                    <div className="h-full bg-rose-400" style={{ width: `${marketPulse.bearPct.toFixed(1)}%` }} />
                  )}
                </div>
                {hasBreadth && (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      {ratingBreadth.topGroupLabel && (
                        <span>
                          {ratingBreadth.groupDimension === "sector"
                            ? t("intel.rb.sector")
                            : t("intel.rb.topEx")}{" "}
                          <strong className="text-slate-200">
                            {ratingBreadth.topGroupLabel} {ratingBreadth.topGroupSharePct.toFixed(0)}%
                          </strong>
                          {ratingBreadth.distinctGroups > 1 && (
                            <span className="ml-1 text-slate-500">({ratingBreadth.distinctGroups})</span>
                          )}
                        </span>
                      )}
                      <span>
                        {t("intel.rb.strong")}{" "}
                        <strong className="text-cyan-300">
                          {ratingBreadth.strongConvictionPct.toFixed(0)}%
                        </strong>
                      </span>
                      {ratingBreadth.advancers + ratingBreadth.decliners + ratingBreadth.unchanged > 0 && (
                        <span>
                          {t("intel.rb.movers")}{" "}
                          <strong className="text-emerald-300">{ratingBreadth.advancers}</strong>
                          <span className="text-slate-600">/</span>
                          <strong className="text-rose-300">{ratingBreadth.decliners}</strong>
                        </span>
                      )}
                      {ratingBreadth.moverSpreadPct !== null && (
                        <span className="text-slate-500">
                          {t("intel.rb.spread")} {ratingBreadth.moverSpreadPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    {ratingBreadth.concentrationTier !== "empty" && (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                          ratingBreadth.concentrationTier === "concentrated"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {ratingBreadth.concentrationTier === "concentrated"
                          ? t("intel.rb.concentrated")
                          : t("intel.rb.diversified")}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </CollapsibleAuditSection>
          </div>
        )}

        {tvLoading ? (
          <div className="py-8 text-center font-mono text-xs text-slate-400">
            {t("intel.tvLoading")}
          </div>
        ) : tvRows.length === 0 ? (
          <div className="rounded border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
            {t("intel.emptyTvRows")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                  <th className="py-2 pr-3">Symbol</th>
                  <th className="py-2 pr-3">Price</th>
                  <th className="py-2 pr-3">Chg %</th>
                  <th className="py-2 pr-3">RSI 14</th>
                  <th className="py-2 pr-3">EMA 20</th>
                  <th className="py-2 pr-3">Rating</th>
                  <th className="py-2 text-right">Chart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {tvRows.map((row) => (
                  <tr key={row.symbol} className="hover:bg-slate-800/30">
                    <td className="py-2 pr-3">
                      <div className="font-bold text-slate-100">{row.symbol}</div>
                      <div className="max-w-[220px] truncate font-sans text-[10px] text-slate-400">
                        {row.description}
                      </div>
                    </td>
                    <td className="py-2 pr-3 font-semibold text-slate-100">{formatQuotePrice(row.close)}</td>
                    <td
                      className={`py-2 pr-3 font-semibold ${
                        (row.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {row.changePct !== null ? `${row.changePct >= 0 ? "+" : ""}${row.changePct.toFixed(2)}%` : "—"}
                    </td>
                    <td className="py-2 pr-3 text-slate-300">{row.rsi !== null ? row.rsi.toFixed(1) : "—"}</td>
                    <td className="py-2 pr-3 text-slate-300">{row.ema20 !== null ? row.ema20.toLocaleString() : "—"}</td>
                    <td className="py-2 pr-3">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${ratingBadgeClass(row.rating)}`}>
                        {row.rating.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenTradingViewSymbol?.(row.symbol)}
                        className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2.5 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/30"
                      >
                        <CandlestickChart className="h-3 w-3" /> {t("tv.openChart")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
