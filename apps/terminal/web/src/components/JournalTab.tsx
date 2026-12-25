import { useState } from "react";
import { Award, BookOpen, Download, FileSpreadsheet, Upload } from "lucide-react";
import { api } from "../api";
import { useI18n, type TranslationKey } from "../i18n";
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

  // Build simple SVG equity curve path
  const curve = j.equityCurve;
  const svgPath = (() => {
    if (curve.length < 2) return "";
    const vals = curve.map((p) => (Number.isFinite(p.cumNetPnl) ? p.cumNetPnl : 0));
    const min = Math.min(0, ...vals);
    const max = Math.max(1, ...vals);
    const span = max - min || 1;
    return vals
      .map((v, i) => {
        const x = (i / (vals.length - 1)) * 500;
        const y = 110 - ((v - min) / span) * 96;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  })();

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

            {/* Cumulative Equity Curve */}
            <div className="mt-4 rounded border border-slate-800/80 bg-[#090c13] p-3">
              <div className="mb-1 text-[11px] font-medium text-slate-400">{t("jrn.equityCurve")}</div>
              {curve.length < 2 ? (
                <div className="flex h-24 items-center justify-center text-xs text-slate-500">
                  {t("jrn.closeTwoTrades")}
                </div>
              ) : (
                <svg viewBox="0 0 500 120" className="h-28 w-full">
                  <path d={svgPath} fill="none" stroke="#10b981" strokeWidth="2.5" />
                </svg>
              )}
            </div>
          </div>
        </div>

        {/* Round-Trip Trades Table */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">{t("jrn.explorerTitle")}</h3>
            </div>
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

          {j.trades.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
              {t("jrn.noTrades")}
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
                  {j.trades.slice(0, 30).map((trade) => (
                    <tr key={trade.key} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-3">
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
                      <td className="py-2 pr-3 font-semibold text-slate-100">{trade.symbol}</td>
                      <td className="py-2 pr-3 uppercase text-slate-300">{trade.direction}</td>
                      <td className="py-2 pr-3 text-slate-300">{Number(trade.quantity.toFixed(6))}</td>
                      <td className="py-2 pr-3 text-slate-300">{fmtTradePrice(trade.avgEntry)}</td>
                      <td className="py-2 pr-3 text-slate-300">{trade.avgExit !== undefined ? fmtTradePrice(trade.avgExit) : "OPEN"}</td>
                      <td className={`py-2 pr-3 font-semibold ${trade.netPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {trade.netPnl >= 0 ? "+" : ""}${trade.netPnl.toFixed(2)}
                      </td>
                      <td className="py-2">
                        {editingKey === trade.key ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              className="w-48 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 font-sans text-xs text-slate-100"
                            />
                            <button
                              onClick={async () => {
                                try {
                                  await api.saveTradeNote(trade.key, noteDraft);
                                  setEditingKey(null);
                                  onToast("ok", t("jrn.noteSaved"));
                                  await onRefresh();
                                } catch (e) {
                                  onToast("err", e instanceof Error ? e.message : String(e));
                                }
                              }}
                              className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300"
                            >
                              {t("jrn.save")}
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setEditingKey(trade.key);
                              setNoteDraft(trade.note ?? "");
                            }}
                            className="font-sans text-xs text-slate-400 hover:text-slate-200"
                          >
                            {trade.note ? trade.note : t("jrn.addNote")}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
