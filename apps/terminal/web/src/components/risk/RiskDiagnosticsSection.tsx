import { useI18n } from "../../i18n";
import { formatAsymmetryRatio, type computeRiskAsymmetryRatio } from "../../riskAsymmetryRatio";
import type { computeRiskBurnRate } from "../../riskBurnRate";
import type { computeRiskFloorCushion } from "../../riskFloorCushion";
import type { computeRiskKellySizing } from "../../riskKellySizing";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export interface RiskDiagnosticsSectionProps {
  burnRate: ReturnType<typeof computeRiskBurnRate>;
  asymmetryRatio: ReturnType<typeof computeRiskAsymmetryRatio>;
  floorCushion: ReturnType<typeof computeRiskFloorCushion>;
  kellyMeta: { result: ReturnType<typeof computeRiskKellySizing>; source: "journal" | "sim" };
}

export function RiskDiagnosticsSection({
  burnRate,
  asymmetryRatio,
  floorCushion,
  kellyMeta,
}: RiskDiagnosticsSectionProps) {
  const { t } = useI18n();
  const kellySizing = kellyMeta.result;
  return (
              <CollapsibleAuditSection
                storageKey="luxalgo.risk.deepDiagnostics"
                title={t("risk.deepDiag.title")}
                count={4}
              >
              {/* Intraday Loss Burn-Rate & Trades-Left Estimate */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] ${
                  burnRate.tier === "breached" || burnRate.tier === "critical"
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
                    : burnRate.tier === "caution"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-slate-800/80 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      burnRate.tier === "breached" || burnRate.tier === "critical"
                        ? "bg-rose-500/20 text-rose-300"
                        : burnRate.tier === "caution"
                          ? "bg-amber-500/20 text-amber-300"
                          : burnRate.tier === "safe"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {burnRate.tier === "breached"
                      ? t("risk.burn.breached")
                      : burnRate.tier === "critical"
                        ? t("risk.burn.critical")
                        : burnRate.tier === "caution"
                          ? t("risk.burn.caution")
                          : burnRate.tier === "safe"
                            ? t("risk.burn.safe")
                            : t("risk.burn.noLosses")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.burn.title")}:{" "}
                    <strong className="text-slate-100">
                      {burnRate.avgLossUsd !== null
                        ? `-$${Math.round(burnRate.avgLossUsd).toLocaleString()}`
                        : "—"}
                    </strong>
                    {burnRate.sampleCount > 0 ? ` (${burnRate.sampleCount})` : ""}
                  </span>
                </div>
                <span className="whitespace-nowrap font-semibold">
                  {burnRate.lossesLeftAvg !== null
                    ? `${burnRate.lossesLeftAvg} ${t("risk.burn.left")}`
                    : "—"}
                  {burnRate.lossesLeftWorst !== null && burnRate.lossesLeftWorst !== burnRate.lossesLeftAvg
                    ? ` · ${t("risk.burn.worst")} ${burnRate.lossesLeftWorst}`
                    : ""}
                </span>
              </div>

              {/* Target-vs-Headroom Asymmetry Ratio Pill */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] ${
                  asymmetryRatio.tier === "breached" || asymmetryRatio.tier === "tight"
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
                    : asymmetryRatio.tier === "balanced"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-emerald-500/25 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      asymmetryRatio.tier === "breached" || asymmetryRatio.tier === "tight"
                        ? "bg-rose-500/20 text-rose-300"
                        : asymmetryRatio.tier === "balanced"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {asymmetryRatio.tier === "passed"
                      ? t("risk.asym.passed")
                      : asymmetryRatio.tier === "breached"
                        ? t("risk.asym.breached")
                        : asymmetryRatio.tier === "tight"
                          ? t("risk.asym.tight")
                          : asymmetryRatio.tier === "balanced"
                            ? t("risk.asym.balanced")
                            : t("risk.asym.favorable")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.asym.title")}:{" "}
                    <strong className="text-slate-100">{formatAsymmetryRatio(asymmetryRatio.requiredRR)}</strong>
                    {" · "}
                    {asymmetryRatio.bindingBasis === "daily"
                      ? t("risk.asym.daily")
                      : asymmetryRatio.bindingBasis === "max"
                        ? t("risk.asym.max")
                        : t("risk.asym.tie")}
                  </span>
                </div>
                <span className="whitespace-nowrap font-semibold">
                  {t("risk.asym.daily")} {formatAsymmetryRatio(asymmetryRatio.dailyRequiredRR)} · {t("risk.asym.max")}{" "}
                  {formatAsymmetryRatio(asymmetryRatio.maxRequiredRR)}
                </span>
              </div>

              {/* Profit-Buffer vs Trailing Floor Cushion Strip */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] tabular-nums ${
                  floorCushion.tier === "breached" || floorCushion.tier === "danger"
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
                    : floorCushion.tier === "watch"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-cyan-500/25 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      floorCushion.tier === "breached" || floorCushion.tier === "danger"
                        ? "bg-rose-500/20 text-rose-300"
                        : floorCushion.tier === "watch"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {floorCushion.tier === "breached"
                      ? t("risk.fcush.breached")
                      : floorCushion.tier === "danger"
                        ? t("risk.fcush.danger")
                        : floorCushion.tier === "watch"
                          ? t("risk.fcush.watch")
                          : t("risk.fcush.safe")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.fcush.title")}:{" "}
                    <strong className="text-slate-100">
                      ${Math.round(floorCushion.cushionUsd).toLocaleString()}
                    </strong>
                    {floorCushion.cushionR !== null && (
                      <strong className="ml-1 text-cyan-300">
                        ({floorCushion.cushionR.toFixed(1)}R)
                      </strong>
                    )}
                  </span>
                </div>
                <span className="whitespace-nowrap text-[10px] text-slate-400">
                  {t("risk.fcush.buf")}{" "}
                  <strong className={floorCushion.profitBufferUsd > 0 ? "text-emerald-300" : "text-slate-300"}>
                    ${Math.round(floorCushion.profitBufferUsd).toLocaleString()}
                  </strong>
                  {" · "}
                  {t("risk.fcush.unitR")} ${Math.round(floorCushion.oneRiskUsd).toLocaleString()}
                </span>
              </div>

              {/* Kelly-Fraction & Optimal Position-Risk Pill */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] tabular-nums ${
                  kellySizing.tier === "aggressive" || kellySizing.tier === "negative_edge"
                    ? "border-rose-500/40 bg-rose-950/20 text-rose-200"
                    : kellySizing.tier === "optimal"
                      ? "border-emerald-500/35 bg-emerald-950/15 text-emerald-200"
                      : kellySizing.tier === "conservative"
                        ? "border-cyan-500/25 bg-[#090c13] text-slate-300"
                        : "border-slate-700/70 bg-[#090c13] text-slate-400"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      kellySizing.tier === "aggressive" || kellySizing.tier === "negative_edge"
                        ? "bg-rose-500/20 text-rose-300"
                        : kellySizing.tier === "optimal"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : kellySizing.tier === "conservative"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {kellySizing.tier === "aggressive"
                      ? t("risk.kelly.aggressive")
                      : kellySizing.tier === "negative_edge"
                        ? t("risk.kelly.negativeEdge")
                        : kellySizing.tier === "optimal"
                          ? t("risk.kelly.optimal")
                          : kellySizing.tier === "conservative"
                            ? t("risk.kelly.conservative")
                            : t("risk.kelly.insufficient")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.kelly.title")}
                    <span className="ml-1 text-[9px] text-slate-500">
                      ({kellyMeta.source === "journal" ? t("risk.kelly.srcJournal") : t("risk.kelly.srcSim")})
                    </span>
                  </span>
                </div>
                <span className="whitespace-nowrap text-[10px] text-slate-400">
                  {kellySizing.quarterKellyPct !== null && kellySizing.halfKellyPct !== null ? (
                    <>
                      {t("risk.kelly.quarter")}{" "}
                      <strong className="text-cyan-300">{kellySizing.quarterKellyPct.toFixed(1)}%</strong>
                      {" · "}
                      {t("risk.kelly.half")}{" "}
                      <strong className="text-slate-100">{kellySizing.halfKellyPct.toFixed(1)}%</strong>
                      {" · "}
                      {t("risk.kelly.current")}{" "}
                      <strong
                        className={
                          kellySizing.tier === "aggressive" || kellySizing.tier === "negative_edge"
                            ? "text-rose-300"
                            : kellySizing.tier === "optimal"
                              ? "text-emerald-300"
                              : "text-cyan-300"
                        }
                      >
                        {kellySizing.currentRiskPct.toFixed(2)}%
                      </strong>
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              </CollapsibleAuditSection>
  );
}

