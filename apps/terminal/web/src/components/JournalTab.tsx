import { useMemo, useState } from "react";
import { Award, BarChart3, BookOpen, CalendarDays, Clock, Download, FileSpreadsheet, Plus, Tag, TrendingUp, Upload, X } from "lucide-react";
import { api } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { buildJournalEquitySvg, computeSymbolBreakdown } from "../journalAnalytics";
import { buildDailyPnlCalendar, filterTradesByUtcDay, formatShortUtcDay } from "../journalCalendar";
import {
  computeJournalSessions,
  filterTradesBySessionAndWeekday,
  type TradingSessionId,
  type WeekdayIndex,
} from "../journalSessions";
import { computeJournalStreaks } from "../journalStreaks";
import { computeJournalMonthly } from "../journalMonthly";
import {
  computeJournalRollingEdge,
  formatSignedDeltaPts,
  formatSignedUsdCompact,
} from "../journalRolling";
import { computeJournalHourBlocks } from "../journalHours";
import { computeJournalHoldBuckets } from "../journalHoldBuckets";
import {
  computeJournalDrawdownDuration,
  formatUnderwaterSpan,
} from "../journalDrawdownDuration";
import { rankSymbolsByExpectancy } from "../journalSymbolRank";
import { computeJournalSideSplit, formatSideProfitFactor } from "../journalSideSplit";
import { auditJournalOutliers } from "../journalOutlierAudit";
import { evaluateJournalFeeDrag } from "../journalFeeDrag";
import { evaluateJournalPfStability } from "../journalPfStability";
import { computeJournalHoldEfficiency } from "../journalHoldEfficiency";
import { computeJournalWeekdaySkew } from "../journalWeekdaySkew";
import { computeJournalSizingDiscipline } from "../journalSizingDiscipline";
import { computeJournalMistakeCost } from "../journalMistakeCost";
import { JournalDiagnosticsSection } from "./journal/JournalDiagnosticsSection";
import { JournalCalendarPanel } from "./journal/JournalCalendarPanel";
import { JournalTradesTable } from "./journal/JournalTradesTable";
import {
  PRESET_SETUP_TAGS,
  addCustomTag,
  computeTagPerformance,
  countTradesByTag,
  filterTradesByTag,
  formatFilteredTradesCsv,
  getTradeTags,
  toggleTag,
} from "../journalTags";
import type { GlobalAppState } from "../types";

