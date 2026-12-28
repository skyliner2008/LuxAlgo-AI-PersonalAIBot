import { useI18n } from "../../i18n";
import { computePineCalmar, formatCalmarValue } from "../../pineCalmarPill";
import {
  computePineRegimeDensity,
  formatRegimePct,
  formatTradesPer100,
} from "../../pineRegimeDensity";
import { computePineRecoveryTime } from "../../pineRecoveryTime";
import { computePineTradeClustering } from "../../pineTradeClustering";
import { computePineWinLossStreak } from "../../pineWinLossStreak";

export interface PineDiagnosticsStripRowsProps {
  pineCalmar: ReturnType<typeof computePineCalmar>;
  pineRegime: ReturnType<typeof computePineRegimeDensity>;
  pineRecovery: ReturnType<typeof computePineRecoveryTime>;
  pineClustering: ReturnType<typeof computePineTradeClustering>;
  pineStreak: ReturnType<typeof computePineWinLossStreak>;
}

export function PineDiagnosticsStripRows({
  pineCalmar,
  pineRegime,
  pineRecovery,
  pineClustering,
  pineStreak,
}: PineDiagnosticsStripRowsProps) {
  const { t } = useI18n();
  return (
    <>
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
    </>
  );
}
