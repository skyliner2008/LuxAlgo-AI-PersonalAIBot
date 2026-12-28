import { CalendarDays, Clock, TrendingUp } from "lucide-react";
import { useI18n } from "../../i18n";
import type { computeJournalMonthly } from "../../journalMonthly";
import { formatSignedDeltaPts, formatSignedUsdCompact, type computeJournalRollingEdge } from "../../journalRolling";
import type { computeJournalHourBlocks } from "../../journalHours";
import type { computeJournalHoldBuckets } from "../../journalHoldBuckets";

export interface JournalRollupPanelsProps {
  monthlyStats: ReturnType<typeof computeJournalMonthly>;
  rollingEdge: ReturnType<typeof computeJournalRollingEdge>;
  hourBlocks: ReturnType<typeof computeJournalHourBlocks>;
  holdBuckets: ReturnType<typeof computeJournalHoldBuckets>;
}

export function JournalRollupPanels({
  monthlyStats,
  rollingEdge,
  hourBlocks,
  holdBuckets,
}: JournalRollupPanelsProps) {
  const { t } = useI18n();
  return (
    <>
        {/* Monthly Rollup & Prop-Firm Best-Day Consistency Rule */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.mon.title")}</h3>
              <span className="font-mono text-[10px] text-slate-500">{t("jrn.mon.ruleHint")}</span>
            </div>
            {monthlyStats.closedTrades > 0 && (
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                  monthlyStats.overallConsistencyStatus === "pass"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : monthlyStats.overallConsistencyStatus === "warn"
                      ? "bg-amber-500/15 text-amber-300"
                      : monthlyStats.overallConsistencyStatus === "breach"
                        ? "bg-rose-500/15 text-rose-300"
                        : "bg-slate-800 text-slate-400"
                }`}
              >
                {monthlyStats.overallConsistencyStatus === "pass"
                  ? t("jrn.mon.pass")
                  : monthlyStats.overallConsistencyStatus === "warn"
                    ? t("jrn.mon.warn")
                    : monthlyStats.overallConsistencyStatus === "breach"
                      ? t("jrn.mon.breach")
                      : t("jrn.mon.noProfit")}
                {monthlyStats.overallBestDaySharePct !== null
                  ? ` · ${monthlyStats.overallBestDaySharePct.toFixed(1)}%`
                  : ""}
              </span>
            )}
          </div>
          {monthlyStats.months.length === 0 ? (
            <div className="text-xs text-slate-500">{t("jrn.mon.empty")}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left font-mono text-[11px] tabular-nums">
                <thead className="border-b border-slate-800 text-[10px] text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-2 font-medium">{t("jrn.mon.colMonth")}</th>
                    <th className="px-2 py-1.5 text-right font-medium">{t("jrn.mon.colNet")}</th>
                    <th className="px-2 py-1.5 text-right font-medium">{t("jrn.mon.colTrades")}</th>
                    <th className="px-2 py-1.5 text-right font-medium">{t("jrn.mon.colDays")}</th>
                    <th className="px-2 py-1.5 text-right font-medium">{t("jrn.mon.colBestDay")}</th>
                    <th className="py-1.5 pl-2 text-right font-medium">{t("jrn.mon.colShare")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {monthlyStats.months.map((row) => (
                    <tr key={row.month} className="hover:bg-slate-800/30">
                      <td className="py-1.5 pr-2 font-semibold text-slate-200">{row.month}</td>
                      <td
                        className={`px-2 py-1.5 text-right font-bold ${
                          row.netPnl >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {row.netPnl >= 0 ? "+" : "-"}${Math.abs(row.netPnl).toFixed(2)}
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300">
                        {row.trades} ({row.winRatePct !== null ? `${row.winRatePct.toFixed(0)}%` : "—"})
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-400">{row.tradingDays}</td>
                      <td className="px-2 py-1.5 text-right text-slate-300">
                        {row.bestDayKey ? `${row.bestDayKey.slice(5)} ` : ""}
                        <span className={row.bestDayPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {row.bestDayPnl >= 0 ? "+" : "-"}${Math.abs(row.bestDayPnl).toFixed(0)}
                        </span>
                      </td>
                      <td className="py-1.5 pl-2 text-right">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                            row.consistencyStatus === "pass"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : row.consistencyStatus === "warn"
                                ? "bg-amber-500/15 text-amber-300"
                                : row.consistencyStatus === "breach"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {row.bestDaySharePct !== null ? `${row.bestDaySharePct.toFixed(1)}%` : "—"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Rolling-10 Edge Drift Indicator */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.roll.title")}</h3>
              <span className="font-mono text-[10px] text-slate-500">
                {t("jrn.roll.vsLifetime")} ({rollingEdge.rolling.trades}/{rollingEdge.baseline.trades})
              </span>
            </div>
            <span
              className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                rollingEdge.status === "improving"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : rollingEdge.status === "fading"
                    ? "bg-rose-500/15 text-rose-300"
                    : rollingEdge.status === "steady"
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "bg-slate-800 text-slate-400"
              }`}
            >
              {rollingEdge.status === "improving"
                ? t("jrn.roll.improving")
                : rollingEdge.status === "fading"
                  ? t("jrn.roll.fading")
                  : rollingEdge.status === "steady"
                    ? t("jrn.roll.steady")
                    : t("jrn.roll.insufficient")}
            </span>
          </div>
          {rollingEdge.status === "insufficient" ? (
            <div className="text-xs text-slate-500">{t("jrn.roll.empty")}</div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 font-mono text-[11px] tabular-nums">
              <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-500">{t("jrn.roll.winRate")}</div>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-semibold text-slate-100">
                    {rollingEdge.rolling.winRatePct !== null
                      ? `${rollingEdge.rolling.winRatePct.toFixed(1)}%`
                      : "—"}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                      (rollingEdge.winRateDeltaPts ?? 0) > 1e-9
                        ? "bg-emerald-500/15 text-emerald-300"
                        : (rollingEdge.winRateDeltaPts ?? 0) < -1e-9
                          ? "bg-rose-500/15 text-rose-300"
                          : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {formatSignedDeltaPts(rollingEdge.winRateDeltaPts)}
                  </span>
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {t("jrn.roll.baseline")}:{" "}
                  {rollingEdge.baseline.winRatePct !== null
                    ? `${rollingEdge.baseline.winRatePct.toFixed(1)}%`
                    : "—"}
                </div>
              </div>
              <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-500">{t("jrn.roll.expectancy")}</div>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-semibold text-slate-100">
                    {formatSignedUsdCompact(rollingEdge.rolling.expectancyUsd)}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                      (rollingEdge.expectancyDeltaUsd ?? 0) > 1e-9
                        ? "bg-emerald-500/15 text-emerald-300"
                        : (rollingEdge.expectancyDeltaUsd ?? 0) < -1e-9
                          ? "bg-rose-500/15 text-rose-300"
                          : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {formatSignedUsdCompact(rollingEdge.expectancyDeltaUsd)}
                  </span>
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {t("jrn.roll.baseline")}: {formatSignedUsdCompact(rollingEdge.baseline.expectancyUsd)}
                </div>
              </div>
              <div className="rounded border border-slate-800/80 bg-slate-950/60 p-2.5">
                <div className="text-[10px] text-slate-500">{t("jrn.roll.windowNet")}</div>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      rollingEdge.rolling.netPnl > 1e-9
                        ? "text-emerald-300"
                        : rollingEdge.rolling.netPnl < -1e-9
                          ? "text-rose-300"
                          : "text-slate-200"
                    }`}
                  >
                    {formatSignedUsdCompact(rollingEdge.rolling.netPnl)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    PF{" "}
                    {rollingEdge.rolling.profitFactorInfinite
                      ? "∞"
                      : rollingEdge.rolling.profitFactor !== null
                        ? rollingEdge.rolling.profitFactor.toFixed(2)
                        : "—"}
                  </span>
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {rollingEdge.rolling.wins}W / {rollingEdge.rolling.losses}L / {rollingEdge.rolling.breakevens}BE
                </div>
              </div>
            </div>
          )}
        </div>

        {/* UTC 6-Hour Block Performance Heatmap */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.hr.title")}</h3>
              <span className="font-mono text-[10px] text-slate-500">{t("jrn.hr.hint")}</span>
            </div>
          </div>
          {hourBlocks.totalClosed === 0 ? (
            <div className="text-xs text-slate-500">{t("jrn.hr.empty")}</div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 font-mono text-[11px] tabular-nums">
              {hourBlocks.blocks.map((block) => {
                const isBest = hourBlocks.bestBlock === block.id;
                const isWorst = hourBlocks.worstBlock === block.id;
                const tone =
                  block.trades === 0
                    ? "text-slate-500"
                    : block.netPnlUsd > 1e-9
                      ? "text-emerald-300"
                      : block.netPnlUsd < -1e-9
                        ? "text-rose-300"
                        : "text-slate-300";
                const barTone =
                  block.netPnlUsd > 1e-9
                    ? "bg-emerald-400"
                    : block.netPnlUsd < -1e-9
                      ? "bg-rose-400"
                      : "bg-slate-600";
                return (
                  <div
                    key={block.id}
                    className={`rounded border p-2.5 ${
                      isBest
                        ? "border-emerald-500/40 bg-emerald-500/5"
                        : isWorst
                          ? "border-rose-500/40 bg-rose-500/5"
                          : "border-slate-800/80 bg-slate-950/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-semibold text-slate-300">{block.label}</span>
                      {isBest ? (
                        <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[8.5px] font-bold text-emerald-300">
                          {t("jrn.hr.best")}
                        </span>
                      ) : isWorst ? (
                        <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                          {t("jrn.hr.worst")}
                        </span>
                      ) : null}
                    </div>
                    <div className={`mt-1 text-sm font-bold ${tone}`}>
                      {block.trades > 0 ? formatSignedUsdCompact(block.netPnlUsd) : "—"}
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                      <div className={`h-full rounded-full ${barTone}`} style={{ width: `${block.intensityPct.toFixed(0)}%` }} />
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      {block.trades}t · {block.winRatePct !== null ? `${block.winRatePct.toFixed(0)}% WR` : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Hold-Duration Bucket Performance Strip */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-100">{t("jrn.hold.title")}</span>
              <span className="font-mono text-[10px] text-slate-500">{t("jrn.hold.hint")}</span>
            </div>
          </div>
          {holdBuckets.totalClosed === 0 ? (
            <div className="text-xs text-slate-500">{t("jrn.hold.empty")}</div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 font-mono text-[11px] tabular-nums">
              {holdBuckets.buckets.map((bucket) => {
                const isBest = holdBuckets.bestBucket === bucket.id;
                const isWorst = holdBuckets.worstBucket === bucket.id;
                const tone =
                  bucket.trades === 0
                    ? "text-slate-500"
                    : bucket.netPnlUsd > 1e-9
                      ? "text-emerald-300"
                      : bucket.netPnlUsd < -1e-9
                        ? "text-rose-300"
                        : "text-slate-300";
                return (
                  <div
                    key={bucket.id}
                    className={`rounded border p-2.5 ${
                      isBest
                        ? "border-emerald-500/40 bg-emerald-500/5"
                        : isWorst
                          ? "border-rose-500/40 bg-rose-500/5"
                          : "border-slate-800/80 bg-slate-950/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="font-semibold text-slate-300">{bucket.label}</span>
                      {isBest ? (
                        <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[8.5px] font-bold text-emerald-300">
                          {t("jrn.hr.best")}
                        </span>
                      ) : isWorst ? (
                        <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                          {t("jrn.hr.worst")}
                        </span>
                      ) : null}
                    </div>
                    <div className={`mt-1 text-sm font-bold ${tone}`}>
                      {bucket.trades > 0 ? formatSignedUsdCompact(bucket.netPnlUsd) : "—"}
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      {bucket.trades}t · {bucket.winRatePct !== null ? `${bucket.winRatePct.toFixed(0)}% WR` : "—"}
                      {bucket.avgPnlUsd !== null ? ` · ${t("jrn.hold.avg")} ${formatSignedUsdCompact(bucket.avgPnlUsd)}` : ""}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
    </>
  );
}
