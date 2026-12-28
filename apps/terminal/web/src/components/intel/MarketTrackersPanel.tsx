import { AlertTriangle, Database, ExternalLink, Search, X } from "lucide-react";
import { useI18n } from "../../i18n";
import type { FilteredTrackersResult, TrackerSourceFilter } from "../../trackersFilter";
import {
  computeDisclosureLagDays,
  evaluateRecency,
  formatAgeBadge,
  summarizeTrackerRecency,
} from "../../trackerRecency";
import { formatClusterUsdCompact, type InsiderClusterSummary } from "../../insiderCluster";
import type { InsiderRoleMixSummary } from "../../insiderRoleMix";
import type { InstConvictionMatrix } from "../../intelInstConviction";
import type { CongressSkewSummary } from "../../congressSkew";
import type { ContractAwardAuditSummary } from "../../contractAwardAudit";
import type { FedCadenceSummary } from "../../fedCadenceAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { CongressSkewAudit, InsiderDeepAudit, TrackerDeepSummaryAudit } from "./MarketTrackerAuditCards";
import type { IntelSummaryData } from "./intelTypes";

export interface MarketTrackersPanelProps {
  data: IntelSummaryData;
  searchQ: string;
  setSearchQ: (value: string) => void;
  trackerSource: TrackerSourceFilter;
  setTrackerSource: (source: TrackerSourceFilter) => void;
  searchResults: unknown[] | null;
  setSearchResults: (results: unknown[] | null) => void;
  syncingGov: boolean;
  onTrackerSearch: () => void;
  onSyncGov: () => void;
  filteredTrackers: FilteredTrackersResult<
    IntelSummaryData["trackers"]["congress"][number],
    IntelSummaryData["trackers"]["insiders"][number],
    IntelSummaryData["trackers"]["contracts"][number],
    IntelSummaryData["trackers"]["fed"][number]
  >;
  insiderClusters: InsiderClusterSummary;
  insiderRoleMix: InsiderRoleMixSummary;
  congressSkew: CongressSkewSummary;
  contractAudit: ContractAwardAuditSummary;
  fedCadence: FedCadenceSummary;
  instConviction: InstConvictionMatrix;
}

