import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import type { PineRunSnapshot } from "../../pineCompare";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../../pineTearsheet";
import { computePineCalmar } from "../../pineCalmarPill";
import { computePineRegimeDensity } from "../../pineRegimeDensity";
import { PineDiagnosticsStripRows } from "./PineDiagnosticsStripRows";
import { PineSnapshotCompareTable } from "./PineSnapshotCompareTable";
import { computePineRecoveryTime } from "../../pineRecoveryTime";
import { computePineTradeClustering } from "../../pineTradeClustering";
import { computePineWinLossStreak } from "../../pineWinLossStreak";
import {
  formatLatencyMs,
  savePineLatencyHistory,
  summarizePineLatency,
  type PineLatencySample,
} from "../../pineLatencyHistory";
import type { GlobalAppState } from "../../types";

export interface PineLatencySparklineProps {
  pineLatencyHistory: PineLatencySample[];
  setPineLatencyHistory: Dispatch<SetStateAction<PineLatencySample[]>>;
  pineLatencySummary: ReturnType<typeof summarizePineLatency>;
}

export function PineLatencySparkline({
  pineLatencyHistory,
  setPineLatencyHistory,
  pineLatencySummary,
}: PineLatencySparklineProps) {
  const { t } = useI18n();
  return (
    <>
                {pineLatencySummary.count > 0 && (
                  <div className="mt-1.5 border-t border-slate-800/80 pt-1.5">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9.5px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-slate-500">
                          {t("term.pineLat.title")} ({pineLatencySummary.count}):
                        </span>
                        <span>
                          {t("term.pineLat.avg")}{" "}
                          <strong className="text-slate-200">{formatLatencyMs(pineLatencySummary.avgMs)}</strong>
                        </span>
                        <span>
                          {t("term.pineLat.p95")}{" "}
                          <strong className="text-cyan-300">{formatLatencyMs(pineLatencySummary.p95Ms)}</strong>
                        </span>
                        <span>
                          {t("term.pineLat.max")}{" "}
                          <strong className={pineLatencySummary.hasSlowRun ? "text-rose-300" : "text-slate-200"}>
                            {formatLatencyMs(pineLatencySummary.maxMs)}
                          </strong>
                        </span>
                        {pineLatencySummary.hasSlowRun && (
                          <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                            {t("term.pineLat.slow")} {pineLatencySummary.slowCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPineLatencyHistory([]);
                          savePineLatencyHistory([]);
                        }}
                        title={t("term.pineLat.clear")}
                        aria-label={t("term.pineLat.clear")}
                        className="rounded px-1 text-[9px] text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                      >
                        ×
                      </button>
                    </div>
                    <div className="flex h-5 items-end gap-1">
                      {pineLatencyHistory.map((sample) => {
                        const denom = Math.max(pineLatencySummary.maxMs ?? 1, 100);
                        const heightPct = Math.max(18, Math.min(100, (sample.durationMs / denom) * 100));
                        const barColor =
                          sample.durationMs >= pineLatencySummary.slowThresholdMs
                            ? "bg-rose-400"
                            : sample.durationMs >= 2000
                              ? "bg-amber-400"
                              : "bg-emerald-400";
                        return (
                          <div
                            key={sample.id}
                            title={`${sample.strategyId} · ${sample.symbol} ${sample.timeframe} · ${formatLatencyMs(sample.durationMs)} (${sample.bars}b)`}
                            className={`flex-1 rounded-t-sm ${barColor} opacity-85 transition-all hover:opacity-100`}
                            style={{ height: `${heightPct.toFixed(0)}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
    </>
  );
}

export interface PineTearsheetAndCompareProps {
  state: GlobalAppState;
  pineDiagCount: number;
  pineTearsheet: ReturnType<typeof buildPineBacktestTearsheet>;
  pineSvg: ReturnType<typeof buildEquitySvgGeometry> | null;
  pineCalmar: ReturnType<typeof computePineCalmar>;
  pineRegime: ReturnType<typeof computePineRegimeDensity>;
  pineRecovery: ReturnType<typeof computePineRecoveryTime>;
  pineClustering: ReturnType<typeof computePineTradeClustering>;
  pineStreak: ReturnType<typeof computePineWinLossStreak>;
  pineSnapshots: PineRunSnapshot[];
  setPineSnapshots: Dispatch<SetStateAction<PineRunSnapshot[]>>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function PineTearsheetAndCompare({
  state,
  pineDiagCount,
  pineTearsheet,
  pineSvg,
  pineCalmar,
  pineRegime,
  pineRecovery,
  pineClustering,
  pineStreak,
  pineSnapshots,
  setPineSnapshots,
  onToast,
}: PineTearsheetAndCompareProps) {
  const { t } = useI18n();
  return (
    <>
            {pineTearsheet && pineSvg && (
              <div className="mt-2.5 space-y-2 rounded-md border border-slate-800 bg-[#0d121d] p-2.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-sans text-[11px] font-semibold text-slate-200">
                      {t("term.tearsheetTitle")}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                        pineTearsheet.returnPct >= 0
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {pineTearsheet.returnPct >= 0 ? "+" : ""}
                      {pineTearsheet.returnPct.toFixed(2)}%
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {pineTearsheet.closedTrades} {t("term.trades")}
                  </span>
                </div>

                {/* Inline SVG Equity Curve */}
                <div className="relative h-[64px] w-full overflow-hidden rounded border border-slate-800/80 bg-[#080b12]">
                  <svg viewBox="0 0 280 64" className="h-full w-full" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="pineEqGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                          stopOpacity="0.32"
                        />
                        <stop
                          offset="100%"
                          stopColor={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                          stopOpacity="0.02"
                        />
                      </linearGradient>
                    </defs>
                    <line
                      x1="4"
                      y1={pineSvg.baselineY}
                      x2="276"
                      y2={pineSvg.baselineY}
                      stroke="#475569"
                      strokeDasharray="3 3"
                      strokeWidth="0.9"
                    />
                    {pineSvg.areaPath && <path d={pineSvg.areaPath} fill="url(#pineEqGrad)" />}
                    {pineSvg.linePath && (
                      <path
                        d={pineSvg.linePath}
                        fill="none"
                        stroke={pineTearsheet.netProfit >= 0 ? "#10b981" : "#f43f5e"}
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {pineSvg.showPeakDot && (
                      <circle cx={pineSvg.peakX} cy={pineSvg.peakY} r="2.6" fill="#f59e0b" />
                    )}
                    {pineTearsheet.equityPoints.length >= 2 && (
                      <circle
                        cx={pineSvg.endX}
                        cy={pineSvg.endY}
                        r="3"
                        fill={pineTearsheet.netProfit >= 0 ? "#34d399" : "#fb7185"}
                      />
                    )}
                  </svg>
                  {pineTearsheet.equityPoints.length < 2 && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-slate-500">
                      {t("term.tearsheetNoTrades")}
                    </div>
                  )}
                </div>

                {/* 2x3 KPI Tearsheet Grid */}
                <div className="grid grid-cols-3 gap-x-2 gap-y-1.5">
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.netProfit")}</div>
                    <div className={pineTearsheet.netProfit >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                      {pineTearsheet.netProfit >= 0 ? "+" : "-"}${Math.abs(pineTearsheet.netProfit).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.winRate")}</div>
                    <div className="font-bold text-slate-100">
                      {pineTearsheet.winRatePct !== null ? `${pineTearsheet.winRatePct.toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.profitFactor")}</div>
                    <div className="font-bold text-cyan-400">
                      {pineTearsheet.profitFactorInfinite
                        ? "∞"
                        : pineTearsheet.profitFactor !== null
                          ? pineTearsheet.profitFactor.toFixed(2)
                          : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.tearsheetExpectancy")}</div>
                    <div
                      className={
                        pineTearsheet.expectancy === null
                          ? "text-slate-400"
                          : pineTearsheet.expectancy >= 0
                            ? "font-semibold text-emerald-300"
                            : "font-semibold text-rose-300"
                      }
                    >
                      {pineTearsheet.expectancy !== null
                        ? `${pineTearsheet.expectancy >= 0 ? "+" : "-"}$${Math.abs(pineTearsheet.expectancy).toFixed(2)}`
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.maxDd")}</div>
                    <div className="text-rose-300">
                      {pineTearsheet.maxDrawdownPct.toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-slate-400">{t("term.plotsAlerts")}</div>
                    <div className="text-amber-300">
                      {state.pine.lastResult?.plots.length ?? 0} / {state.pine.lastResult?.alerts.length ?? 0}
                    </div>
                  </div>
                </div>
                {(pineTearsheet.avgWin !== null || pineTearsheet.avgLoss !== null) && (
                  <div className="flex items-center justify-between border-t border-slate-800/70 pt-1 text-[9.5px] text-slate-400">
                    <span>{t("term.tearsheetAvgWL")}</span>
                    <span>
                      <span className="text-emerald-300">
                        {pineTearsheet.avgWin !== null ? `+$${pineTearsheet.avgWin.toFixed(2)}` : "—"}
                      </span>
                      {" / "}
                      <span className="text-rose-300">
                        {pineTearsheet.avgLoss !== null ? `-$${Math.abs(pineTearsheet.avgLoss).toFixed(2)}` : "—"}
                      </span>
                    </span>
                  </div>
                )}
                {pineDiagCount > 0 && (
                  <CollapsibleAuditSection
                    compact
                    storageKey="term.pine.diagnostics"
                    title={t("term.pineDiag.title")}
                    count={pineDiagCount}
                  >
                    <PineDiagnosticsStripRows
                      pineCalmar={pineCalmar}
                      pineRegime={pineRegime}
                      pineRecovery={pineRecovery}
                      pineClustering={pineClustering}
                      pineStreak={pineStreak}
                    />
                  </CollapsibleAuditSection>
                )}
              </div>
            )}

            <PineSnapshotCompareTable
              pineSnapshots={pineSnapshots}
              setPineSnapshots={setPineSnapshots}
            />
    </>
  );
}
