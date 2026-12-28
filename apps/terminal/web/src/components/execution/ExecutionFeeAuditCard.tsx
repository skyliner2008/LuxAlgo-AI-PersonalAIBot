import type { ExecutionAuditResult } from "../../executionAudit";
import { useI18n } from "../../i18n";

interface ExecutionFeeAuditCardProps {
  execAudit: ExecutionAuditResult;
}

export function ExecutionFeeAuditCard({ execAudit }: ExecutionFeeAuditCardProps) {
  const { t } = useI18n();

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-100">{t("exec.audit.title")}</span>
            <span
              className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                execAudit.tier === "optimal"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : execAudit.tier === "moderate"
                    ? "bg-amber-500/20 text-amber-300"
                    : execAudit.tier === "no_data"
                      ? "bg-slate-800 text-slate-400"
                      : "bg-rose-500/20 text-rose-300"
              }`}
            >
              {t(`exec.audit.tier.${execAudit.tier}`)}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">{t("exec.audit.subtitle")}</p>
        </div>
        <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] tabular-nums text-slate-400">
          {execAudit.closedTradesCount} closed · {execAudit.totalFills} fills · {execAudit.equityReturnPct >= 0 ? "+" : ""}{execAudit.equityReturnPct.toFixed(2)}%
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
          <div className="text-[10px] text-slate-500">{t("exec.audit.totalFees")}</div>
          <div className="mt-0.5 font-bold text-amber-300">${execAudit.totalFees.toFixed(2)}</div>
        </div>
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
          <div className="text-[10px] text-slate-500">{t("exec.audit.feeDrag")}</div>
          <div
            className={`mt-0.5 font-bold ${
              execAudit.feeDragInfinite || (execAudit.feeDragPct ?? 0) > 35
                ? "text-rose-400"
                : (execAudit.feeDragPct ?? 0) > 15
                  ? "text-amber-300"
                  : "text-emerald-400"
            }`}
          >
            {execAudit.feeDragInfinite ? "∞" : execAudit.feeDragPct !== null ? `${execAudit.feeDragPct.toFixed(1)}%` : "—"}
          </div>
        </div>
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
          <div className="text-[10px] text-slate-500">{t("exec.audit.netEff")}</div>
          <div
            className={`mt-0.5 font-bold ${
              execAudit.netEfficiencyPct === null
                ? "text-slate-400"
                : execAudit.netEfficiencyPct >= 80
                  ? "text-emerald-400"
                  : execAudit.netEfficiencyPct >= 60
                    ? "text-amber-300"
                    : "text-rose-400"
            }`}
          >
            {execAudit.netEfficiencyPct !== null ? `${execAudit.netEfficiencyPct.toFixed(1)}%` : "—"}
          </div>
        </div>
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
          <div className="text-[10px] text-slate-500">{t("exec.audit.avgFill")}</div>
          <div className="mt-0.5 font-bold text-slate-100">${Math.round(execAudit.avgFillNotional).toLocaleString()}</div>
        </div>
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
          <div className="text-[10px] text-slate-500">{t("exec.audit.effBps")}</div>
          <div className="mt-0.5 font-bold text-cyan-300">
            {execAudit.effectiveFeeBps.toFixed(2)} / {execAudit.expectedFeeBps.toFixed(1)} bp
          </div>
        </div>
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
          <div className="text-[10px] text-slate-500">{t("exec.audit.volume")}</div>
          <div className="mt-0.5 font-bold text-slate-200">${Math.round(execAudit.totalVolumeNotional).toLocaleString()}</div>
        </div>
      </div>

      {execAudit.netEfficiencyPct !== null && (
        <div className="mt-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all ${
                execAudit.netEfficiencyPct >= 80
                  ? "bg-emerald-400"
                  : execAudit.netEfficiencyPct >= 60
                    ? "bg-amber-400"
                    : "bg-rose-500"
              }`}
              style={{ width: `${Math.max(0, Math.min(100, execAudit.netEfficiencyPct))}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
