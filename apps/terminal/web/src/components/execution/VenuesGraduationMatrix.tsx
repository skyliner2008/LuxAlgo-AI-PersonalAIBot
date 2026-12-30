import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useI18n } from "../../i18n";
import { evaluateBrokerGraduation } from "../../brokerGraduation";
import { buildVenueCapabilityMatrix } from "../../venueMatrix";

export interface VenuesGraduationMatrixProps {
  graduation: ReturnType<typeof evaluateBrokerGraduation>;
  venueMatrix: ReturnType<typeof buildVenueCapabilityMatrix>;
}

/**
 * Broker graduation readiness checklist and capability comparison table.
 * Extracted from VenuesGraduationPanel.tsx (Wave 107, Cycle 601).
 */
export function VenuesGraduationMatrix({
  graduation,
  venueMatrix,
}: VenuesGraduationMatrixProps) {
  const { t } = useI18n();

  return (
    <>
      <div className="mb-3 rounded-lg border border-slate-800/90 bg-[#090c13] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-100">{t("exec.grad.title")}</span>
              <span
                className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                  graduation.tier === "ready"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : graduation.tier === "progressing"
                      ? "bg-cyan-500/20 text-cyan-300"
                      : graduation.tier === "blocked"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-amber-500/20 text-amber-300"
                }`}
              >
                {t(`exec.grad.tier.${graduation.tier}`)}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">{t("exec.grad.subtitle")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <div className="text-right font-mono">
              <div className="text-sm font-bold text-slate-100">{graduation.score}%</div>
              <div className="whitespace-nowrap text-[10px] text-slate-400">
                {graduation.passedCount}/{graduation.totalCount} {t("exec.grad.checksPassed")}
              </div>
            </div>
          </div>
        </div>
        <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full transition-all duration-300 ${
              graduation.tier === "ready"
                ? "bg-emerald-400"
                : graduation.tier === "progressing"
                  ? "bg-cyan-400"
                  : graduation.tier === "blocked"
                    ? "bg-rose-400"
                    : "bg-amber-400"
            }`}
            style={{ width: `${graduation.score}%` }}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {graduation.checks.map((chk) => (
            <div
              key={chk.id}
              className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                chk.status === "pass"
                  ? "border-emerald-500/30 bg-emerald-950/15"
                  : chk.status === "warn"
                    ? "border-amber-500/30 bg-amber-950/15"
                    : "border-rose-500/30 bg-rose-950/15"
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {chk.status === "pass" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : chk.status === "warn" ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                <span className="truncate text-slate-200">{t(`exec.grad.check.${chk.id}`)}</span>
                {chk.critical && (
                  <span className="shrink-0 rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] text-slate-300">
                    {t("exec.grad.criticalTag")}
                  </span>
                )}
              </div>
              <div className="shrink-0 text-right font-mono">
                <div
                  className={`text-[11px] font-semibold ${
                    chk.status === "pass"
                      ? "text-emerald-300"
                      : chk.status === "warn"
                        ? "text-amber-300"
                        : "text-rose-300"
                  }`}
                >
                  {chk.valueText}
                </div>
                <div className="text-[9px] text-slate-500">
                  {t("exec.grad.targetPrefix")} {chk.targetText}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {venueMatrix.totalVenues > 0 && (
        <div className="mb-3 rounded-lg border border-slate-800/90 bg-[#090c13] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">{t("exec.matrix.title")}</span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-slate-400">
              {t("exec.matrix.configured")}: <strong className="text-cyan-300">{venueMatrix.configuredCount}/{venueMatrix.totalVenues}</strong>
              {venueMatrix.errorCount > 0 && (
                <span className="ml-2 text-rose-400">Err {venueMatrix.errorCount}</span>
              )}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full font-mono text-[10.5px] tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[9.5px] text-slate-500">
                  <th className="py-1 pr-2 text-left font-medium">{t("exec.matrix.colVenue")}</th>
                  <th className="px-1.5 py-1 text-left font-medium">{t("exec.matrix.colEnv")}</th>
                  <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colBrackets")}</th>
                  <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colTrailing")}</th>
                  <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colNotional")}</th>
                  <th className="px-1.5 py-1 text-center font-medium">{t("exec.matrix.colFrac")}</th>
                  <th className="px-1.5 py-1 text-right font-medium">{t("exec.matrix.colTypes")}</th>
                  <th className="px-1.5 py-1 text-right font-medium">{t("exec.matrix.colScore")}</th>
                  <th className="py-1 pl-1.5 text-right font-medium">{t("exec.matrix.colSafety")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {venueMatrix.rows.map((row) => {
                  const mark = (ok: boolean) => (
                    <span className={ok ? "font-bold text-emerald-400" : "text-slate-600"}>
                      {ok ? "✓" : "—"}
                    </span>
                  );
                  return (
                    <tr key={row.id} className={row.active ? "bg-emerald-950/20" : undefined}>
                      <td className="py-1.5 pr-2 font-sans text-slate-200">
                        <span className="font-semibold">{row.label}</span>
                        {row.active && (
                          <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[8.5px] font-bold text-emerald-300">
                            ACTIVE
                          </span>
                        )}
                      </td>
                      <td className="px-1.5 py-1.5 text-slate-400">{row.environment}</td>
                      <td className="px-1.5 py-1.5 text-center">{mark(row.brackets)}</td>
                      <td className="px-1.5 py-1.5 text-center">{mark(row.trailing)}</td>
                      <td className="px-1.5 py-1.5 text-center">{mark(row.notionalMarket)}</td>
                      <td className="px-1.5 py-1.5 text-center">{mark(row.fractional)}</td>
                      <td className="px-1.5 py-1.5 text-right text-slate-300">{row.orderTypeCount}</td>
                      <td className="px-1.5 py-1.5 text-right font-bold text-cyan-300">{row.capabilityScore}/4</td>
                      <td className="py-1.5 pl-1.5 text-right">
                        <span
                          className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            row.liveAckRequired
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {row.liveAckRequired ? t("exec.matrix.liveAck") : t("exec.matrix.paperSafe")}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