interface JournalTabProps {
  state: GlobalAppState;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

const EDGE_LABELS: Array<{ key: keyof GlobalAppState["journal"]["edgeScore"]["components"]; labelKey: TranslationKey; weight: number }> = [
  { key: "winRate", labelKey: "jrn.edge.winRate", weight: 15 },
  { key: "profitFactor", labelKey: "jrn.edge.profitFactor", weight: 25 },
  { key: "avgWinLoss", labelKey: "jrn.edge.avgWinLoss", weight: 20 },
  { key: "drawdown", labelKey: "jrn.edge.drawdown", weight: 15 },
  { key: "recovery", labelKey: "jrn.edge.recovery", weight: 10 },
  { key: "consistency", labelKey: "jrn.edge.consistency", weight: 15 },
];

export function JournalTab({ state, onRefresh, onToast }: JournalTabProps) {
  const { t } = useI18n();
  const j = state.journal;
  const m = j.metrics;
  const edge = j.edgeScore;

  const [csvText, setCsvText] = useState("");
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [tagDraft, setTagDraft] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [symbolFilter, setSymbolFilter] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [dayFilter, setDayFilter] = useState<string | null>(null);
  const [sessionFilter, setSessionFilter] = useState<TradingSessionId | null>(null);
  const [weekdayFilter, setWeekdayFilter] = useState<WeekdayIndex | null>(null);

  const fmtTradePrice = (price: number): string =>
    `$${Math.abs(price) > 0 && Math.abs(price) < 10 ? price.toFixed(5) : price.toFixed(2)}`;

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const csv = await api.exportJournalCsv();
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "luxalgo-journal-executions.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast("ok", `${t("jrn.exportOk")} (${j.executionCount})`);
    } catch (e) {
      onToast("err", `${t("jrn.exportErr")}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async () => {
    if (!csvText.trim()) return;
    setImporting(true);
    try {
      const res = await api.importJournalCsv(csvText);
      const dupes = res.report.duplicateCount ?? 0;
      if (res.report.insertedCount > 0) {
        const msg = t("jrn.importOk")
          .replace("{n}", String(res.report.insertedCount))
          .replace("{fmt}", res.report.formatName ?? "auto-detect");
        onToast("ok", dupes > 0 ? `${msg} (${dupes} dupes)` : msg);
        setCsvText("");
        await onRefresh();
      } else if (dupes > 0) {
        onToast("warn", t("jrn.importDupes").replace("{d}", String(dupes)));
      } else {
        onToast("warn", res.report.errors[0] ?? t("jrn.importEmpty"));
      }
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const equityModel = useMemo(() => buildJournalEquitySvg(j.equityCurve, 560, 140), [j.equityCurve]);
  const calendar = useMemo(() => buildDailyPnlCalendar(j.trades, 30), [j.trades]);
  const sessionStats = useMemo(() => computeJournalSessions(j.trades), [j.trades]);
  const weekdaySkew = useMemo(
    () => computeJournalWeekdaySkew(sessionStats.weekdays),
    [sessionStats.weekdays],
  );
  const monthlyStats = useMemo(() => computeJournalMonthly(j.trades, 6), [j.trades]);
  const rollingEdge = useMemo(() => computeJournalRollingEdge(j.trades, 10), [j.trades]);
  const hourBlocks = useMemo(() => computeJournalHourBlocks(j.trades), [j.trades]);
  const holdBuckets = useMemo(() => computeJournalHoldBuckets(j.trades), [j.trades]);
  const ddDuration = useMemo(() => computeJournalDrawdownDuration(j.equityCurve), [j.equityCurve]);
  const sideSplit = useMemo(() => computeJournalSideSplit(j.trades, 2), [j.trades]);
  const outlierAudit = useMemo(() => auditJournalOutliers(j.trades), [j.trades]);
  const sizingAudit = useMemo(() => computeJournalSizingDiscipline(j.trades), [j.trades]);
  const mistakeCost = useMemo(() => computeJournalMistakeCost(j.trades), [j.trades]);
  const feeDrag = useMemo(
    () =>
      evaluateJournalFeeDrag({
        closedTrades: j.metrics.closedTrades,
        feesUsd: j.metrics.fees,
        grossPnlUsd: j.metrics.grossPnl,
        netPnlUsd: j.metrics.netPnl,
        grossProfitUsd: outlierAudit.grossProfit,
        dailyStats: j.dailyStats,
      }),
    [j.metrics.closedTrades, j.metrics.fees, j.metrics.grossPnl, j.metrics.netPnl, outlierAudit.grossProfit, j.dailyStats],
  );
  const pfStability = useMemo(() => evaluateJournalPfStability(j.trades), [j.trades]);
  const holdEfficiency = useMemo(() => computeJournalHoldEfficiency(j.trades), [j.trades]);
  const streaks = useMemo(
    () => computeJournalStreaks(j.trades, { overrideMaxDrawdown: m.maxDrawdown }),
    [j.trades, m.maxDrawdown],
  );
  const symbolRows = useMemo(() => computeSymbolBreakdown(j.trades), [j.trades]);
  const symbolRank = useMemo(() => rankSymbolsByExpectancy(symbolRows, 2), [symbolRows]);
  const maxAbsSymPnl = useMemo(
    () => Math.max(1, ...symbolRows.map((r) => Math.abs(r.netPnl))),
    [symbolRows],
  );
  const hoveredPoint =
    hoverIdx !== null && equityModel ? (equityModel.points[hoverIdx] ?? null) : null;
  const tagCounts = useMemo(() => countTradesByTag(j.trades), [j.trades]);
  const tagPerfRows = useMemo(() => computeTagPerformance(j.trades), [j.trades]);
  const hasActiveFilter =
    symbolFilter !== null ||
    tagFilter !== null ||
    dayFilter !== null ||
    sessionFilter !== null ||
    weekdayFilter !== null;
  const visibleTrades = useMemo(() => {
    const bySym = symbolFilter
      ? j.trades.filter((tr) => tr.symbol.trim().toUpperCase() === symbolFilter)
      : j.trades;
    const byDay = filterTradesByUtcDay(bySym, dayFilter);
    const bySess = filterTradesBySessionAndWeekday(byDay, sessionFilter, weekdayFilter);
    return filterTradesByTag(bySess, tagFilter);
  }, [j.trades, symbolFilter, dayFilter, sessionFilter, weekdayFilter, tagFilter]);

  const handleAddCustomTag = () => {
    const res = addCustomTag(tagDraft, customTagInput);
    if (!res.ok) {
      setTagError(t(`jrn.tags.err.${res.reason}`));
      return;
    }
    setTagDraft(res.tags);
    setCustomTagInput("");
    setTagError(null);
  };

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Top Row: Edge Score v2 + Core Metrics */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Edge Score v2 Card */}
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Award className="h-4 w-4 shrink-0 text-emerald-400" />
                <h3 className="truncate whitespace-nowrap text-sm font-semibold text-slate-100">{t("jrn.edgeScore")} v{edge.version}</h3>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono text-[9.5px] text-slate-400">@luxalgo/journal-core</span>
            </div>

            <div className="mt-3 flex items-baseline gap-3">
              <div className="font-mono text-4xl font-bold tabular-nums text-emerald-400">
                {edge.score !== null ? edge.score.toFixed(1) : "—"}
              </div>
              <div className="text-xs text-slate-400">
                {edge.score !== null
                  ? t("jrn.composite")
                  : `${t("jrn.needMore")} (${edge.closedTrades}/5)`}
              </div>
            </div>

            <div className="mt-3 space-y-1.5">
              {EDGE_LABELS.map((item) => {
                const val = edge.components[item.key] ?? 0;
                const isZeroDdNeutral =
                  item.key === "drawdown" && m.maxDrawdown === 0 && m.maxDrawdownPct === null;
                return (
                  <div
                    key={item.key}
                    className="text-[11px]"
                    title={isZeroDdNeutral ? t("jrn.edge.zeroDdNote") : undefined}
                  >
                    <div className="mb-0.5 flex justify-between gap-2 text-slate-400">
                      <span className="truncate">
                        {t(item.labelKey)} <span className="text-slate-600">({item.weight}%)</span>
                        {isZeroDdNeutral && (
                          <span className="ml-1 rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-amber-300/90">
                            {t("jrn.edge.neutralBadge")}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono text-slate-200">{val.toFixed(0)}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400"
                        style={{ width: `${Math.min(100, Math.max(0, val))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {m.closedTrades > 0 && m.maxDrawdown === 0 && m.maxDrawdownPct === null && (
              <div className="mt-3 rounded border border-slate-800/90 bg-[#090c13] px-2.5 py-1.5 text-[10.5px] leading-snug text-slate-400">
                {t("jrn.edge.zeroDdNote")}
              </div>
            )}
          </div>

          {/* Metrics & Equity Curve */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0d121c] p-4 lg:col-span-2">
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">
                  {t("jrn.perfTitle")} ({j.executionCount} → {m.totalTrades})
                </h3>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  {t("jrn.liveSync")}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono">
                  <div className="text-[10px] text-slate-400">{t("jrn.netPnl")}</div>
                  <div className={`mt-1 text-base font-bold ${m.netPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {m.netPnl >= 0 ? "+" : ""}${m.netPnl.toFixed(2)}
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono">
                  <div className="text-[10px] text-slate-400">{t("jrn.winRate")}</div>
                  <div className="mt-1 text-base font-bold text-slate-100">
                    {m.winRate !== null ? `${(m.winRate * 100).toFixed(1)}%` : "—"}
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono">
                  <div className="text-[10px] text-slate-400">{t("jrn.profitFactor")}</div>
                  <div className="mt-1 text-base font-bold text-cyan-300">
                    {m.profitFactorIsInfinite ? "∞" : m.profitFactor !== null ? m.profitFactor.toFixed(2) : "—"}
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono">
                  <div className="text-[10px] text-slate-400">{t("jrn.maxDd")}</div>
                  <div className="mt-1 text-base font-bold text-rose-300">
                    ${m.maxDrawdown.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Cumulative Equity Curve (Peak & Max-DD Markers) */}
            <div className="mt-4 rounded border border-slate-800/80 bg-[#090c13] p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 text-slate-400">
                  <span className="font-medium">{t("jrn.equityCurve")}</span>
                  {equityModel && (
                    <>
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-300">
                        {t("jrn.peakLabel")}: {equityModel.peakValue >= 0 ? "+" : ""}${equityModel.peakValue.toFixed(2)}
                      </span>
                      {equityModel.maxDrawdownUsd > 0 && (
                        <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-rose-300">
                          {t("jrn.ddTroughLabel")}: -${equityModel.maxDrawdownUsd.toFixed(2)}
                        </span>
                      )}
                    </>
                  )}
                </div>
                {hoveredPoint && (
                  <span className="font-mono text-[10px] tabular-nums text-cyan-200">
                    {hoveredPoint.t.slice(0, 10)} · {hoveredPoint.cumNetPnl >= 0 ? "+" : ""}${hoveredPoint.cumNetPnl.toFixed(2)} · {t("jrn.ddFromPeak")}: -${hoveredPoint.drawdownUsd.toFixed(2)}
                  </span>
                )}
              </div>
              {!equityModel ? (
                <div className="flex h-24 items-center justify-center text-xs text-slate-500">
                  {t("jrn.closeTwoTrades")}
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${equityModel.width} ${equityModel.height}`}
                  className="h-32 w-full"
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  <defs>
                    <linearGradient id="jrnEqFill" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={equityModel.isPositive ? "#10b981" : "#f43f5e"}
                        stopOpacity="0.28"
                      />
                      <stop
                        offset="100%"
                        stopColor={equityModel.isPositive ? "#10b981" : "#f43f5e"}
                        stopOpacity="0.02"
                      />
                    </linearGradient>
                  </defs>
                  <line
                    x1="12"
                    x2={equityModel.width - 12}
                    y1={equityModel.baselineY}
                    y2={equityModel.baselineY}
                    stroke="#334155"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <path d={equityModel.areaPath} fill="url(#jrnEqFill)" />
                  <path
                    d={equityModel.linePath}
                    fill="none"
                    stroke={equityModel.isPositive ? "#10b981" : "#f43f5e"}
                    strokeWidth="2.2"
                  />
                  {equityModel.showPeakDot && (
                    <circle cx={equityModel.peakPoint.x} cy={equityModel.peakPoint.y} r="3.6" fill="#f59e0b" />
                  )}
                  {equityModel.showDdDot && (
                    <circle cx={equityModel.ddTroughPoint.x} cy={equityModel.ddTroughPoint.y} r="3.6" fill="#f43f5e" />
                  )}
                  <circle
                    cx={equityModel.endPoint.x}
                    cy={equityModel.endPoint.y}
                    r="4"
                    fill={equityModel.isPositive ? "#34d399" : "#fb7185"}
                    stroke="#090c13"
                    strokeWidth="1.2"
                  />
                  {hoveredPoint && (
                    <>
                      <line
                        x1={hoveredPoint.x}
                        x2={hoveredPoint.x}
                        y1="8"
                        y2={equityModel.height - 8}
                        stroke="#22d3ee"
                        strokeOpacity="0.45"
                        strokeDasharray="2 3"
                        strokeWidth="1"
                      />
                      <circle cx={hoveredPoint.x} cy={hoveredPoint.y} r="4.5" fill="#22d3ee" stroke="#090c13" strokeWidth="1.4" />
                    </>
                  )}
                  {equityModel.points.map((pt) => {
                    const step = (equityModel.width - 24) / Math.max(1, equityModel.points.length - 1);
                    return (
                      <rect
                        key={pt.index}
                        x={pt.x - step / 2}
                        y={0}
                        width={Math.max(8, step)}
                        height={equityModel.height}
                        fill="transparent"
                        className="cursor-crosshair"
                        onMouseEnter={() => setHoverIdx(pt.index)}
                      />
                    );
                  })}
                </svg>
              )}
              {ddDuration.pointCount > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-sans text-[10px] font-semibold text-slate-300">
                      {t("jrn.ddd.title")}
                    </span>
                    <span className="text-slate-400">
                      {t("jrn.ddd.current")}:{" "}
                      <strong className={ddDuration.currentlyUnderwater ? "text-amber-200" : "text-emerald-300"}>
                        {ddDuration.currentlyUnderwater
                          ? `${formatUnderwaterSpan(ddDuration.currentUnderwaterTrades, ddDuration.currentUnderwaterDays)} (-$${ddDuration.currentDrawdownUsd.toFixed(0)})`
                          : "0t"}
                      </strong>
                    </span>
                    <span className="text-slate-400">
                      {t("jrn.ddd.max")}:{" "}
                      <strong className="text-slate-200">
                        {formatUnderwaterSpan(ddDuration.maxUnderwaterTrades, ddDuration.maxUnderwaterDays)}
                      </strong>
                    </span>
                    <span className="text-slate-400">
                      {t("jrn.ddd.recovery")}:{" "}
                      <strong className={ddDuration.recoveryProgressPct >= 80 ? "text-emerald-300" : ddDuration.recoveryProgressPct >= 50 ? "text-cyan-300" : "text-rose-300"}>
                        {ddDuration.recoveryProgressPct.toFixed(0)}%
                      </strong>
                    </span>
                    <span className="text-slate-500">
                      {t("jrn.ddd.episodes")}: {ddDuration.episodeCount}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      ddDuration.tier === "at_peak"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : ddDuration.tier === "recovering"
                          ? "bg-cyan-500/15 text-cyan-300"
                          : ddDuration.tier === "deep_dd"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/15 text-amber-200"
                    }`}
                  >
                    {ddDuration.tier === "at_peak"
                      ? t("jrn.ddd.tierAtPeak")
                      : ddDuration.tier === "recovering"
                        ? t("jrn.ddd.tierRecovering")
                        : ddDuration.tier === "deep_dd"
                          ? t("jrn.ddd.tierDeepDd")
                          : t("jrn.ddd.tierUnderwater")}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Recovery Factor & Win/Loss Streak Analytics Card */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{t("jrn.streak.title")}</h3>
            <span
              className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
                streaks.tier === "strong"
                  ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                  : streaks.tier === "steady"
                    ? "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40"
                    : streaks.tier === "drawdown"
                      ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                      : "bg-slate-800 text-slate-400 ring-slate-700"
              }`}
            >
              {t(`jrn.streak.tier.${streaks.tier}`)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-5">
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("jrn.streak.current")}</div>
              <div
                className={`mt-0.5 font-bold ${
                  streaks.currentStreakKind === "win"
                    ? "text-emerald-400"
                    : streaks.currentStreakKind === "loss"
                      ? "text-rose-400"
                      : "text-slate-300"
                }`}
              >
                {streaks.currentStreakKind === "none"
                  ? "—"
                  : `${streaks.currentStreakLength} ${t(`jrn.streak.kind.${streaks.currentStreakKind}`)}`}
              </div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("jrn.streak.maxWin")}</div>
              <div className="mt-0.5 font-bold text-emerald-400">{streaks.longestWinStreak}</div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("jrn.streak.maxLoss")}</div>
              <div className="mt-0.5 font-bold text-rose-400">{streaks.longestLossStreak}</div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("jrn.streak.recovery")}</div>
              <div className="mt-0.5 font-bold text-cyan-300">
                {streaks.recoveryFactorInfinite
                  ? "∞"
                  : streaks.recoveryFactor !== null
                    ? streaks.recoveryFactor.toFixed(2)
                    : "—"}
              </div>
            </div>
            <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
              <div className="text-[10px] text-slate-500">{t("jrn.streak.expectancy")}</div>
              <div
                className={`mt-0.5 font-bold ${
                  streaks.expectancy === null
                    ? "text-slate-400"
                    : streaks.expectancy >= 0
                      ? "text-emerald-400"
                      : "text-rose-400"
                }`}
              >
                {streaks.expectancy !== null
                  ? `${streaks.expectancy >= 0 ? "+" : "-"}$${Math.abs(streaks.expectancy).toFixed(2)}`
                  : "—"}
              </div>
            </div>
          </div>
        </div>

        {/* Long vs Short Directional Edge Comparison Strip */}
        {sideSplit.totalClosed > 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.side.title")}</h3>
              <span
                className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
                  sideSplit.dominantSide === "long"
                    ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                    : sideSplit.dominantSide === "short"
                      ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                      : sideSplit.dominantSide === "balanced"
                        ? "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40"
                        : "bg-slate-800 text-slate-400 ring-slate-700"
                }`}
              >
                {sideSplit.dominantSide === "long"
                  ? t("jrn.side.longEdge")
                  : sideSplit.dominantSide === "short"
                    ? t("jrn.side.shortEdge")
                    : sideSplit.dominantSide === "balanced"
                      ? t("jrn.side.balanced")
                      : t("jrn.side.insufficient")}
              </span>
            </div>
            <div className="mb-3 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-500"
                style={{ width: `${Math.min(100, Math.max(0, sideSplit.long.sharePct))}%` }}
              />
              <div
                className="h-full bg-rose-500"
                style={{ width: `${Math.min(100, Math.max(0, sideSplit.short.sharePct))}%` }}
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-2">
              {([sideSplit.long, sideSplit.short] as const).map((bucket) => {
                const isLong = bucket.side === "long";
                const isDominant = sideSplit.dominantSide === bucket.side;
                return (
                  <div
                    key={bucket.side}
                    className={`rounded border px-3 py-2 ${
                      isDominant
                        ? isLong
                          ? "border-emerald-500/40 bg-emerald-950/15"
                          : "border-rose-500/40 bg-rose-950/15"
                        : "border-slate-800/80 bg-[#090c13]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[11px] font-bold uppercase ${
                          isLong ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {isLong ? "LONG" : "SHORT"} ({bucket.trades} {t("jrn.side.trades")} · {bucket.sharePct.toFixed(0)}%)
                      </span>
                      <span
                        className={`font-bold ${
                          bucket.netPnl > 1e-9
                            ? "text-emerald-300"
                            : bucket.netPnl < -1e-9
                              ? "text-rose-300"
                              : "text-slate-300"
                        }`}
                      >
                        {bucket.trades > 0 ? formatSignedUsdCompact(bucket.netPnl) : "—"}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-400">
                      <span>
                        {t("jrn.side.winRate")}:{" "}
                        <strong className="text-slate-200">
                          {bucket.winRatePct !== null ? `${bucket.winRatePct.toFixed(0)}%` : "—"}
                        </strong>
                      </span>
                      <span>
                        {t("jrn.side.pf")}:{" "}
                        <strong className="text-slate-200">{formatSideProfitFactor(bucket)}</strong>
                      </span>
                      <span>
                        {t("jrn.srank.expLabel")}:{" "}
                        <strong
                          className={
                            bucket.expectancyUsd !== null && bucket.expectancyUsd > 1e-9
                              ? "text-emerald-300"
                              : bucket.expectancyUsd !== null && bucket.expectancyUsd < -1e-9
                                ? "text-rose-300"
                                : "text-slate-200"
                          }
                        >
                          {bucket.expectancyUsd !== null ? formatSignedUsdCompact(bucket.expectancyUsd) : "—"}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <JournalDiagnosticsSection
          closedTrades={m.closedTrades}
          outlierAudit={outlierAudit}
          sizingAudit={sizingAudit}
          mistakeCost={mistakeCost}
          feeDrag={feeDrag}
          pfStability={pfStability}
          holdEfficiency={holdEfficiency}
        />

        <JournalCalendarPanel
          j={j}
          calendar={calendar}
          sessionStats={sessionStats}
          weekdaySkew={weekdaySkew}
          monthlyStats={monthlyStats}
          rollingEdge={rollingEdge}
          hourBlocks={hourBlocks}
          holdBuckets={holdBuckets}
          dayFilter={dayFilter}
          setDayFilter={setDayFilter}
          sessionFilter={sessionFilter}
          setSessionFilter={setSessionFilter}
          weekdayFilter={weekdayFilter}
          setWeekdayFilter={setWeekdayFilter}
        />

        <JournalTradesTable
          j={j}
          onRefresh={onRefresh}
          onToast={onToast}
          symbolRows={symbolRows}
          symbolRank={symbolRank}
          maxAbsSymPnl={maxAbsSymPnl}
          tagCounts={tagCounts}
          tagPerfRows={tagPerfRows}
          visibleTrades={visibleTrades}
          hasActiveFilter={hasActiveFilter}
          symbolFilter={symbolFilter}
          setSymbolFilter={setSymbolFilter}
          tagFilter={tagFilter}
          setTagFilter={setTagFilter}
          dayFilter={dayFilter}
          setDayFilter={setDayFilter}
          sessionFilter={sessionFilter}
          setSessionFilter={setSessionFilter}
          weekdayFilter={weekdayFilter}
          setWeekdayFilter={setWeekdayFilter}
          editingKey={editingKey}
          setEditingKey={setEditingKey}
          noteDraft={noteDraft}
          setNoteDraft={setNoteDraft}
          tagDraft={tagDraft}
          setTagDraft={setTagDraft}
          customTagInput={customTagInput}
          setCustomTagInput={setCustomTagInput}
          tagError={tagError}
          setTagError={setTagError}
          handleAddCustomTag={handleAddCustomTag}
          fmtTradePrice={fmtTradePrice}
          exporting={exporting}
          handleExportCsv={handleExportCsv}
          csvText={csvText}
          setCsvText={setCsvText}
          importing={importing}
          handleImport={handleImport}
        />
      </div>
    </div>
  );
}
