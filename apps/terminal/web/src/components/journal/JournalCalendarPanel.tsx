import { CalendarDays, Clock } from "lucide-react";
import { useI18n } from "../../i18n";
import { formatShortUtcDay, type buildDailyPnlCalendar } from "../../journalCalendar";
import type { computeJournalSessions, TradingSessionId, WeekdayIndex } from "../../journalSessions";
import type { computeJournalMonthly } from "../../journalMonthly";
import { formatSignedUsdCompact, type computeJournalRollingEdge } from "../../journalRolling";
import type { computeJournalHourBlocks } from "../../journalHours";
import type { computeJournalHoldBuckets } from "../../journalHoldBuckets";
import type { computeJournalWeekdaySkew } from "../../journalWeekdaySkew";
import type { GlobalAppState } from "../../types";
import { JournalRollupPanels } from "./JournalRollupPanels";

export interface JournalCalendarPanelProps {
  j: GlobalAppState["journal"];
  calendar: ReturnType<typeof buildDailyPnlCalendar>;
  sessionStats: ReturnType<typeof computeJournalSessions>;
  weekdaySkew: ReturnType<typeof computeJournalWeekdaySkew>;
  monthlyStats: ReturnType<typeof computeJournalMonthly>;
  rollingEdge: ReturnType<typeof computeJournalRollingEdge>;
  hourBlocks: ReturnType<typeof computeJournalHourBlocks>;
  holdBuckets: ReturnType<typeof computeJournalHoldBuckets>;
  dayFilter: string | null;
  setDayFilter: (v: string | null) => void;
  sessionFilter: TradingSessionId | null;
  setSessionFilter: (v: TradingSessionId | null) => void;
  weekdayFilter: WeekdayIndex | null;
  setWeekdayFilter: (v: WeekdayIndex | null) => void;
}

