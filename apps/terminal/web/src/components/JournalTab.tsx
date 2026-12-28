import { useMemo, useState } from "react";
import { Award } from "lucide-react";
import { api } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
import { buildJournalEquitySvg, computeSymbolBreakdown } from "../journalAnalytics";
import { buildDailyPnlCalendar, filterTradesByUtcDay } from "../journalCalendar";
import {
  computeJournalSessions,
  filterTradesBySessionAndWeekday,
  type TradingSessionId,
  type WeekdayIndex,
} from "../journalSessions";
import { computeJournalStreaks } from "../journalStreaks";
import { computeJournalMonthly } from "../journalMonthly";
import { computeJournalRollingEdge } from "../journalRolling";
import { computeJournalHourBlocks } from "../journalHours";
import { computeJournalHoldBuckets } from "../journalHoldBuckets";
import { computeJournalDrawdownDuration } from "../journalDrawdownDuration";
import { rankSymbolsByExpectancy } from "../journalSymbolRank";
import { computeJournalSideSplit } from "../journalSideSplit";
import { auditJournalOutliers } from "../journalOutlierAudit";
import { evaluateJournalFeeDrag } from "../journalFeeDrag";
import { evaluateJournalPfStability } from "../journalPfStability";
import { computeJournalHoldEfficiency } from "../journalHoldEfficiency";
import { computeJournalWeekdaySkew } from "../journalWeekdaySkew";
import { computeJournalSizingDiscipline } from "../journalSizingDiscipline";
import { computeJournalMistakeCost } from "../journalMistakeCost";
import { JournalDiagnosticsSection } from "./journal/JournalDiagnosticsSection";
import { JournalCalendarPanel } from "./journal/JournalCalendarPanel";
import { JournalEquityCurveBox, JournalStreakAndSideCards } from "./journal/JournalEquityAndStreakPanels";
import { JournalTradesTable } from "./journal/JournalTradesTable";
import {
  addCustomTag,
  computeTagPerformance,
  countTradesByTag,
  filterTradesByTag,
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

            <JournalEquityCurveBox
              equityModel={equityModel}
              ddDuration={ddDuration}
              hoveredPoint={hoveredPoint}
              setHoverIdx={setHoverIdx}
            />
          </div>
        </div>

        <JournalStreakAndSideCards streaks={streaks} sideSplit={sideSplit} />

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
