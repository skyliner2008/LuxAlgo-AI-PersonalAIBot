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
import { CollapsibleAuditSection } from "./CollapsibleAuditSection";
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

        <CollapsibleAuditSection
          storageKey="luxalgo.jrn.deepDiagnostics"
          title={t("jrn.deepDiag.title")}
          count={6}
        >
        {/* Top-3 Best/Worst Outlier & Tail-Risk Audit */}
        {outlierAudit.totalClosed > 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.out.title")}
                </span>
                <span>
                  {t("jrn.out.top3Win")}:{" "}
                  <strong className="text-emerald-300">
                    {outlierAudit.topWins.length > 0 ? formatSignedUsdCompact(outlierAudit.top3WinSum) : "—"}
                  </strong>
                  {outlierAudit.top3WinShareOfGpPct !== null && (
                    <span className="ml-1 text-slate-500">
                      ({outlierAudit.top3WinShareOfGpPct.toFixed(0)}% {t("jrn.out.vsGp")})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.out.worst3")}:{" "}
                  <strong className={outlierAudit.worstLosses.length > 0 ? "text-rose-300" : "text-slate-300"}>
                    {outlierAudit.worstLosses.length > 0 ? formatSignedUsdCompact(outlierAudit.worst3LossSum) : "—"}
                  </strong>
                  {outlierAudit.worstLossVsGpPct !== null && (
                    <span className="ml-1 text-slate-500">
                      ({outlierAudit.worstLossVsGpPct.toFixed(0)}% {t("jrn.out.vsGp")})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.out.exTop1")}:{" "}
                  <strong className={outlierAudit.netExcludingTopWin >= 0 ? "text-cyan-300" : "text-rose-300"}>
                    {formatSignedUsdCompact(outlierAudit.netExcludingTopWin)}
                  </strong>
                </span>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  outlierAudit.tier === "tail_risk"
                    ? "bg-rose-500/20 text-rose-300"
                    : outlierAudit.tier === "outlier_dependent"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {outlierAudit.tier === "tail_risk"
                  ? t("jrn.out.tailRisk")
                  : outlierAudit.tier === "outlier_dependent"
                    ? t("jrn.out.outlierDep")
                    : t("jrn.out.balanced")}
              </span>
            </div>
          </div>
        )}

        {/* Position-Sizing Discipline & Oversized-Trade Tilt Audit */}
        {sizingAudit.tier !== "empty" && sizingAudit.tier !== "insufficient" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.size.title")}
                </span>
                <span>
                  {t("jrn.size.median")}:{" "}
                  <strong className="text-slate-200">
                    ${Math.round(sizingAudit.medianNotional).toLocaleString()}
                  </strong>{" "}
                  <span className="text-slate-500">
                    ({t("jrn.size.cv")} {(sizingAudit.cv * 100).toFixed(0)}%)
                  </span>
                </span>
                <span>
                  {t("jrn.size.oversized")}:{" "}
                  <strong className={sizingAudit.oversized.netPnl < 0 ? "text-rose-300" : sizingAudit.oversized.count > 0 ? "text-amber-200" : "text-slate-300"}>
                    {sizingAudit.oversized.count}/{sizingAudit.totalClosed}
                  </strong>
                  {sizingAudit.oversized.count > 0 && (
                    <span className="ml-1 text-slate-500">
                      ({sizingAudit.oversized.winRatePct.toFixed(0)}% ·{" "}
                      {formatSignedUsdCompact(sizingAudit.oversized.netPnl)})
                    </span>
                  )}
                </span>
                {sizingAudit.disciplined.count > 0 && (
                  <span>
                    {t("jrn.size.base")}:{" "}
                    <strong className={sizingAudit.disciplined.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                      {sizingAudit.disciplined.winRatePct.toFixed(0)}% ·{" "}
                      {formatSignedUsdCompact(sizingAudit.disciplined.netPnl)}
                    </strong>
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  sizingAudit.tier === "tilted"
                    ? "bg-rose-500/20 text-rose-300"
                    : sizingAudit.tier === "erratic"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {sizingAudit.tier === "tilted"
                  ? t("jrn.size.tilted")
                  : sizingAudit.tier === "erratic"
                    ? t("jrn.size.erratic")
                    : t("jrn.size.disciplined")}
              </span>
            </div>
          </div>
        )}

        {/* Mistake-Tag Cost Attribution Strip */}
        {mistakeCost.tier !== "empty" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.mst.title")} ({mistakeCost.taggedTradeCount})
                </span>
                {mistakeCost.topMistake && (
                  <span>
                    {t("jrn.mst.top")}:{" "}
                    <strong className="text-rose-300">
                      {mistakeCost.topMistake.label}
                    </strong>{" "}
                    ({mistakeCost.topMistake.count}t ·{" "}
                    {formatSignedUsdCompact(mistakeCost.topMistake.netPnlUsd)})
                  </span>
                )}
                {mistakeCost.totalMistakeLossUsd > 0 && (
                  <span>
                    {t("jrn.mst.lossShare")}:{" "}
                    <strong
                      className={
                        mistakeCost.tier === "severe"
                          ? "text-rose-300"
                          : mistakeCost.tier === "moderate"
                            ? "text-amber-200"
                            : "text-slate-200"
                      }
                    >
                      {mistakeCost.mistakeShareOfGrossLossPct.toFixed(0)}%
                    </strong>
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  mistakeCost.tier === "severe"
                    ? "bg-rose-500/20 text-rose-300"
                    : mistakeCost.tier === "moderate"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {mistakeCost.tier === "severe"
                  ? t("jrn.mst.severe")
                  : mistakeCost.tier === "moderate"
                    ? t("jrn.mst.moderate")
                    : t("jrn.mst.contained")}
              </span>
            </div>
          </div>
        )}

        {/* Fee-to-PnL Efficiency & Overtrading Pace Guard */}
        {feeDrag.tier !== "empty" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.fee.title")}
                </span>
                <span>
                  {t("jrn.fee.fees")}:{" "}
                  <strong className={feeDrag.isHeavyFees ? "text-rose-300" : "text-amber-300"}>
                    ${feeDrag.feesUsd.toFixed(2)}
                  </strong>
                  {feeDrag.feeShareOfGpPct !== null && (
                    <span className="ml-1 text-slate-500">
                      ({feeDrag.feeShareOfGpPct.toFixed(1)}% {t("jrn.out.vsGp")})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.fee.avgPerDay")}:{" "}
                  <strong className={feeDrag.isOvertrading ? "text-rose-300" : "text-cyan-300"}>
                    {feeDrag.avgTradesPerDay.toFixed(1)} {t("jrn.fee.perDayUnit")}
                  </strong>
                  <span className="ml-1 text-slate-500">
                    ({t("jrn.fee.peakDay")} {feeDrag.peakDayTrades})
                  </span>
                </span>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  feeDrag.tier === "overtrading"
                    ? "bg-rose-500/20 text-rose-300"
                    : feeDrag.tier === "heavy_fees"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {feeDrag.tier === "overtrading"
                  ? t("jrn.fee.overtrading")
                  : feeDrag.tier === "heavy_fees"
                    ? t("jrn.fee.heavyFees")
                    : t("jrn.fee.efficient")}
              </span>
            </div>
          </div>
        )}

        {/* Profit-Factor Stability & Win-Loss Asymmetry Strip */}
        {pfStability.tier !== "insufficient" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.pf.title")}
                </span>
                <span>
                  {t("jrn.pf.pf")}:{" "}
                  <strong className="text-slate-300">
                    {pfStability.firstHalf.profitFactorIsInfinite
                      ? "∞"
                      : pfStability.firstHalf.profitFactor !== null
                        ? pfStability.firstHalf.profitFactor.toFixed(2)
                        : "—"}
                  </strong>
                  <span className="mx-1 text-slate-600">→</span>
                  <strong
                    className={
                      pfStability.tier === "expanding"
                        ? "text-emerald-300"
                        : pfStability.tier === "decaying"
                          ? "text-rose-300"
                          : "text-cyan-300"
                    }
                  >
                    {pfStability.secondHalf.profitFactorIsInfinite
                      ? "∞"
                      : pfStability.secondHalf.profitFactor !== null
                        ? pfStability.secondHalf.profitFactor.toFixed(2)
                        : "—"}
                  </strong>
                  {pfStability.pfDelta !== null && (
                    <span className="ml-1 text-slate-500">
                      ({pfStability.pfDelta >= 0 ? "+" : ""}
                      {pfStability.pfDelta.toFixed(2)})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.pf.wlRatio")}:{" "}
                  <strong className="text-slate-300">
                    {pfStability.firstHalf.winLossRatio !== null ? `${pfStability.firstHalf.winLossRatio.toFixed(2)}x` : "—"}
                  </strong>
                  <span className="mx-1 text-slate-600">→</span>
                  <strong className="text-slate-100">
                    {pfStability.secondHalf.winLossRatio !== null ? `${pfStability.secondHalf.winLossRatio.toFixed(2)}x` : "—"}
                  </strong>
                  {pfStability.asymmetryDelta !== null && (
                    <span className="ml-1 text-slate-500">
                      ({pfStability.asymmetryDelta >= 0 ? "+" : ""}
                      {pfStability.asymmetryDelta.toFixed(2)}x)
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500">
                  {t("jrn.pf.h1")} {pfStability.firstHalf.trades} · {t("jrn.pf.h2")} {pfStability.secondHalf.trades}
                </span>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  pfStability.tier === "expanding"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : pfStability.tier === "decaying"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-cyan-500/15 text-cyan-300"
                }`}
              >
                {pfStability.tier === "expanding"
                  ? t("jrn.pf.expanding")
                  : pfStability.tier === "decaying"
                    ? t("jrn.pf.decaying")
                    : t("jrn.pf.stable")}
              </span>
            </div>
          </div>
        )}

        {/* Holding-Time vs Return Efficiency Strip */}
        {holdEfficiency.totalClosed > 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3 font-mono text-[10.5px] tabular-nums">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-sans text-xs font-semibold text-slate-200">
                {t("jrn.heff.title")}
              </span>
              {holdEfficiency.bestEfficiencyId && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                  {t("jrn.heff.bestEff")}:{" "}
                  {holdEfficiency.buckets.find((b) => b.id === holdEfficiency.bestEfficiencyId)?.label}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {holdEfficiency.buckets.map((b) => {
                const isBest = holdEfficiency.bestEfficiencyId === b.id;
                const col =
                  b.trades === 0
                    ? "text-slate-500"
                    : b.netPnlUsd > 0
                      ? "text-emerald-300"
                      : b.netPnlUsd < 0
                        ? "text-rose-300"
                        : "text-slate-300";
                return (
                  <div
                    key={b.id}
                    className={`rounded border px-2.5 py-1.5 ${
                      isBest
                        ? "border-emerald-500/35 bg-emerald-950/15"
                        : "border-slate-800/80 bg-[#090c13]"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[9.5px] text-slate-400">
                      <span className="font-semibold text-slate-200">{b.label}</span>
                      <span>
                        {b.trades}t{b.winRatePct !== null ? ` · ${b.winRatePct.toFixed(0)}%` : ""}
                      </span>
                    </div>
                    <div className={`mt-0.5 font-bold ${col}`}>
                      {b.pnlPerHourUsd !== null
                        ? `${formatSignedUsdCompact(b.pnlPerHourUsd)}${t("jrn.heff.perHr")}`
                        : "—"}
                    </div>
                    <div className="text-[9.5px] text-slate-500">
                      {b.expectancyUsd !== null
                        ? `${formatSignedUsdCompact(b.expectancyUsd)}${t("jrn.heff.perTr")}`
                        : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </CollapsibleAuditSection>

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

        {/* Per-Symbol Performance Breakdown */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                {t("jrn.symTitle")} ({symbolRows.length})
              </h3>
            </div>
            {symbolFilter && (
              <button
                type="button"
                onClick={() => setSymbolFilter(null)}
                className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10.5px] text-cyan-200 hover:bg-cyan-500/25"
              >
                {t("jrn.symFilterActive")}: {symbolFilter} · {t("jrn.symClearFilter")}
              </button>
            )}
          </div>
          {symbolRows.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
              {t("jrn.symEmpty")}
            </div>
          ) : (
            <>
              {(symbolRank.topEdge || symbolRank.worstDrag || symbolRank.lowSampleMode) && (
                <div className="mb-2.5 flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                  {symbolRank.topEdge && (
                    <button
                      type="button"
                      onClick={() =>
                        setSymbolFilter(
                          symbolFilter === symbolRank.topEdge!.symbol
                            ? null
                            : symbolRank.topEdge!.symbol,
                        )
                      }
                      className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300 transition hover:bg-emerald-500/20"
                    >
                      <strong className="mr-1">{t("jrn.srank.focus")}:</strong>
                      {symbolRank.topEdge.symbol} · {t("jrn.srank.expLabel")}{" "}
                      {formatSignedUsdCompact(symbolRank.topEdge.expectancyUsd)} ({symbolRank.topEdge.trades}t)
                    </button>
                  )}
                  {symbolRank.worstDrag && (
                    <button
                      type="button"
                      onClick={() =>
                        setSymbolFilter(
                          symbolFilter === symbolRank.worstDrag!.symbol
                            ? null
                            : symbolRank.worstDrag!.symbol,
                        )
                      }
                      className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-rose-300 transition hover:bg-rose-500/20"
                    >
                      <strong className="mr-1">{t("jrn.srank.avoid")}:</strong>
                      {symbolRank.worstDrag.symbol} · {t("jrn.srank.expLabel")}{" "}
                      {formatSignedUsdCompact(symbolRank.worstDrag.expectancyUsd)} ({symbolRank.worstDrag.trades}t)
                    </button>
                  )}
                  {symbolRank.lowSampleMode && (
                    <span className="rounded bg-slate-800/80 px-2 py-0.5 text-slate-400">
                      {t("jrn.srank.lowSample")}
                    </span>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {symbolRows.map((row) => {
                const active = symbolFilter === row.symbol;
                const barPct = Math.min(100, Math.max(4, (Math.abs(row.netPnl) / maxAbsSymPnl) * 100));
                return (
                  <button
                    key={row.symbol}
                    type="button"
                    onClick={() => setSymbolFilter(active ? null : row.symbol)}
                    className={`rounded-lg border p-3 text-left font-mono text-xs tabular-nums transition ${
                      active
                        ? "border-cyan-500/65 bg-cyan-950/25"
                        : "border-slate-800/90 bg-[#090c13] hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-slate-100">{row.symbol}</span>
                      <span className={`font-bold ${row.netPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {row.netPnl >= 0 ? "+" : ""}${row.netPnl.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span>
                        {t("jrn.symTrades")}: {row.trades} ({row.wins}/{row.losses}/{row.breakevens})
                      </span>
                      <span>
                        WR {row.winRatePct.toFixed(0)}% · PF {row.profitFactorInfinite ? "∞" : row.profitFactor !== null ? row.profitFactor.toFixed(2) : "—"}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${row.netPnl >= 0 ? "bg-emerald-500" : "bg-rose-500"}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
              </div>
            </>
          )}
        </div>

        {/* Round-Trip Trades Table */}
        {tagPerfRows.length > 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="mb-2.5 flex items-center gap-2">
              <Tag className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                {t("jrn.tagPerf.title")} ({tagPerfRows.length})
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {tagPerfRows.map((row) => {
                const active = tagFilter?.toLowerCase() === row.tag.toLowerCase();
                return (
                  <button
                    key={row.tag}
                    type="button"
                    onClick={() => setTagFilter(active ? null : row.tag)}
                    className={`rounded-lg border p-2.5 text-left font-mono text-xs tabular-nums transition ${
                      active
                        ? "border-cyan-400 bg-cyan-950/25 ring-1 ring-cyan-400/50"
                        : "border-slate-800 bg-[#090c13] hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-sans font-semibold text-slate-100">{row.tag}</span>
                      <span className={row.netPnl >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                        {row.netPnl >= 0 ? "+" : ""}${row.netPnl.toFixed(0)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                      <span>{row.trades} {t("jrn.tagPerf.trades")}</span>
                      <span>
                        {t("jrn.tagPerf.wr")} {row.winRatePct !== null ? `${row.winRatePct.toFixed(0)}%` : "—"} · {t("jrn.tagPerf.pf")}{" "}
                        {row.profitFactorIsInfinite ? "∞" : row.profitFactor !== null ? row.profitFactor.toFixed(2) : "—"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.explorerTitle")}</h3>
            </div>
            <div className="flex items-center gap-1.5">
              {hasActiveFilter && visibleTrades.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const csv = formatFilteredTradesCsv(visibleTrades);
                    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `luxalgo-journal-filtered-${new Date().toISOString().slice(0, 10)}.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                    onToast("ok", `${t("jrn.tagPerf.exportedToast")} (${visibleTrades.length})`);
                  }}
                  className="flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t("jrn.tagPerf.exportFiltered")} ({visibleTrades.length})</span>
                </button>
              )}
              <button
                type="button"
                disabled={exporting || j.executionCount === 0}
                onClick={() => void handleExportCsv()}
                className="flex items-center gap-1.5 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t("jrn.exportCsv")}</span>
              </button>
            </div>
          </div>

          {j.trades.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
              {t("jrn.noTrades")}
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
                <span className="mr-1 flex items-center gap-1 text-[10.5px] font-medium text-slate-400">
                  <Tag className="h-3 w-3 text-cyan-400" />
                  {t("jrn.tags.filterLabel")}:
                </span>
                <button
                  type="button"
                  onClick={() => setTagFilter(null)}
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                    tagFilter === null
                      ? "border-cyan-500/60 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t("jrn.tags.all")} ({j.trades.length})
                </button>
                {tagCounts.map((tc) => {
                  const active = tagFilter?.toLowerCase() === tc.tag.toLowerCase();
                  return (
                    <button
                      key={tc.tag}
                      type="button"
                      onClick={() => setTagFilter(active ? null : tc.tag)}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                        active
                          ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                          : "border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      #{tc.tag} <span className="font-mono text-[9.5px] opacity-80">{tc.count}</span>
                    </button>
                  );
                })}
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setTagFilter(null);
                      setSymbolFilter(null);
                      setDayFilter(null);
                      setSessionFilter(null);
                      setWeekdayFilter(null);
                    }}
                    className="ml-auto flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:border-rose-500/50 hover:text-rose-200"
                  >
                    <X className="h-2.5 w-2.5" />
                    {t("jrn.tags.clearFilters")}
                  </button>
                )}
              </div>

              {visibleTrades.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 py-6 text-center text-xs text-slate-400">
                  {t("jrn.tags.emptyFiltered")}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                        <th className="py-2 pr-3">{t("jrn.colStatus")}</th>
                        <th className="py-2 pr-3">{t("jrn.colSymbol")}</th>
                        <th className="py-2 pr-3">{t("jrn.colSide")}</th>
                        <th className="py-2 pr-3">{t("jrn.colQty")}</th>
                        <th className="py-2 pr-3">{t("jrn.colAvgEntry")}</th>
                        <th className="py-2 pr-3">{t("jrn.colAvgExit")}</th>
                        <th className="py-2 pr-3">{t("jrn.colNetPnl")}</th>
                        <th className="py-2">{t("jrn.colNote")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {visibleTrades.slice(0, 30).map((trade) => {
                        const rowTags = getTradeTags(trade);
                        return (
                          <tr key={trade.key} className="hover:bg-slate-800/30">
                            <td className="py-2 pr-3 align-top">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                                  trade.status === "win"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : trade.status === "loss"
                                      ? "bg-rose-500/20 text-rose-300"
                                      : trade.status === "open"
                                        ? "bg-cyan-500/20 text-cyan-300"
                                        : "bg-slate-700 text-slate-300"
                                }`}
                              >
                                {trade.status}
                              </span>
                            </td>
                            <td className="py-2 pr-3 align-top font-semibold text-slate-100">{trade.symbol}</td>
                            <td className="py-2 pr-3 align-top uppercase text-slate-300">{trade.direction}</td>
                            <td className="py-2 pr-3 align-top text-slate-300">{Number(trade.quantity.toFixed(6))}</td>
                            <td className="py-2 pr-3 align-top text-slate-300">{fmtTradePrice(trade.avgEntry)}</td>
                            <td className="py-2 pr-3 align-top text-slate-300">{trade.avgExit !== undefined ? fmtTradePrice(trade.avgExit) : "OPEN"}</td>
                            <td className={`py-2 pr-3 align-top font-semibold ${trade.netPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                              {trade.netPnl >= 0 ? "+" : ""}${trade.netPnl.toFixed(2)}
                            </td>
                            <td className="py-2 align-top">
                              {editingKey === trade.key ? (
                                <div className="space-y-1.5 font-sans">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <input
                                      value={noteDraft}
                                      onChange={(e) => setNoteDraft(e.target.value)}
                                      className="w-48 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await api.saveTradeNote(trade.key, noteDraft, tagDraft);
                                          setEditingKey(null);
                                          setTagError(null);
                                          onToast("ok", t("jrn.noteSaved"));
                                          await onRefresh();
                                        } catch (e) {
                                          onToast("err", e instanceof Error ? e.message : String(e));
                                        }
                                      }}
                                      className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                                    >
                                      {t("jrn.save")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingKey(null);
                                        setTagError(null);
                                        setCustomTagInput("");
                                      }}
                                      className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:text-slate-200"
                                    >
                                      {t("jrn.tags.cancel")}
                                    </button>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="mr-0.5 text-[9.5px] text-slate-500">{t("jrn.tags.presets")}:</span>
                                    {PRESET_SETUP_TAGS.map((preset) => {
                                      const selected = tagDraft.some((t0) => t0.toLowerCase() === preset.toLowerCase());
                                      return (
                                        <button
                                          key={preset}
                                          type="button"
                                          onClick={() => {
                                            setTagDraft((prev) => toggleTag(prev, preset));
                                            setTagError(null);
                                          }}
                                          className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                                            selected
                                              ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                                              : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                                          }`}
                                        >
                                          #{preset}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    {tagDraft
                                      .filter((t0) => !PRESET_SETUP_TAGS.some((p) => p.toLowerCase() === t0.toLowerCase()))
                                      .map((custom) => (
                                        <button
                                          key={custom}
                                          type="button"
                                          onClick={() => setTagDraft((prev) => toggleTag(prev, custom))}
                                          className="flex items-center gap-0.5 rounded-full border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 text-[9.5px] text-cyan-200"
                                        >
                                          #{custom}
                                          <X className="h-2.5 w-2.5" />
                                        </button>
                                      ))}
                                    <input
                                      value={customTagInput}
                                      onChange={(e) => {
                                        setCustomTagInput(e.target.value);
                                        if (tagError) setTagError(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          handleAddCustomTag();
                                        }
                                      }}
                                      placeholder={t("jrn.tags.customPlaceholder")}
                                      className="w-28 rounded border border-slate-700 bg-[#090c13] px-1.5 py-0.5 text-[10px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={handleAddCustomTag}
                                      className="flex items-center gap-0.5 rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-500/25"
                                    >
                                      <Plus className="h-2.5 w-2.5" />
                                      {t("jrn.tags.addBtn")}
                                    </button>
                                  </div>
                                  {tagError && <div className="text-[10px] text-rose-300">{tagError}</div>}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingKey(trade.key);
                                    setNoteDraft(trade.note ?? "");
                                    setTagDraft(rowTags);
                                    setCustomTagInput("");
                                    setTagError(null);
                                  }}
                                  className="text-left font-sans text-xs text-slate-400 hover:text-slate-200"
                                >
                                  <div>{trade.note ? trade.note : t("jrn.addNote")}</div>
                                  {rowTags.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {rowTags.map((tag) => (
                                        <span
                                          key={tag}
                                          className="rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-200"
                                        >
                                          #{tag}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {/* CSV Statement Importer (16 auto-detected formats via @luxalgo/journal-importers) */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                {t("jrn.importerTitle")} ({j.supportedImportFormats.length} {t("jrn.autoDetected")})
              </h3>
            </div>
            <span className="font-mono text-[10px] text-slate-400">@luxalgo/journal-importers</span>
          </div>
          <p className="mb-2 text-xs text-slate-400">{t("jrn.importerDesc")}</p>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={t("jrn.csvPlaceholder")}
            className="w-full rounded border border-slate-800 bg-[#080a10] p-2.5 font-mono text-xs text-slate-200 focus:border-amber-500/60 focus:outline-none"
          />
          <div className="mt-2 flex justify-end">
            <button
              disabled={importing || !csvText.trim()}
              onClick={() => void handleImport()}
              className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5" /> {importing ? t("jrn.importing") : t("jrn.importBtn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
