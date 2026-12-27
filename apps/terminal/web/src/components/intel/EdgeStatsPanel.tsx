import { AlertTriangle, BarChart3, Pin, Play, X } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  computeStabilityDeltaPct,
  removeEdgeComparison,
  type EdgeComparisonEntry,
} from "../../intelExport";
import { gradeEdgeSampleQuality } from "../../edgeSampleQuality";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import type { IntelSummaryData } from "./intelTypes";

interface EdgeQueryResultView {
  query?: { dsl?: string };
  n?: number;
  successes?: number;
  estimate?: number | null;
  ci95?: [number, number] | null;
  guards?: { lowSample?: boolean; refused?: boolean };
  stability?: { firstHalf?: { estimate?: number | null }; secondHalf?: { estimate?: number | null } };
}

export interface EdgeStatsPanelProps {
  data: IntelSummaryData;
  dsl: string;
  setDsl: (value: string) => void;
  selectedPreset: string;
  setSelectedPreset: (value: string) => void;
  edgeResult: Record<string, unknown> | null;
  edgeComparisons: EdgeComparisonEntry[];
  setEdgeComparisons: React.Dispatch<React.SetStateAction<EdgeComparisonEntry[]>>;
  edgeRunning: boolean;
  onRunDsl: () => void;
  onRunPreset: () => void;
  onSeedSnapshotComparisons: () => void;
}

