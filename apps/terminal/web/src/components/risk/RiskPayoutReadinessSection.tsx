import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { useI18n } from "../../i18n";
import type { useRiskAnalytics } from "./useRiskAnalytics";

type RiskAnalyticsSubset = ReturnType<typeof useRiskAnalytics>;

export interface RiskPayoutReadinessSectionProps {
  payoutTrack: RiskAnalyticsSubset["payoutTrack"];
  resetBudget: RiskAnalyticsSubset["resetBudget"];
  consistencyGate: RiskAnalyticsSubset["consistencyGate"];
  targetEta: RiskAnalyticsSubset["targetEta"];
  challengeDays: RiskAnalyticsSubset["challengeDays"];
  payoutChecklist: RiskAnalyticsSubset["payoutChecklist"];
  minTradingDays: 4 | 5;
  setMinTradingDays: (days: 4 | 5) => void;
}

export function RiskPayoutReadinessSection({
  payoutTrack,
  resetBudget,
  consistencyGate,
  targetEta,
  challengeDays,
  payoutChecklist,
  minTradingDays,
  setMinTradingDays,
}: RiskPayoutReadinessSectionProps) {
  const { t } = useI18n();
  return (
    <>
              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>{t("risk.payout.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        payoutTrack.tier === "passed"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : payoutTrack.tier === "close"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : payoutTrack.tier === "underwater"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {t(`risk.payout.tier.${payoutTrack.tier}`)}
                    </span>
                  </span>
                  <span className={payoutTrack.netProfitUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                    {payoutTrack.progressPct.toFixed(1)}% (${Math.round(payoutTrack.netProfitUsd).toLocaleString()} / ${Math.round(payoutTrack.targetUsd).toLocaleString()})
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      payoutTrack.passed
                        ? "bg-emerald-400"
                        : payoutTrack.tier === "close"
                          ? "bg-cyan-400"
                          : "bg-amber-400"
                    }`}
                    style={{ width: `${payoutTrack.barPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>{t("risk.payout.remaining")}: ${Math.round(payoutTrack.remainingToTargetUsd).toLocaleString()}</span>
                  <span>{t("risk.payout.est")}: <strong className="text-emerald-300">${Math.round(payoutTrack.estimatedPayoutUsd).toLocaleString()}</strong></span>
                  <span>{t("risk.payout.bufRatio")}: <strong className="text-cyan-300">{payoutTrack.bufferToTargetRatio.toFixed(2)}x</strong></span>
                </div>
              </div>

              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span>{t("risk.reset.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        resetBudget.tier === "locked"
                          ? "bg-rose-500/20 text-rose-300"
                          : resetBudget.tier === "caution"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {t(`risk.reset.tier.${resetBudget.tier}`)}
                    </span>
                  </span>
                  <span className="text-cyan-300">
                    {t("risk.reset.nextReset")} <strong>{resetBudget.formattedCountdown}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>{t("risk.reset.perTrade")}: <strong className="text-slate-200">${Math.round(resetBudget.oneRBudgetUsd).toLocaleString()}</strong></span>
                  <span>{t("risk.reset.tradesLeft")}: <strong className={resetBudget.tier === "locked" ? "text-rose-400" : resetBudget.tier === "caution" ? "text-amber-300" : "text-emerald-300"}>{resetBudget.remainingTradesAt1R}</strong></span>
                  <span>{t("risk.reset.avgBudget")}: <strong className="text-cyan-300">${Math.round(resetBudget.perTradeCapUsd).toLocaleString()}</strong></span>
                </div>
              </div>

              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>{t("risk.consist.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        consistencyGate.status === "pass"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : consistencyGate.status === "warn"
                            ? "bg-amber-500/20 text-amber-300"
                            : consistencyGate.status === "breach"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {consistencyGate.status === "pass"
                        ? t("risk.consist.pass")
                        : consistencyGate.status === "warn"
                          ? t("risk.consist.warn")
                          : consistencyGate.status === "breach"
                            ? t("risk.consist.breach")
                            : t("risk.consist.noProfit")}
                    </span>
                  </span>
                  <span className="text-slate-300">
                    {t("risk.consist.share")}:{" "}
                    <strong
                      className={
                        consistencyGate.status === "pass"
                          ? "text-emerald-300"
                          : consistencyGate.status === "warn"
                            ? "text-amber-300"
                            : consistencyGate.status === "breach"
                              ? "text-rose-300"
                              : "text-slate-400"
                      }
                    >
                      {consistencyGate.bestDaySharePct !== null
                        ? `${consistencyGate.bestDaySharePct.toFixed(1)}%`
                        : "—"}
                    </strong>
                    <span className="text-slate-500"> / {consistencyGate.targetSharePct}%</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>
                    {t("risk.consist.bestDay")}:{" "}
                    <strong className="text-slate-200">
                      {consistencyGate.bestDayKey
                        ? `${consistencyGate.bestDayKey.slice(5)} (${consistencyGate.bestDayPnl >= 0 ? "+" : "-"}$${Math.round(Math.abs(consistencyGate.bestDayPnl)).toLocaleString()})`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    {consistencyGate.payoutEligible ? (
                      <strong className="text-emerald-300">{t("risk.consist.eligible")}</strong>
                    ) : consistencyGate.extraProfitNeededUsd > 0 ? (
                      <>
                        {t("risk.consist.needMore")}:{" "}
                        <strong className="text-amber-300">
                          +${Math.ceil(consistencyGate.extraProfitNeededUsd).toLocaleString()}
                        </strong>
                      </>
                    ) : (
                      <span>{t("risk.consist.empty")}</span>
                    )}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span className="font-sans text-[10px] font-semibold text-slate-300">
                      {t("risk.eta.title")}:
                    </span>
                    <strong className="text-slate-100">
                      {targetEta.estimatedDays !== null ? `${targetEta.estimatedDays}d` : "—"}
                    </strong>
                    {targetEta.effectiveDailyPaceUsd !== null && (
                      <span>
                        +${Math.round(targetEta.effectiveDailyPaceUsd).toLocaleString()}/d
                        {targetEta.isCappedByConsistency ? ` (${t("risk.eta.capped")})` : ""}
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      targetEta.tier === "ready" || targetEta.tier === "fast"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : targetEta.tier === "steady"
                          ? "bg-cyan-500/15 text-cyan-300"
                          : targetEta.tier === "long"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {targetEta.tier === "ready"
                      ? t("risk.eta.ready")
                      : targetEta.tier === "fast"
                        ? t("risk.eta.fast")
                        : targetEta.tier === "steady"
                          ? t("risk.eta.steady")
                          : targetEta.tier === "long"
                            ? t("risk.eta.long")
                            : t("risk.eta.noEdge")}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 rounded border border-slate-800/80 bg-slate-950/60 p-2 text-[11px]">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>{t("risk.days.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        challengeDays.challengeReady
                          ? "bg-emerald-500/20 text-emerald-300"
                          : challengeDays.daysMet
                            ? "bg-sky-500/15 text-sky-300"
                            : challengeDays.status === "in_progress"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {challengeDays.challengeReady
                        ? t("risk.days.challengeReady")
                        : challengeDays.daysMet
                          ? t("risk.days.ready")
                          : challengeDays.status === "in_progress"
                            ? t("risk.days.inProgress")
                            : t("risk.days.notStarted")}
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    {([4, 5] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setMinTradingDays(days)}
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold transition ${
                          minTradingDays === days
                            ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                            : "bg-slate-900 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {days}d
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mb-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
                  <div
                    className={`h-full rounded-full transition-all ${
                      challengeDays.challengeReady
                        ? "bg-emerald-400"
                        : challengeDays.daysMet
                          ? "bg-sky-400"
                          : "bg-amber-400"
                    }`}
                    style={{ width: `${challengeDays.progressPct.toFixed(1)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>
                    {t("risk.days.completed")}:{" "}
                    <strong className="text-slate-200">
                      {challengeDays.completedDays}/{challengeDays.minTradingDays}
                    </strong>
                    {challengeDays.todayActive && (
                      <span className="ml-1.5 text-emerald-300">· {t("risk.days.todayDone")}</span>
                    )}
                  </span>
                  <span>
                    {challengeDays.challengeReady ? (
                      <strong className="text-emerald-300">{t("risk.days.challengeReady")}</strong>
                    ) : challengeDays.daysMet ? (
                      <span className="text-sky-300">{t("risk.days.pendingGates")}</span>
                    ) : (
                      <>
                        {t("risk.days.remaining")}:{" "}
                        <strong className="text-amber-300">{challengeDays.remainingDays}d</strong>
                      </>
                    )}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 rounded border border-slate-800/80 bg-slate-950/60 p-2 text-[10.5px]">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>
                      {t("risk.ready.title")} ({payoutChecklist.passedCount}/{payoutChecklist.totalGates})
                    </span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        payoutChecklist.overallStatus === "ready"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : payoutChecklist.overallStatus === "blocked"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {payoutChecklist.overallStatus === "ready"
                        ? t("risk.ready.ready")
                        : payoutChecklist.overallStatus === "blocked"
                          ? t("risk.ready.blocked")
                          : t("risk.ready.inProgress")}
                    </span>
                  </span>
                  {payoutChecklist.payoutReady && payoutChecklist.estimatedPayoutUsd > 0 ? (
                    <span className="text-[10px] text-emerald-300">
                      {t("risk.ready.estPayout")}:{" "}
                      <strong>${Math.round(payoutChecklist.estimatedPayoutUsd).toLocaleString()}</strong>
                    </span>
                  ) : payoutChecklist.blockerReason ? (
                    <span className="text-[9.5px] font-semibold text-rose-300">
                      {payoutChecklist.blockerReason}
                    </span>
                  ) : null}
                </div>
                <div className="space-y-1 text-[10px]">
                  {payoutChecklist.gates.map((gate) => (
                    <div key={gate.id} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        {gate.status === "pass" ? (
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                        ) : gate.status === "blocked" ? (
                          <XCircle className="h-3 w-3 shrink-0 text-rose-400" />
                        ) : (
                          <Clock className="h-3 w-3 shrink-0 text-amber-400" />
                        )}
                        <span>
                          {gate.id === "target"
                            ? t("risk.ready.gateTarget")
                            : gate.id === "consistency"
                              ? t("risk.ready.gateConsistency")
                              : t("risk.ready.gateDays")}
                        </span>
                      </span>
                      <span
                        className={
                          gate.status === "pass"
                            ? "font-semibold text-emerald-300"
                            : gate.status === "blocked"
                              ? "font-semibold text-rose-300"
                              : "text-slate-400"
                        }
                      >
                        {gate.detail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
    </>
  );
}
