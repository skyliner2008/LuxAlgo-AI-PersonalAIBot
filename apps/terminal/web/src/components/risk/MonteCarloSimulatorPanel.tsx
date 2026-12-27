import { AlertTriangle, History, Play, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { computeRiskDelta, removeRiskHistory, saveRiskHistory, type RiskHistoryEntry } from "../../riskHistory";
import type { computeRiskOfRuin } from "../../riskOfRuin";
import type { buildRuinTailMatrix } from "../../riskRuinTailMatrix";
import type { computeRiskSensitivitySlope } from "../../riskSensitivitySlope";
import type { computeRiskOptimalFrontier } from "../../riskOptimalFrontier";
import type { computeRiskPfFloor } from "../../riskProfitFactorFloor";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import type { GlobalAppState } from "../../types";
import type { Dispatch, SetStateAction } from "react";

export interface MonteCarloSimulatorPanelProps {
  state: GlobalAppState;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  winRate: string;
  setWinRate: (v: string) => void;
  avgWinR: string;
  setAvgWinR: (v: string) => void;
  tradesPerDay: string;
  setTradesPerDay: (v: string) => void;
  riskPct: string;
  setRiskPct: (v: string) => void;
  simRunning: boolean;
  simResult: Record<string, unknown> | null;
  handleRunSim: () => Promise<void>;
  mcHistory: RiskHistoryEntry[];
  setMcHistory: Dispatch<SetStateAction<RiskHistoryEntry[]>>;
  rorResult: ReturnType<typeof computeRiskOfRuin>;
  ruinTailMatrix: ReturnType<typeof buildRuinTailMatrix>;
  riskSlope: ReturnType<typeof computeRiskSensitivitySlope>;
  riskFrontier: ReturnType<typeof computeRiskOptimalFrontier>;
  riskPfFloor: ReturnType<typeof computeRiskPfFloor>;
  perAttempt: { passProbability?: number; failureBreakdown?: Record<string, number>; avgDaysWhenPassed?: number } | undefined;
  ev: { evTotal?: number; pPositive?: number } | undefined;
  funded: { blownProbability?: number; payoutProbability?: number; horizonTradingDays?: number; avgPayoutEvents?: number; payoutTotal?: { mean?: number } } | undefined;
  isTrailingMode: boolean;
  showTrailingCompressionNote: boolean;
}

export function MonteCarloSimulatorPanel({
  state,
  onToast,
  winRate,
  setWinRate,
  avgWinR,
  setAvgWinR,
  tradesPerDay,
  setTradesPerDay,
  riskPct,
  setRiskPct,
  simRunning,
  simResult,
  handleRunSim,
  mcHistory,
  setMcHistory,
  rorResult,
  ruinTailMatrix,
  riskSlope,
  riskFrontier,
  riskPfFloor,
  perAttempt,
  ev,
  funded,
  isTrailingMode,
  showTrailingCompressionNote,
}: MonteCarloSimulatorPanelProps) {
  const { t } = useI18n();
  return (
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{t("risk.mcTitle")}</h3>
              <p className="text-xs text-slate-400">{t("risk.mcDesc")}</p>
            </div>
            <div className="flex items-center gap-2">
              {state.journal.metrics.winRate !== null && (
                <button
                  onClick={() => {
                    if (state.journal.metrics.winRate !== null) {
                      setWinRate(state.journal.metrics.winRate.toFixed(2));
                    }
                    if (state.journal.metrics.avgWinLossRatio !== null) {
                      setAvgWinR(state.journal.metrics.avgWinLossRatio.toFixed(2));
                    }
                    onToast("ok", t("risk.journalSynced"));
                  }}
                  className="rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                >
                  {t("risk.loadJournal")}
                </button>
              )}
              <button
                disabled={simRunning}
                onClick={() => void handleRunSim()}
                className="flex items-center gap-1.5 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {simRunning ? t("risk.simulating") : t("risk.runPaths")}
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <label className="text-slate-400">
              {t("risk.winRateInput")}
              <input
                type="number"
                step="0.02"
                value={winRate}
                onChange={(e) => setWinRate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.avgWinR")}
              <input
                type="number"
                step="0.1"
                value={avgWinR}
                onChange={(e) => setAvgWinR(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.tradesPerDay")}
              <input
                type="number"
                step="1"
                value={tradesPerDay}
                onChange={(e) => setTradesPerDay(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.riskPerTrade")}
              <input
                type="number"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
          </div>

          {/* Live Kelly Criterion & Risk-of-Ruin Telemetry Strip */}
          {rorResult.valid && (
            <div className="mt-3 rounded-lg border border-slate-800 bg-[#090c13] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-200">{t("risk.ror.title")}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {rorResult.overKelly && (
                    <span className="shrink-0 whitespace-nowrap rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-amber-300">
                      {t("risk.ror.overKelly")}
                    </span>
                  )}
                  <span
                    className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold ring-1 ${
                      rorResult.tier === "optimal"
                        ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                        : rorResult.tier === "caution"
                          ? "bg-amber-500/15 text-amber-300 ring-amber-500/40"
                          : "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                    }`}
                  >
                    {rorResult.tier === "optimal"
                      ? t("risk.ror.tierOptimal")
                      : rorResult.tier === "caution"
                        ? t("risk.ror.tierCaution")
                        : rorResult.tier === "high"
                          ? t("risk.ror.tierHigh")
                          : t("risk.ror.tierNeg")}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-5">
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.expR")}</div>
                  <div className={`mt-0.5 font-bold ${rorResult.expectancyR > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {rorResult.expectancyR >= 0 ? "+" : ""}{rorResult.expectancyR.toFixed(2)}R
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.fullKelly")}</div>
                  <div className="mt-0.5 font-bold text-slate-200">{rorResult.fullKellyPct.toFixed(1)}%</div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.halfKelly")}</div>
                  <div className="mt-0.5 font-bold text-cyan-300">{rorResult.halfKellyPct.toFixed(1)}%</div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.estimate")}</div>
                  <div
                    className={`mt-0.5 font-bold ${
                      rorResult.riskOfRuinPct < 5
                        ? "text-emerald-400"
                        : rorResult.riskOfRuinPct < 20
                          ? "text-amber-300"
                          : "text-rose-400"
                    }`}
                  >
                    {rorResult.riskOfRuinPct < 0.01 ? "<0.01%" : `${rorResult.riskOfRuinPct.toFixed(2)}%`}
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.units")}</div>
                  <div className="mt-0.5 font-bold text-slate-200">{rorResult.unitsToRuin.toFixed(1)}R</div>
                </div>
              </div>
            </div>
          )}

          {ruinTailMatrix.valid && (
            <div className="mt-2.5 rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                  {t("risk.rtail.title")}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-[9.5px] text-slate-400">
                  <span>
                    {t("risk.rtail.safe")} {ruinTailMatrix.safeCellCount}/{ruinTailMatrix.totalCells}
                  </span>
                  {ruinTailMatrix.bestSafeCell ? (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">
                      {t("risk.rtail.best")} {ruinTailMatrix.bestSafeCell.ddPct}%×{ruinTailMatrix.bestSafeCell.riskPct}%
                    </span>
                  ) : (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-300">
                      {t("risk.rtail.noSafe")}
                    </span>
                  )}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-center">
                  <thead>
                    <tr className="text-[9px] text-slate-500">
                      <th className="pb-1 text-left font-medium">{t("risk.rtail.dd")}</th>
                      {ruinTailMatrix.riskBands.map((band) => (
                        <th key={band} className="pb-1 font-medium">
                          {band.toFixed(1)}%
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ruinTailMatrix.rows.map((row) => (
                      <tr key={row.ddPct} className="border-t border-slate-800/70">
                        <td className="py-1 text-left font-semibold text-slate-300">
                          {row.ddPct}%
                        </td>
                        {row.cells.map((cell) => (
                          <td
                            key={`${cell.ddPct}-${cell.riskPct}`}
                            className={`py-1 font-semibold ${
                              cell.tier === "safe"
                                ? "text-emerald-300"
                                : cell.tier === "caution"
                                  ? "text-amber-300"
                                  : "text-rose-300"
                            }`}
                          >
                            {cell.riskOfRuinPct < 0.01 ? "<0.01%" : `${cell.riskOfRuinPct.toFixed(1)}%`}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <CollapsibleAuditSection
                storageKey="luxalgo.risk.deepMc"
                title={t("risk.deepMc.title")}
                count={3}
                compact
              >
              {riskSlope.valid && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono text-[10px] tabular-nums">
                  <span className="font-sans text-[10px] font-semibold text-slate-300">
                    {t("risk.slope.title")}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span>
                      {t("risk.slope.up")}{" "}
                      <strong
                        className={
                          riskSlope.upDeltaRuinPp >= 5
                            ? "text-rose-300"
                            : riskSlope.upDeltaRuinPp >= 1.5
                              ? "text-amber-300"
                              : "text-emerald-300"
                        }
                      >
                        {riskSlope.upDeltaRuinPp >= 0 ? "+" : ""}
                        {riskSlope.upDeltaRuinPp.toFixed(1)}pp
                      </strong>
                    </span>
                    <span>
                      {t("risk.slope.down")}{" "}
                      <strong className="text-emerald-300">
                        -{Math.max(0, riskSlope.downSaveRuinPp).toFixed(1)}pp
                      </strong>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        riskSlope.tier === "steep" || riskSlope.tier === "negative_ev"
                          ? "bg-rose-500/20 text-rose-300"
                          : riskSlope.tier === "moderate"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {riskSlope.tier === "steep"
                        ? t("risk.slope.steep")
                        : riskSlope.tier === "moderate"
                          ? t("risk.slope.moderate")
                          : riskSlope.tier === "negative_ev"
                            ? t("risk.slope.negEv")
                            : t("risk.slope.flat")}
                    </span>
                  </div>
                </div>
              )}
              {riskFrontier.valid && (
                <div className="mt-1.5 space-y-1 border-t border-slate-800/60 pt-1.5 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10px] font-semibold text-slate-300">
                      {t("risk.front.title")}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                      <span>
                        {t("risk.front.maxSafe")}{" "}
                        <strong
                          className={
                            riskFrontier.maxSafeRiskPct !== null
                              ? "text-emerald-300"
                              : "text-rose-300"
                          }
                        >
                          {riskFrontier.maxSafeRiskPct !== null
                            ? `${riskFrontier.maxSafeRiskPct.toFixed(2)}%`
                            : t("risk.front.none")}
                        </strong>
                      </span>
                      {riskFrontier.bestRatioRiskPct !== null && (
                        <span>
                          {t("risk.front.bestRatio")}{" "}
                          <strong className="text-cyan-300">
                            {riskFrontier.bestRatioRiskPct.toFixed(2)}% (
                            {riskFrontier.bestRatioValue.toFixed(2)}x)
                          </strong>
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                          riskFrontier.status === "within_cap"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : riskFrontier.status === "over_cap"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {riskFrontier.status === "within_cap"
                          ? t("risk.front.withinCap")
                          : riskFrontier.status === "over_cap"
                            ? t("risk.front.overCap")
                            : riskFrontier.status === "negative_ev"
                              ? t("risk.front.negEv")
                              : t("risk.front.noSafe")}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {riskFrontier.points.map((pt) => (
                      <span
                        key={pt.riskPct}
                        className={`rounded border px-1.5 py-0.5 text-[9px] ${
                          pt.isMaxSafe
                            ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                            : pt.isBestRatio
                              ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200"
                              : pt.safeUnderCap
                                ? "border-slate-700/80 bg-slate-900/60 text-slate-300"
                                : "border-rose-500/35 bg-rose-950/30 text-rose-300"
                        }`}
                      >
                        {pt.riskPct.toFixed(2)}%: {pt.ruinPct.toFixed(1)}%
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {riskPfFloor.valid && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1.5 font-mono text-[10px] tabular-nums">
                  <span className="font-sans text-[10px] font-semibold text-slate-300">
                    {t("risk.pff.title")}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span>
                      {t("risk.pff.beWr")}{" "}
                      <strong className="text-slate-200">
                        {riskPfFloor.breakEvenWrPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span>
                      {t("risk.pff.margin")}{" "}
                      <strong
                        className={
                          riskPfFloor.wrMarginPp <= 0
                            ? "text-rose-300"
                            : riskPfFloor.wrMarginPp < 5
                              ? "text-amber-300"
                              : "text-emerald-300"
                        }
                      >
                        {riskPfFloor.wrMarginPp >= 0 ? "+" : ""}
                        {riskPfFloor.wrMarginPp.toFixed(1)}pp
                      </strong>
                    </span>
                    <span>
                      {t("risk.pff.impliedPf")}{" "}
                      <strong className="text-cyan-300">
                        {riskPfFloor.pfInfinite
                          ? "∞"
                          : riskPfFloor.impliedPf !== null
                            ? riskPfFloor.impliedPf.toFixed(2)
                            : "—"}
                      </strong>
                    </span>
                    {riskPfFloor.minAvgWinRAtCurrentWr !== null && (
                      <span>
                        {t("risk.pff.minR")}{" "}
                        <strong className="text-slate-200">
                          {riskPfFloor.minAvgWinRAtCurrentWr.toFixed(2)}R
                        </strong>
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        riskPfFloor.tier === "below_be"
                          ? "bg-rose-500/20 text-rose-300"
                          : riskPfFloor.tier === "thin"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {riskPfFloor.tier === "robust"
                        ? t("risk.pff.robust")
                        : riskPfFloor.tier === "solid"
                          ? t("risk.pff.solid")
                          : riskPfFloor.tier === "thin"
                            ? t("risk.pff.thin")
                            : t("risk.pff.belowBe")}
                    </span>
                  </div>
                </div>
              )}
              </CollapsibleAuditSection>
            </div>
          )}

          {perAttempt && (
            <div className="mt-4 space-y-2.5 rounded border border-cyan-500/30 bg-cyan-950/20 p-3 font-mono text-xs tabular-nums">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.passProb")}</div>
                  <div className="mt-1 text-xl font-bold text-emerald-400">
                    {((perAttempt.passProbability ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.expectedValue")}</div>
                  <div className={`mt-1 text-xl font-bold ${(ev?.evTotal ?? 0) >= 0 ? "text-cyan-300" : "text-rose-400"}`}>
                    ${Math.round(ev?.evTotal ?? 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.blownProb")}</div>
                  <div className="mt-1 text-xl font-bold text-amber-300">
                    {((funded?.blownProbability ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.avgDaysPass")}</div>
                  <div className="mt-1 text-xl font-bold text-slate-100">
                    {(perAttempt.avgDaysWhenPassed ?? 0).toFixed(1)}d
                  </div>
                </div>
              </div>

              {funded && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-cyan-500/20 pt-2 text-[10.5px] text-slate-300">
                  <span>
                    {t("risk.fundedHorizon")}:{" "}
                    <strong className="text-slate-100">{funded.horizonTradingDays ?? 90}d</strong>
                  </span>
                  <span>
                    {t("risk.payoutProb")}:{" "}
                    <strong className="text-emerald-300">
                      {((funded.payoutProbability ?? 0) * 100).toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    {t("risk.avgPayouts")}:{" "}
                    <strong className="text-cyan-300">{(funded.avgPayoutEvents ?? 0).toFixed(1)}x</strong>
                  </span>
                  <span>
                    {t("risk.meanPayout")}:{" "}
                    <strong className="text-slate-100">
                      ${Math.round(funded.payoutTotal?.mean ?? 0).toLocaleString()}
                    </strong>
                  </span>
                  <span className="text-slate-400">{t("risk.withdrawalModelNote")}</span>
                </div>
              )}

              {showTrailingCompressionNote && (
                <div className="rounded border border-amber-500/35 bg-amber-950/25 px-2.5 py-2 font-sans text-[11px] leading-snug text-amber-200/95">
                  {t("risk.trailingBufferWarn")}
                </div>
              )}
            </div>
          )}

          {mcHistory.length > 0 && (
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#090c13] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <History className="h-3.5 w-3.5 text-cyan-400" />
                  <span>{t("risk.hist.title")}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMcHistory([]);
                    saveRiskHistory([]);
                  }}
                  className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                >
                  {t("risk.hist.clear")}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-800 text-left text-[10px] text-slate-500">
                      <th className="py-1 pr-2 font-medium">{t("risk.hist.colScenario")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colPass")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colBlown")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colPayout")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colEv")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colDelta")}</th>
                      <th className="w-6 py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {mcHistory.map((row, idx) => {
                      const latest = mcHistory[0];
                      const delta = latest && idx > 0 ? computeRiskDelta(latest, row) : null;
                      return (
                        <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                          <td className="py-1.5 pr-2 text-slate-200">
                            <span className="font-semibold">{(row.winRate * 100).toFixed(0)}%</span> · {row.avgWinR.toFixed(1)}R · {row.riskPct}%
                            <span className="ml-1.5 text-[9.5px] text-slate-500">{row.mode === "static-initial" ? "STATIC" : "TRAIL"}</span>
                            {idx === 0 && (
                              <span className="ml-1.5 rounded bg-cyan-500/20 px-1 py-0.5 text-[9px] font-bold text-cyan-300">
                                {t("risk.hist.latest")}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right text-emerald-300">{(row.passProb * 100).toFixed(1)}%</td>
                          <td className="px-2 py-1.5 text-right text-rose-300">{(row.blownProb * 100).toFixed(1)}%</td>
                          <td className="px-2 py-1.5 text-right text-cyan-300">{(row.payoutProb * 100).toFixed(1)}%</td>
                          <td className="px-2 py-1.5 text-right text-slate-100">${Math.round(row.evTotal).toLocaleString()}</td>
                          <td className="px-2 py-1.5 text-right">
                            {delta ? (
                              <span className={delta.evTotalUsd >= 0 ? "text-emerald-400" : "text-rose-400"}>
                                {delta.evTotalUsd >= 0 ? "+" : ""}${Math.round(delta.evTotalUsd).toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-1.5 text-right">
                            <button
                              type="button"
                              aria-label={t("risk.hist.removeCd")}
                              onClick={() => {
                                setMcHistory((prev) => {
                                  const next = removeRiskHistory(prev, row.id);
                                  saveRiskHistory(next);
                                  return next;
                                });
                              }}
                              className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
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
            </div>
          )}
        </div>
  );
}

