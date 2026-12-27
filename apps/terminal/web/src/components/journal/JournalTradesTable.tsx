import type { Dispatch, SetStateAction } from "react";
import { BarChart3, BookOpen, Download, FileSpreadsheet, Plus, Tag, Upload, X } from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";
import type { computeSymbolBreakdown } from "../../journalAnalytics";
import { formatShortUtcDay } from "../../journalCalendar";
import { formatSignedUsdCompact } from "../../journalRolling";
import type { TradingSessionId, WeekdayIndex } from "../../journalSessions";
import type { rankSymbolsByExpectancy } from "../../journalSymbolRank";
import {
  PRESET_SETUP_TAGS,
  formatFilteredTradesCsv,
  getTradeTags,
  toggleTag,
  type computeTagPerformance,
  type countTradesByTag,
} from "../../journalTags";
import type { GlobalAppState } from "../../types";

export interface JournalTradesTableProps {
  j: GlobalAppState["journal"];
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  symbolRows: ReturnType<typeof computeSymbolBreakdown>;
  symbolRank: ReturnType<typeof rankSymbolsByExpectancy>;
  maxAbsSymPnl: number;
  tagCounts: ReturnType<typeof countTradesByTag>;
  tagPerfRows: ReturnType<typeof computeTagPerformance>;
  visibleTrades: GlobalAppState["journal"]["trades"];
  hasActiveFilter: boolean;
  symbolFilter: string | null;
  setSymbolFilter: (v: string | null) => void;
  tagFilter: string | null;
  setTagFilter: (v: string | null) => void;
  dayFilter: string | null;
  setDayFilter: (v: string | null) => void;
  sessionFilter: TradingSessionId | null;
  setSessionFilter: (v: TradingSessionId | null) => void;
  weekdayFilter: WeekdayIndex | null;
  setWeekdayFilter: (v: WeekdayIndex | null) => void;
  editingKey: string | null;
  setEditingKey: (v: string | null) => void;
  noteDraft: string;
  setNoteDraft: (v: string) => void;
  tagDraft: string[];
  setTagDraft: Dispatch<SetStateAction<string[]>>;
  customTagInput: string;
  setCustomTagInput: (v: string) => void;
  tagError: string | null;
  setTagError: (v: string | null) => void;
  handleAddCustomTag: () => void;
  fmtTradePrice: (price: number) => string;
  exporting: boolean;
  handleExportCsv: () => Promise<void>;
  csvText: string;
  setCsvText: (v: string) => void;
  importing: boolean;
  handleImport: () => Promise<void>;
}

export function JournalTradesTable({
  j,
  onRefresh,
  onToast,
  symbolRows,
  symbolRank,
  maxAbsSymPnl,
  tagCounts,
  tagPerfRows,
  visibleTrades,
  hasActiveFilter,
  symbolFilter,
  setSymbolFilter,
  tagFilter,
  setTagFilter,
  dayFilter,
  setDayFilter,
  sessionFilter,
  setSessionFilter,
  weekdayFilter,
  setWeekdayFilter,
  editingKey,
  setEditingKey,
  noteDraft,
  setNoteDraft,
  tagDraft,
  setTagDraft,
  customTagInput,
  setCustomTagInput,
  tagError,
  setTagError,
  handleAddCustomTag,
  fmtTradePrice,
  exporting,
  handleExportCsv,
  csvText,
  setCsvText,
  importing,
  handleImport,
}: JournalTradesTableProps) {
  const { t } = useI18n();
  return (
    <>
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
    </>
  );
}

