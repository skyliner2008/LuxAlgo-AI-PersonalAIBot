import { useI18n } from "../../i18n";
import type { TrackerSourceFilter } from "../../trackersFilter";
import { formatAgeBadge } from "../../trackerRecency";
import { formatClusterUsdCompact } from "../../insiderCluster";
import type { ContractAwardAuditSummary } from "../../contractAwardAudit";
import type { FedCadenceSummary } from "../../fedCadenceAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import type { IntelSummaryData } from "./intelTypes";

export interface MarketTrackerMacroCardsProps {
  trackerSource: TrackerSourceFilter;
  contracts: IntelSummaryData["trackers"]["contracts"];
  fed: IntelSummaryData["trackers"]["fed"];
  contractAudit: ContractAwardAuditSummary;
  fedCadence: FedCadenceSummary;
}

/**
 * Federal Contracts & Fed/FOMC Communications tracker cards.
 * Extracted from `MarketTrackersPanel.tsx` (Wave 93, Cycle 528 modular headroom refactor).
 */
export function MarketTrackerMacroCards({
  trackerSource,
  contracts,
  fed,
  contractAudit,
  fedCadence,
}: MarketTrackerMacroCardsProps) {
  const { t } = useI18n();
  return (
    <>
      {/* Federal Contracts */}
      {(trackerSource === "all" || trackerSource === "contracts") && (
        <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "contracts" ? "lg:col-span-2" : ""}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              {t("intel.contractsTitle")} ({contracts.length})
            </h3>
            {contractAudit.pricedContracts > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                {contractAudit.megaAwardCount > 0 && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">
                    {t("intel.ca.mega")} ×{contractAudit.megaAwardCount}
                  </span>
                )}
                {contractAudit.isConcentrated && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-200">
                    {t("intel.ca.concentrated")}
                  </span>
                )}
              </div>
            )}
          </div>
          {contractAudit.pricedContracts > 0 && (
            <div className="mb-2.5">
              <CollapsibleAuditSection
                compact
                storageKey="intel.trackers.contractAudit"
                title={t("intel.ca.auditTitle")}
                count={1}
              >
                <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="text-slate-400">
                      {t("intel.ca.total")}:{" "}
                      <strong className="text-emerald-300">
                        {formatClusterUsdCompact(contractAudit.totalAwardUsd)}
                      </strong>
                    </span>
                    {contractAudit.topAgency && (
                      <span className="min-w-0 truncate text-slate-400">
                        {t("intel.ca.topAgency")}:{" "}
                        <strong className={contractAudit.isConcentrated ? "text-amber-200" : "text-slate-200"}>
                          {contractAudit.topAgency.agency} ({contractAudit.topAgency.sharePct.toFixed(0)}%)
                        </strong>
                      </span>
                    )}
                    {contractAudit.largestAward && (
                      <span className="text-slate-400">
                        {t("intel.ca.largest")}:{" "}
                        <strong className="text-cyan-300">
                          {contractAudit.largestAward.label} {formatClusterUsdCompact(contractAudit.largestAward.amountUsd)}
                        </strong>
                      </span>
                    )}
                  </div>
                  {contractAudit.topAgency && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full ${contractAudit.isConcentrated ? "bg-amber-400" : "bg-cyan-400"}`}
                        style={{ width: `${Math.min(100, contractAudit.topAgency.sharePct).toFixed(1)}%` }}
                      />
                    </div>
                  )}
                </div>
              </CollapsibleAuditSection>
            </div>
          )}
          <div className="space-y-2 text-xs">
            {contracts.length === 0 ? (
              <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
            ) : contracts.map((ct) => (
              <div key={ct.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                <div className="flex items-center justify-between font-mono">
                  <span className="font-bold text-emerald-300">
                    {ct.recipient.tickers.join(", ") || ct.recipient.name}
                  </span>
                  <span className="font-bold text-slate-100">
                    ${((ct.amountUsd ?? 0) / 1e6).toFixed(1)}M
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-300">{ct.description}</div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {ct.agency} • {ct.actionDate}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Federal Reserve / FOMC Comms */}
      {(trackerSource === "all" || trackerSource === "fed") && (
        <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "fed" ? "lg:col-span-2" : ""}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              {t("intel.fedTitle")} ({fed.length})
            </h3>
            {fedCadence.total > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                {fedCadence.activeWeek && (
                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-bold text-indigo-200">
                    {t("intel.fc.activeWeek")} ({fedCadence.last7dCount})
                  </span>
                )}
                {fedCadence.latestTier !== "unknown" && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-bold ${
                      fedCadence.latestTier === "fresh"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : fedCadence.latestTier === "recent"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {formatAgeBadge(fedCadence.latestAgeDays)}
                  </span>
                )}
              </div>
            )}
          </div>
          {fedCadence.total > 0 && (
            <div className="mb-2.5">
              <CollapsibleAuditSection
                compact
                storageKey="intel.trackers.fedAudit"
                title={t("intel.fc.auditTitle")}
                count={1}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <span>{t("intel.fc.speech")} <strong className="text-indigo-200">{fedCadence.speechCount}</strong></span>
                    <span>{t("intel.fc.minutes")} <strong className="text-cyan-300">{fedCadence.minutesCount}</strong></span>
                    <span>{t("intel.fc.stmt")} <strong className="text-slate-200">{fedCadence.statementCount}</strong></span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    {fedCadence.avgCadenceDays !== null && (
                      <span>
                        {t("intel.fc.cadence")}:{" "}
                        <strong className="text-slate-200">{fedCadence.avgCadenceDays.toFixed(1)}d</strong>
                      </span>
                    )}
                    {fedCadence.topSpeaker && (
                      <span className="truncate">
                        {t("intel.fc.topSpk")}:{" "}
                        <strong className="text-slate-200">{fedCadence.topSpeaker}</strong>
                      </span>
                    )}
                  </div>
                </div>
              </CollapsibleAuditSection>
            </div>
          )}
          <div className="space-y-2 text-xs">
            {fed.length === 0 ? (
              <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
            ) : fed.map((f) => (
              <div key={f.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] uppercase text-indigo-300">
                    {f.type}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{f.date}</span>
                </div>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 block font-medium text-slate-100 hover:text-cyan-300"
                >
                  {f.title}
                </a>
                {f.speaker && <div className="mt-0.5 text-[11px] text-slate-400">{f.speaker}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
