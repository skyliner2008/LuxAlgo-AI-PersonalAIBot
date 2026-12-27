import type { Dispatch, SetStateAction } from "react";
import { X } from "lucide-react";
import { useI18n } from "../../i18n";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import {
  computePineSnapshotDelta,
  removePineSnapshot,
  savePineSnapshots,
  type PineRunSnapshot,
} from "../../pineCompare";
import {
  computePineCompareDelta,
  formatDeltaPf,
  formatDeltaPp,
  formatDeltaUsd,
} from "../../pineCompareDelta";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../../pineTearsheet";
import { computePineCalmar, formatCalmarValue } from "../../pineCalmarPill";
import {
  computePineRegimeDensity,
  formatRegimePct,
  formatTradesPer100,
} from "../../pineRegimeDensity";
import { computePineRecoveryTime } from "../../pineRecoveryTime";
import { computePineTradeClustering } from "../../pineTradeClustering";
import { computePineWinLossStreak } from "../../pineWinLossStreak";
import {
  formatLatencyMs,
  savePineLatencyHistory,
  summarizePineLatency,
  type PineLatencySample,
} from "../../pineLatencyHistory";
import { shortSymbolLabel } from "../../recentSymbols";
import type { GlobalAppState } from "../../types";

export interface PineLatencySparklineProps {
  pineLatencyHistory: PineLatencySample[];
  setPineLatencyHistory: Dispatch<SetStateAction<PineLatencySample[]>>;
  pineLatencySummary: ReturnType<typeof summarizePineLatency>;
}

export function PineLatencySparkline({
  pineLatencyHistory,
  setPineLatencyHistory,
  pineLatencySummary,
}: PineLatencySparklineProps) {
  const { t } = useI18n();
  return (
    <>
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
    </>
  );
}

export interface PineTearsheetAndCompareProps {
  state: GlobalAppState;
  pineDiagCount: number;
  pineTearsheet: ReturnType<typeof buildPineBacktestTearsheet>;
  pineSvg: ReturnType<typeof buildEquitySvgGeometry> | null;
  pineCalmar: ReturnType<typeof computePineCalmar>;
  pineRegime: ReturnType<typeof computePineRegimeDensity>;
  pineRecovery: ReturnType<typeof computePineRecoveryTime>;
  pineClustering: ReturnType<typeof computePineTradeClustering>;
  pineStreak: ReturnType<typeof computePineWinLossStreak>;
  pineSnapshots: PineRunSnapshot[];
  setPineSnapshots: Dispatch<SetStateAction<PineRunSnapshot[]>>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function PineTearsheetAndCompare({
  state,
  pineDiagCount,
  pineTearsheet,
  pineSvg,
  pineCalmar,
  pineRegime,
  pineRecovery,
  pineClustering,
  pineStreak,
  pineSnapshots,
  setPineSnapshots,
  onToast,
}: PineTearsheetAndCompareProps) {
  const { t } = useI18n();
  return (
    <>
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
                {pineDiagCount > 0 && (
                  <CollapsibleAuditSection
                    compact
                    storageKey="term.pine.diagnostics"
                    title={t("term.pineDiag.title")}
                    count={pineDiagCount}
                  >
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
                  </CollapsibleAuditSection>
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
    </>
  );
}