export function JournalCalendarPanel({
  j,
  calendar,
  sessionStats,
  weekdaySkew,
  monthlyStats,
  rollingEdge,
  hourBlocks,
  holdBuckets,
  dayFilter,
  setDayFilter,
  sessionFilter,
  setSessionFilter,
  weekdayFilter,
  setWeekdayFilter,
}: JournalCalendarPanelProps) {
  const { t } = useI18n();
  return (
    <>
        {/* Daily P&L Calendar Strip (UTC) */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDays className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.cal.title")}</h3>
              {calendar.totalDays > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                  <span className="rounded bg-slate-800/90 px-2 py-0.5 text-slate-300">
                    {t("jrn.cal.greenRed")}: <span className="text-emerald-400">{calendar.greenDays}</span>/<span className="text-rose-400">{calendar.redDays}</span>
                  </span>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                    {t("jrn.cal.streak")}: {calendar.currentGreenStreak} ({t("jrn.cal.bestStreak")} {calendar.maxGreenStreak})
                  </span>
                  {calendar.bestDay && (
                    <span className="rounded bg-slate-800/90 px-2 py-0.5 text-emerald-400">
                      {t("jrn.cal.bestDay")}: {formatShortUtcDay(calendar.bestDay.day)} {calendar.bestDay.netPnl >= 0 ? "+" : ""}${calendar.bestDay.netPnl.toFixed(0)}
                    </span>
                  )}
                  {calendar.worstDay && calendar.worstDay.netPnl < 0 && (
                    <span className="rounded bg-slate-800/90 px-2 py-0.5 text-rose-400">
                      {t("jrn.cal.worstDay")}: {formatShortUtcDay(calendar.worstDay.day)} ${calendar.worstDay.netPnl.toFixed(0)}
                    </span>
                  )}
                </div>
              )}
            </div>
            {dayFilter && (
              <button
                type="button"
                onClick={() => setDayFilter(null)}
                className="shrink-0 whitespace-nowrap rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10.5px] text-cyan-200 hover:bg-cyan-500/25"
              >
                {t("jrn.cal.activeDay")}: {dayFilter} · {t("jrn.cal.clearDay")}
              </button>
            )}
          </div>
          {calendar.days.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
              {t("jrn.cal.empty")}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {calendar.days.map((d) => {
                const active = dayFilter === d.day;
                const ratio = calendar.maxAbsDayPnl > 0 ? Math.min(1, Math.abs(d.netPnl) / calendar.maxAbsDayPnl) : 0;
                const isGreen = d.netPnl > 1e-9;
                const isRed = d.netPnl < -1e-9;
                const bgStyle = isGreen
                  ? { backgroundColor: `rgba(16, 185, 129, ${(0.14 + ratio * 0.34).toFixed(2)})` }
                  : isRed
                    ? { backgroundColor: `rgba(244, 63, 94, ${(0.14 + ratio * 0.34).toFixed(2)})` }
                    : undefined;
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => setDayFilter(active ? null : d.day)}
                    style={bgStyle}
                    title={`${d.day} · ${d.netPnl >= 0 ? "+" : ""}$${d.netPnl.toFixed(2)} · W:${d.wins} L:${d.losses}`}
                    className={`min-w-[68px] rounded-md border px-2 py-1.5 text-left font-mono text-[10px] tabular-nums transition ${
                      active
                        ? "border-cyan-400 ring-1 ring-cyan-400/60"
                        : isGreen
                          ? "border-emerald-500/35 hover:border-emerald-400"
                          : isRed
                            ? "border-rose-500/35 hover:border-rose-400"
                            : "border-slate-700 bg-slate-800/50 hover:border-slate-500"
                    }`}
                  >
                    <div className="text-[9.5px] text-slate-300">{formatShortUtcDay(d.day)}</div>
                    <div className={`font-bold ${isGreen ? "text-emerald-200" : isRed ? "text-rose-200" : "text-slate-300"}`}>
                      {d.netPnl >= 0 ? "+" : ""}${d.netPnl.toFixed(0)}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {d.trades}{t("jrn.cal.tradesSuffix")}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Session & Day-of-Week Performance Breakdown */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Clock className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.sess.title")}</h3>
              <span className="rounded bg-slate-800/90 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                {t("jrn.sess.subtitle")}
              </span>
              {sessionStats.bestSession && (
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  {t("jrn.sess.best")}: {t(`jrn.sess.${sessionStats.bestSession.session}`)}{" "}
                  {sessionStats.bestSession.netPnl >= 0 ? "+" : ""}${sessionStats.bestSession.netPnl.toFixed(0)}
                </span>
              )}
            </div>
            {(sessionFilter !== null || weekdayFilter !== null) && (
              <button
                type="button"
                onClick={() => {
                  setSessionFilter(null);
                  setWeekdayFilter(null);
                }}
                className="shrink-0 whitespace-nowrap rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10.5px] text-cyan-200 hover:bg-cyan-500/25"
              >
                {t("jrn.sess.filterLabel")}:{" "}
                {[
                  sessionFilter ? t(`jrn.sess.${sessionFilter}`) : null,
                  weekdayFilter !== null
                    ? t(`jrn.sess.day.${sessionStats.weekdays.find((w) => w.weekday === weekdayFilter)?.key ?? "mon"}`)
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · {t("jrn.sess.clear")}
              </button>
            )}
          </div>

          {sessionStats.closedTrades === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
              {t("jrn.sess.empty")}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {sessionStats.sessions.map((row) => {
                  const active = sessionFilter === row.session;
                  const maxRef = Math.max(1, sessionStats.maxAbsSessionPnl);
                  const barPct = row.trades === 0 ? 0 : Math.min(100, Math.max(4, (Math.abs(row.netPnl) / maxRef) * 100));
                  return (
                    <button
                      key={row.session}
                      type="button"
                      disabled={row.trades === 0}
                      onClick={() => setSessionFilter(active ? null : row.session)}
                      className={`rounded-lg border p-2.5 text-left font-mono text-xs tabular-nums transition disabled:cursor-default disabled:opacity-50 ${
                        active
                          ? "border-cyan-400 bg-cyan-950/25 ring-1 ring-cyan-400/50"
                          : "border-slate-800/90 bg-[#090c13] hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-xs font-semibold text-slate-100">
                          {t(`jrn.sess.${row.session}`)}{" "}
                          <span className="font-mono text-[9.5px] font-normal text-slate-500">{row.hoursLabel}</span>
                        </span>
                        <span
                          className={`font-bold ${
                            row.trades === 0
                              ? "text-slate-500"
                              : row.netPnl >= 0
                                ? "text-emerald-400"
                                : "text-rose-400"
                          }`}
                        >
                          {row.trades === 0 ? "—" : `${row.netPnl >= 0 ? "+" : ""}$${row.netPnl.toFixed(0)}`}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          {row.trades}
                          {t("jrn.sess.trades")} ({row.wins}/{row.losses}/{row.breakevens})
                        </span>
                        <span>
                          {t("jrn.sess.wr")} {row.winRatePct !== null ? `${row.winRatePct.toFixed(0)}%` : "—"} · PF{" "}
                          {row.profitFactorInfinite ? "∞" : row.profitFactor !== null ? row.profitFactor.toFixed(2) : "—"}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        {barPct > 0 && (
                          <div
                            className={`h-full rounded-full ${row.netPnl >= 0 ? "bg-emerald-500" : "bg-rose-500"}`}
                            style={{ width: `${barPct}%` }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                {sessionStats.weekdays.map((row) => {
                  const active = weekdayFilter === row.weekday;
                  const ratio = sessionStats.maxAbsWeekdayPnl > 0 ? Math.min(1, Math.abs(row.netPnl) / sessionStats.maxAbsWeekdayPnl) : 0;
                  const isGreen = row.trades > 0 && row.netPnl > 1e-9;
                  const isRed = row.trades > 0 && row.netPnl < -1e-9;
                  const bgStyle = isGreen
                    ? { backgroundColor: `rgba(16, 185, 129, ${(0.10 + ratio * 0.28).toFixed(2)})` }
                    : isRed
                      ? { backgroundColor: `rgba(244, 63, 94, ${(0.10 + ratio * 0.28).toFixed(2)})` }
                      : undefined;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      disabled={row.trades === 0}
                      style={bgStyle}
                      onClick={() => setWeekdayFilter(active ? null : row.weekday)}
                      className={`rounded-md border px-2 py-1.5 text-left font-mono text-[10px] tabular-nums transition disabled:cursor-default disabled:opacity-45 ${
                        active
                          ? "border-cyan-400 ring-1 ring-cyan-400/60"
                          : isGreen
                            ? "border-emerald-500/35 hover:border-emerald-400"
                            : isRed
                              ? "border-rose-500/35 hover:border-rose-400"
                              : "border-slate-800 bg-[#090c13]"
                      }`}
                    >
                      <div className="font-sans text-[10px] font-semibold text-slate-300">
                        {t(`jrn.sess.day.${row.key}`)}
                      </div>
                      <div className={`font-bold ${isGreen ? "text-emerald-200" : isRed ? "text-rose-200" : "text-slate-400"}`}>
                        {row.trades === 0 ? "—" : `${row.netPnl >= 0 ? "+" : ""}$${row.netPnl.toFixed(0)}`}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {row.trades}
                        {t("jrn.sess.trades")}
                        {row.winRatePct !== null ? ` · ${row.winRatePct.toFixed(0)}%` : ""}
                      </div>
                    </button>
                  );
                })}
              </div>

              {weekdaySkew.activeDays > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                    {weekdaySkew.bestExpDay && (
                      <span>
                        {t("jrn.dow.bestExp")}{" "}
                        <strong className="text-emerald-300">
                          {weekdaySkew.bestExpDay.key === "mon"
                            ? t("jrn.sess.day.mon")
                            : weekdaySkew.bestExpDay.key === "tue"
                              ? t("jrn.sess.day.tue")
                              : weekdaySkew.bestExpDay.key === "wed"
                                ? t("jrn.sess.day.wed")
                                : weekdaySkew.bestExpDay.key === "thu"
                                  ? t("jrn.sess.day.thu")
                                  : weekdaySkew.bestExpDay.key === "fri"
                                    ? t("jrn.sess.day.fri")
                                    : weekdaySkew.bestExpDay.key === "sat"
                                      ? t("jrn.sess.day.sat")
                                      : t("jrn.sess.day.sun")}{" "}
                          {formatSignedUsdCompact(weekdaySkew.bestExpDay.expectancyUsd)}
                        </strong>
                      </span>
                    )}
                    {weekdaySkew.worstExpDay && (
                      <span>
                        {t("jrn.dow.worstExp")}{" "}
                        <strong className="text-rose-300">
                          {weekdaySkew.worstExpDay.key === "mon"
                            ? t("jrn.sess.day.mon")
                            : weekdaySkew.worstExpDay.key === "tue"
                              ? t("jrn.sess.day.tue")
                              : weekdaySkew.worstExpDay.key === "wed"
                                ? t("jrn.sess.day.wed")
                                : weekdaySkew.worstExpDay.key === "thu"
                                  ? t("jrn.sess.day.thu")
                                  : weekdaySkew.worstExpDay.key === "fri"
                                    ? t("jrn.sess.day.fri")
                                    : weekdaySkew.worstExpDay.key === "sat"
                                      ? t("jrn.sess.day.sat")
                                      : t("jrn.sess.day.sun")}{" "}
                          {formatSignedUsdCompact(weekdaySkew.worstExpDay.expectancyUsd)}
                        </strong>
                      </span>
                    )}
                    {weekdaySkew.midweek.trades > 0 && (
                      <span>
                        {t("jrn.dow.midweek")}{" "}
                        <strong className={weekdaySkew.midweek.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {formatSignedUsdCompact(weekdaySkew.midweek.netPnl)}
                        </strong>
                      </span>
                    )}
                    {weekdaySkew.edgeDays.trades > 0 && (
                      <span>
                        {t("jrn.dow.edge")}{" "}
                        <strong className={weekdaySkew.edgeDays.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {formatSignedUsdCompact(weekdaySkew.edgeDays.netPnl)}
                        </strong>
                      </span>
                    )}
                    {weekdaySkew.weekend.trades > 0 && (
                      <span>
                        {t("jrn.dow.weekend")}{" "}
                        <strong className={weekdaySkew.weekend.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {formatSignedUsdCompact(weekdaySkew.weekend.netPnl)}
                        </strong>
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                      weekdaySkew.skewTier === "concentrated"
                        ? "bg-amber-500/20 text-amber-200"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {weekdaySkew.skewTier === "concentrated"
                      ? `${t("jrn.dow.conc")} ${weekdaySkew.topProfitSharePct.toFixed(0)}%`
                      : t("jrn.dow.broad")}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <JournalRollupPanels
          monthlyStats={monthlyStats}
          rollingEdge={rollingEdge}
          hourBlocks={hourBlocks}
          holdBuckets={holdBuckets}
        />

    </>
  );
}