export function EdgeStatsPanel({
  data,
  dsl,
  setDsl,
  selectedPreset,
  setSelectedPreset,
  edgeResult,
  edgeComparisons,
  setEdgeComparisons,
  edgeRunning,
  onRunDsl,
  onRunPreset,
  onSeedSnapshotComparisons,
}: EdgeStatsPanelProps) {
  const { t } = useI18n();
  const eqResult = edgeResult as EdgeQueryResultView | null;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {(data.health?.edgeStats && !data.health.edgeStats.ok) || data.edgeStats?.snapshot?.error ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            {t("intel.sourceDegraded")}: {data.edgeStats?.snapshot?.error ?? data.health?.edgeStats?.error ?? "edge-stats"}
          </span>
        </div>
      ) : null}

      {/* Instant Conditional Edge Cards */}
      <div>
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-200">
            {t("intel.condProbTitle")} — {data.edgeStats.snapshot.resolvedSymbol} (DuckDB + Parquet)
          </span>
          <span className="font-mono text-[11px] text-emerald-400">
            {data.edgeStats.status.presetCount} {t("intel.presetsReady")}
          </span>
        </div>

        {(data.edgeStats.snapshot.edges ?? []).length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
            {t("intel.emptyEdge")}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(data.edgeStats.snapshot.edges ?? []).map((e) => (
              <div key={e.id} className="rounded-lg border border-slate-800 bg-[#0d121c] p-3.5">
                <div className="text-xs font-medium text-slate-300">{e.title}</div>
                <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-emerald-400">
                    {e.rate !== null ? `${(e.rate * 100).toFixed(1)}%` : "—"}
                  </span>
                  <span className="text-xs text-slate-400">N={e.n}</span>
                </div>
                {e.ci95 && (
                  <div className="mt-1 font-mono text-[10px] text-slate-400">
                    Wilson 95% CI: [{(e.ci95[0] * 100).toFixed(1)}% – {(e.ci95[1] * 100).toFixed(1)}%]
                  </div>
                )}
                <div className="mt-1.5 truncate font-mono text-[10px] text-slate-500">{e.dsl}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Interactive DSL Query + 42 Presets Runner */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <h3 className="text-sm font-semibold text-slate-100">{t("intel.dslTitle")}</h3>
          <p className="mt-1 text-xs text-slate-400">{t("intel.dslDesc")}</p>
          <div className="mt-3 flex gap-2">
            <input
              value={dsl}
              onChange={(e) => setDsl(e.target.value)}
              className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
            />
            <button
              disabled={edgeRunning}
              onClick={onRunDsl}
              className="flex items-center gap-1 rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> {t("intel.queryBtn")}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[
              "gapFill WHERE gapUp",
              "gapFill WHERE gapDown",
              "closeGreen WHERE orbBroke(15m, 'up')",
              "touchPrevHigh WHERE gapUp",
            ].map((sample) => (
              <button
                key={sample}
                onClick={() => setDsl(sample)}
                className="rounded bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <h3 className="text-sm font-semibold text-slate-100">
            {t("intel.catalogTitle")} ({data.edgeStats.presets.length})
          </h3>
          <p className="mt-1 text-xs text-slate-400">{t("intel.catalogDesc")}</p>
          <div className="mt-3 flex gap-2">
            <select
              value={selectedPreset}
              onChange={(e) => setSelectedPreset(e.target.value)}
              className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            >
              {data.edgeStats.presets.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.category}] {p.title}
                </option>
              ))}
            </select>
            <button
              disabled={edgeRunning || !selectedPreset}
              onClick={onRunPreset}
              className="flex items-center gap-1 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> {t("intel.runPreset")}
            </button>
          </div>
        </div>
      </div>

      {eqResult && (() => {
        const eqGrade = gradeEdgeSampleQuality({
          n: eqResult.n,
          estimate: eqResult.estimate,
          ci95: eqResult.ci95,
          refused: eqResult.guards?.refused,
          firstHalfEstimate: eqResult.stability?.firstHalf?.estimate,
          secondHalfEstimate: eqResult.stability?.secondHalf?.estimate,
        });
        return (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-4 font-mono text-xs tabular-nums">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-semibold text-emerald-300">{String(eqResult.query?.dsl ?? "")}</span>
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    eqGrade.tier === "high_conf"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : eqGrade.tier === "moderate"
                        ? "bg-cyan-500/20 text-cyan-300"
                        : eqGrade.tier === "refused"
                          ? "bg-rose-500/25 text-rose-300"
                          : "bg-amber-500/20 text-amber-200"
                  }`}
                >
                  {eqGrade.tier === "high_conf"
                    ? t("intel.eq.highConf")
                    : eqGrade.tier === "moderate"
                      ? t("intel.eq.moderate")
                      : eqGrade.tier === "refused"
                        ? t("intel.eq.refused")
                        : t("intel.eq.lowSample")}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                  {t("intel.sample")} {eqResult.guards?.refused ? "refused" : eqResult.guards?.lowSample ? "low-sample" : "ok"}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <div className="text-[10px] text-slate-400">{t("intel.probability")}</div>
                <div className="text-xl font-bold text-emerald-400">
                  {eqResult.estimate != null ? `${(eqResult.estimate * 100).toFixed(1)}%` : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">{t("intel.sampleSize")}</div>
                <div className="text-xl font-bold text-slate-100">
                  {eqResult.successes ?? 0} / {eqResult.n ?? 0}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">{t("intel.wilsonCi")}</div>
                <div className="text-base font-bold text-cyan-300">
                  {eqResult.ci95
                    ? `${(eqResult.ci95[0] * 100).toFixed(1)}% – ${(eqResult.ci95[1] * 100).toFixed(1)}%`
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">{t("intel.halfSplit")}</div>
                <div className="text-sm font-semibold text-slate-200">
                  H1 {eqResult.stability?.firstHalf?.estimate != null ? `${(eqResult.stability.firstHalf.estimate * 100).toFixed(0)}%` : "—"} vs H2{" "}
                  {eqResult.stability?.secondHalf?.estimate != null ? `${(eqResult.stability.secondHalf.estimate * 100).toFixed(0)}%` : "—"}
                </div>
              </div>
            </div>
            {(eqGrade.ciWidthPp !== null || eqGrade.halfSplitDriftPp !== null) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-emerald-500/20 pt-2 text-[10px] text-slate-400">
                {eqGrade.ciWidthPp !== null && (
                  <span>
                    {t("intel.eq.ciWidth")}:{" "}
                    <strong className={eqGrade.isWideCi ? "text-amber-300" : "text-slate-200"}>
                      {eqGrade.ciWidthPp.toFixed(1)}pp
                    </strong>
                    {eqGrade.isWideCi && (
                      <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[8.5px] font-bold text-amber-200">
                        {t("intel.eq.wideCi")}
                      </span>
                    )}
                  </span>
                )}
                {eqGrade.halfSplitDriftPp !== null && (
                  <span>
                    {t("intel.eq.halfDrift")}:{" "}
                    <strong className={eqGrade.isHalfSplitDrift ? "text-rose-300" : "text-slate-200"}>
                      {eqGrade.halfSplitDriftPp.toFixed(1)}pp
                    </strong>
                    {eqGrade.isHalfSplitDrift && (
                      <span className="ml-1 rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                        {t("intel.eq.drift")}
                      </span>
                    )}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Side-by-Side Edge-Stats Preset & DSL Comparison Card (Progressive Disclosure) */}
      <CollapsibleAuditSection
        storageKey="intel.edge.compare"
        title={t("intel.compare.accordionTitle")}
        count={edgeComparisons.length > 0 ? edgeComparisons.length : undefined}
      >
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                {t("intel.compare.title")} ({edgeComparisons.length}/6)
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={(data.edgeStats.snapshot.edges ?? []).length === 0}
                onClick={onSeedSnapshotComparisons}
                className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
              >
                <Pin className="h-3 w-3" /> {t("intel.compare.seedBtn")}
              </button>
              {edgeComparisons.length > 0 && (
                <button
                  type="button"
                  onClick={() => setEdgeComparisons([])}
                  className="rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  {t("intel.compare.clearBtn")}
                </button>
              )}
            </div>
          </div>
          {edgeComparisons.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
              {t("intel.compare.empty")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                    <th className="py-1.5 pr-3">{t("intel.compare.colLabel")}</th>
                    <th className="py-1.5 pr-3">Symbol</th>
                    <th className="py-1.5 pr-3">{t("intel.compare.colProb")}</th>
                    <th className="py-1.5 pr-3">N</th>
                    <th className="py-1.5 pr-3">{t("intel.compare.colCi")}</th>
                    <th className="py-1.5 pr-3">{t("intel.compare.colDrift")}</th>
                    <th className="py-1.5 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {edgeComparisons.map((c) => {
                    const drift = computeStabilityDeltaPct(c);
                    const driftTone =
                      drift === null
                        ? "text-slate-500"
                        : drift <= 10
                          ? "text-emerald-300"
                          : drift <= 20
                            ? "text-amber-300"
                            : "text-rose-300";
                    return (
                      <tr key={`${c.id}:${c.symbol}`} className="hover:bg-slate-800/30">
                        <td className="max-w-[260px] py-2 pr-3">
                          <div className="truncate font-sans font-medium text-slate-100">{c.label}</div>
                          <div className="truncate text-[9.5px] text-slate-500">{c.dsl}</div>
                        </td>
                        <td className="py-2 pr-3 text-slate-300">{c.symbol}</td>
                        <td className="py-2 pr-3 font-bold text-emerald-400">
                          {c.estimate !== null ? `${(c.estimate * 100).toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-2 pr-3 text-slate-300">{c.n}</td>
                        <td className="py-2 pr-3 text-cyan-300">
                          {c.ci95 ? `${(c.ci95[0] * 100).toFixed(1)}–${(c.ci95[1] * 100).toFixed(1)}%` : "—"}
                        </td>
                        <td className={`py-2 pr-3 font-semibold ${driftTone}`}>
                          {drift !== null ? `${drift.toFixed(1)}pp` : "—"}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setEdgeComparisons((prev) => removeEdgeComparison(prev, c.id, c.symbol))}
                            title={t("intel.compare.removeCd")}
                            className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CollapsibleAuditSection>
    </div>
  );
}