export function MarketTrackersPanel({
  data,
  searchQ,
  setSearchQ,
  trackerSource,
  setTrackerSource,
  searchResults,
  setSearchResults,
  syncingGov,
  onTrackerSearch,
  onSyncGov,
  filteredTrackers,
  insiderClusters,
  insiderRoleMix,
  congressSkew,
  contractAudit,
  fedCadence,
  instConviction,
}: MarketTrackersPanelProps) {
  const { t } = useI18n();
  const nowMs = Date.now();
  const recSum = summarizeTrackerRecency({
    congress: filteredTrackers.congress,
    insiders: filteredTrackers.insiders,
    nowMs,
  });
  const hasRecency = recSum.freshCount + recSum.recentCount + recSum.agedCount > 0;
  const hasInstConviction = instConviction.tier !== "empty";
  const summaryAuditCount = (hasRecency ? 1 : 0) + (hasInstConviction ? 1 : 0);
  const insiderAuditCount = (insiderRoleMix.totalFilings > 0 ? 1 : 0) + (insiderClusters.rows.length > 0 ? 1 : 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d121c] p-3.5">
        <div className="flex flex-1 items-center gap-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onTrackerSearch();
            }}
            placeholder={t("intel.searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {searchQ.trim().length > 0 && (
            <button
              type="button"
              aria-label={t("intel.trk.clearSearch")}
              onClick={() => {
                setSearchQ("");
                setSearchResults(null);
              }}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={onTrackerSearch}
            className="rounded bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
          >
            {t("intel.searchBtn")}
          </button>
        </div>
        <button
          disabled={syncingGov}
          onClick={onSyncGov}
          className="flex items-center gap-1.5 rounded bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/40 hover:bg-amber-500/30 disabled:opacity-50"
        >
          <Database className="h-3.5 w-3.5" />
          {syncingGov ? t("intel.syncingGov") : t("intel.syncGov")}
        </button>
      </div>

      {/* Source Filter Pills with Live Counts */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: t("intel.trk.all"), count: filteredTrackers.counts.all },
            { id: "congress", label: t("intel.trk.congress"), count: filteredTrackers.counts.congress },
            { id: "insiders", label: t("intel.trk.insiders"), count: filteredTrackers.counts.insiders },
            { id: "contracts", label: t("intel.trk.contracts"), count: filteredTrackers.counts.contracts },
            { id: "fed", label: t("intel.trk.fed"), count: filteredTrackers.counts.fed },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setTrackerSource(pill.id)}
            className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] transition ${
              trackerSource === pill.id
                ? "border-amber-500/60 bg-amber-500/15 font-bold text-amber-200"
                : "border-slate-800 bg-[#0d121c] text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            {pill.label} ({pill.count})
          </button>
        ))}
        {(trackerSource !== "all" || searchQ.trim().length > 0) && (
          <button
            type="button"
            onClick={() => {
              setTrackerSource("all");
              setSearchQ("");
              setSearchResults(null);
            }}
            className="shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-[10.5px] font-medium text-cyan-300 hover:bg-slate-800"
          >
            {t("intel.trk.reset")}
          </button>
        )}
      </div>

      {searchResults && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3 text-xs">
          <div className="mb-2 font-semibold text-amber-300">
            {t("intel.searchHeading")} ({searchResults.length} {t("intel.matchesFor")} "{searchQ}")
          </div>
          {searchResults.length === 0 ? (
            <div className="text-slate-400">{t("intel.noMatches")} "{searchQ}".</div>
          ) : (
            <div className="space-y-1.5">
              {(searchResults as Array<{ dataset?: string; ticker?: string | null; title?: string; detail?: string; date?: string }>).map(
                (m, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded bg-[#090c13] px-2.5 py-1.5 font-mono text-[11px]">
                    <div>
                      <span className="mr-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] uppercase text-amber-300">
                        {m.dataset ?? "match"}
                      </span>
                      <span className="font-semibold text-slate-100">{m.title ?? JSON.stringify(m)}</span>
                      {m.detail && <span className="ml-2 font-sans text-slate-400">{m.detail}</span>}
                    </div>
                    {m.date && <span className="text-[10px] text-slate-500">{m.date}</span>}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      )}

      {data.health?.trackers && !data.health.trackers.ok && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            {t("intel.sourceDegraded")}: {data.health.trackers.error ?? "market-trackers"}
          </span>
        </div>
      )}

      {/* Secondary Tracker Summary & Institutional Conviction (Progressive Disclosure) */}
      {summaryAuditCount > 0 && (
        <TrackerDeepSummaryAudit
          recSum={recSum}
          hasRecency={hasRecency}
          hasInstConviction={hasInstConviction}
          instConviction={instConviction}
          summaryAuditCount={summaryAuditCount}
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Congressional PTR Disclosures */}
        {(trackerSource === "all" || trackerSource === "congress") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "congress" ? "lg:col-span-2" : ""}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {t("intel.congressTitle")} ({filteredTrackers.congress.length})
              </h3>
              {congressSkew.bias !== "none" && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                  {congressSkew.isBipartisanBuy && (
                    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-300">
                      {t("intel.cs.bipartisan")}
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 font-bold ${
                      congressSkew.bias === "buy"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : congressSkew.bias === "sell"
                          ? "bg-rose-500/15 text-rose-300"
                          : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {congressSkew.bias === "buy"
                      ? t("intel.cs.buySkew")
                      : congressSkew.bias === "sell"
                        ? t("intel.cs.sellSkew")
                        : t("intel.cs.balanced")}{" "}
                    ({congressSkew.buyCount}B/{congressSkew.sellCount}S)
                  </span>
                </div>
              )}
            </div>
            {congressSkew.total > 0 && <CongressSkewAudit congressSkew={congressSkew} />}
            <div className="space-y-2 text-xs">
              {filteredTrackers.congress.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.congress.map((c) => {
                const age = evaluateRecency(c.filedAt, nowMs);
                const lag = computeDisclosureLagDays(c.filedAt, c.transactedAt);
                return (
                  <div key={c.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                    <div className="flex items-center justify-between font-mono">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            c.side === "buy" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {c.side}
                        </span>
                        <span className="font-bold text-slate-100">{c.ticker ?? "N/A"}</span>
                        <span className="text-slate-300">
                          {c.member.name} ({c.member.party ?? "?"}-{c.member.state ?? "?"})
                        </span>
                      </div>
                      <span className="text-amber-300">{c.amountRange.text}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{c.assetDescription}</span>
                      <div className="flex items-center gap-1.5">
                        {age.tier !== "unknown" && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                              age.tier === "fresh"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : age.tier === "recent"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {formatAgeBadge(age.ageDays)}
                          </span>
                        )}
                        {lag !== null && lag >= 1 && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                            {t("intel.age.lag")} {Math.round(lag)}d
                          </span>
                        )}
                        <a
                          href={c.provenance.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                        >
                          {c.filedAt} <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SEC Form 4 Insiders */}
        {(trackerSource === "all" || trackerSource === "insiders") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "insiders" ? "lg:col-span-2" : ""}`}>
            <h3 className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-100">
              <span>{t("intel.insidersTitle")} ({filteredTrackers.insiders.length})</span>
              {insiderClusters.clusterBuyCount > 0 && (
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  {t("intel.icl.clusterBadge")} · {insiderClusters.clusterBuyCount}
                </span>
              )}
            </h3>
            {insiderAuditCount > 0 && (
              <InsiderDeepAudit
                insiderAuditCount={insiderAuditCount}
                insiderRoleMix={insiderRoleMix}
                insiderClusters={insiderClusters}
                searchQ={searchQ}
                setSearchQ={setSearchQ}
              />
            )}
            <div className="space-y-2 text-xs">
              {filteredTrackers.insiders.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.insiders.map((ins) => {
                const age = evaluateRecency(ins.filedAt, nowMs);
                return (
                  <div key={ins.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                    <div className="flex items-center justify-between font-mono">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            ins.code === "P" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          Code {ins.code ?? "?"}
                        </span>
                        <span className="font-bold text-slate-100">{ins.ticker}</span>
                        <span className="text-slate-300">{ins.insider.name}</span>
                      </div>
                      <span className="text-slate-200">
                        {ins.shares?.toLocaleString()} sh @ ${ins.pricePerShare?.toFixed(2) ?? "—"}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{ins.insider.title ?? ins.issuerName}</span>
                      <div className="flex items-center gap-1.5">
                        {age.tier !== "unknown" && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                              age.tier === "fresh"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : age.tier === "recent"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {formatAgeBadge(age.ageDays)}
                          </span>
                        )}
                        <span>Filed {ins.filedAt}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Federal Contracts */}
        {(trackerSource === "all" || trackerSource === "contracts") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "contracts" ? "lg:col-span-2" : ""}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {t("intel.contractsTitle")} ({filteredTrackers.contracts.length})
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
              {filteredTrackers.contracts.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.contracts.map((ct) => (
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
                {t("intel.fedTitle")} ({filteredTrackers.fed.length})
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
              {filteredTrackers.fed.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.fed.map((f) => (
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
      </div>
    </div>
  );
}
