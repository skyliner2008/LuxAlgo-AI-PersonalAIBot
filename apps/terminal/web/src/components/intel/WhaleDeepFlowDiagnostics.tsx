import { useI18n } from "../../i18n";
import { formatPremiumCompact, type WhaleExpiryClusterSummary } from "../../whaleExpiryCluster";
import type { WhalePinRiskSummary } from "../../whalePinRisk";
import type { WhaleSizeTierSummary } from "../../whaleSizeTier";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export interface WhaleDeepFlowDiagnosticsProps {
  deepFlowCount: number;
  whaleExpiryCluster: WhaleExpiryClusterSummary;
  whalePinRisk: WhalePinRiskSummary;
  whaleSizeTiers: WhaleSizeTierSummary;
}

/**
 * Secondary Whale Flow Diagnostics (Expiry Cluster + Pin Magnet + Size Tiers).
 * Extracted from `WhaleFlowPanel.tsx` (Wave 99, Cycle 561) — zero visual/API/i18n drift.
 */
export function WhaleDeepFlowDiagnostics({
  deepFlowCount,
  whaleExpiryCluster,
  whalePinRisk,
  whaleSizeTiers,
}: WhaleDeepFlowDiagnosticsProps) {
  const { t } = useI18n();
  if (deepFlowCount <= 0) return null;

  return (
    <div className="mb-3">
      <CollapsibleAuditSection
        compact
        storageKey="intel.whale.deepFlow"
        title={t("intel.deepFlow.title")}
        count={deepFlowCount}
      >
        <div className="rounded border border-slate-800/80 bg-[#090d16] p-2 font-mono text-[10px] tabular-nums">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="font-sans text-[10px] font-semibold text-slate-300">
              {t("intel.exp.title")}
            </span>
            <span className="text-[9.5px] text-slate-400">
              {t("intel.exp.nearSkew")}:{" "}
              <strong
                className={
                  whaleExpiryCluster.nearTermSkew === "call"
                    ? "text-emerald-400"
                    : whaleExpiryCluster.nearTermSkew === "put"
                      ? "text-rose-400"
                      : "text-slate-300"
                }
              >
                {whaleExpiryCluster.nearTermSkew === "call"
                  ? t("intel.exp.calls")
                  : whaleExpiryCluster.nearTermSkew === "put"
                    ? t("intel.exp.puts")
                    : whaleExpiryCluster.nearTermSkew === "balanced"
                      ? t("intel.exp.balanced")
                      : t("intel.exp.none")}
              </strong>
              {whaleExpiryCluster.nearTermSharePct > 0 && (
                <span className="ml-1 text-slate-500">
                  ({whaleExpiryCluster.nearTermSharePct.toFixed(0)}%)
                </span>
              )}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {whaleExpiryCluster.buckets.map((row) => (
              <div
                key={row.bucket}
                className={`rounded border px-2 py-1 ${
                  whaleExpiryCluster.dominantBucket === row.bucket && row.totalPremiumUsd > 0
                    ? "border-cyan-500/40 bg-cyan-500/5"
                    : "border-slate-800/80 bg-slate-950/50"
                }`}
              >
                <div className="flex items-center justify-between text-[9.5px]">
                  <span className="font-bold text-slate-200">{row.label}</span>
                  <span className="text-slate-500">
                    {row.eventCount} {t("intel.exp.events")}
                  </span>
                </div>
                <div className="mt-0.5 text-[10.5px] font-semibold text-slate-100">
                  {formatPremiumCompact(row.totalPremiumUsd)}
                </div>
                {row.callPremiumUsd + row.putPremiumUsd > 0 && (
                  <div className="mt-1 flex h-1 w-full overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full bg-emerald-400" style={{ width: `${row.callSharePct}%` }} />
                    <div className="h-full bg-rose-400" style={{ width: `${row.putSharePct}%` }} />
                  </div>
                )}
              </div>
            ))}
          </div>
          {whalePinRisk.tier !== "empty" && whalePinRisk.topStrike !== null && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] text-slate-400">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span>
                  {t("intel.pin.title")}{" "}
                  <strong className="text-slate-100">
                    ${whalePinRisk.topStrike} {whalePinRisk.topExpiry}
                  </strong>{" "}
                  ({formatPremiumCompact(whalePinRisk.topPremiumUsd)} · {whalePinRisk.pinSharePct.toFixed(0)}%)
                </span>
                {whalePinRisk.nearSpotPremiumUsd > 0 && (
                  <span className="text-cyan-300">
                    {t("intel.pin.nearSpot")} {whalePinRisk.nearSpotSharePct.toFixed(0)}%
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                  whalePinRisk.tier === "high_pin"
                    ? "bg-amber-500/20 text-amber-200"
                    : whalePinRisk.tier === "moderate"
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "bg-slate-700/40 text-slate-300"
                }`}
              >
                {whalePinRisk.tier === "high_pin"
                  ? t("intel.pin.high")
                  : whalePinRisk.tier === "moderate"
                    ? t("intel.pin.moderate")
                    : t("intel.pin.dispersed")}
              </span>
            </div>
          )}
          {whaleSizeTiers.skew !== "empty" && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1 text-[9.5px] text-slate-400">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span>{t("intel.tier.title")}</span>
                {whaleSizeTiers.buckets
                  .filter((b) => b.count > 0)
                  .map((b) => (
                    <span key={b.id}>
                      <strong
                        className={
                          b.bias === "call"
                            ? "text-emerald-300"
                            : b.bias === "put"
                              ? "text-rose-300"
                              : "text-slate-200"
                        }
                      >
                        {b.id === "mega"
                          ? t("intel.tier.mega")
                          : b.id === "block"
                            ? t("intel.tier.block")
                            : t("intel.tier.sweep")}
                      </strong>{" "}
                      {b.sharePct.toFixed(0)}% ({b.count})
                    </span>
                  ))}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                  whaleSizeTiers.skew === "mega_led"
                    ? "bg-amber-500/20 text-amber-200"
                    : whaleSizeTiers.skew === "block_led"
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "bg-slate-700/40 text-slate-300"
                }`}
              >
                {whaleSizeTiers.skew === "mega_led"
                  ? t("intel.tier.megaLed")
                  : whaleSizeTiers.skew === "block_led"
                    ? t("intel.tier.blockLed")
                    : whaleSizeTiers.skew === "sweep_led"
                      ? t("intel.tier.sweepLed")
                      : t("intel.tier.mixed")}
              </span>
            </div>
          )}
        </div>
      </CollapsibleAuditSection>
    </div>
  );
}
