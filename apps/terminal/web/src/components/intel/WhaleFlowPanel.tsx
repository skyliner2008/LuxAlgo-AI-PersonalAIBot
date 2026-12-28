import { useMemo } from "react";
import { useI18n } from "../../i18n";
import {
  MIN_NOTIONAL_PRESETS,
  countWhaleByRight,
  filterAndSortWhaleEvents,
  formatMinNotionalLabel,
  resolveOptionRight,
  summarizeWhaleCallPut,
  type WhaleRightFilter,
  type WhaleSortMode,
} from "../../whaleFilter";
import type { NetFlowSortMode, WhaleNetFlowRow } from "../../whaleNetFlow";
import type { WhalePcRatioSummary } from "../../whalePcRatio";
import { computeWhalePinRisk } from "../../whalePinRisk";
import { computeWhaleSizeTiers } from "../../whaleSizeTier";
import { clusterWhaleExpiries, formatPremiumCompact } from "../../whaleExpiryCluster";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { WhaleNetFlowTable } from "./WhaleNetFlowTable";
import type { IntelSummaryData } from "./intelTypes";

export interface WhaleFlowPanelProps {
  data: IntelSummaryData;
  setWhaleSym: (symbol: string) => void;
  whaleRightFilter: WhaleRightFilter;
  setWhaleRightFilter: (filter: WhaleRightFilter) => void;
  whaleMinPremium: number;
  setWhaleMinPremium: (min: number) => void;
  whaleSortMode: WhaleSortMode;
  setWhaleSortMode: (mode: WhaleSortMode) => void;
  netFlowSort: NetFlowSortMode;
  setNetFlowSort: (mode: NetFlowSortMode) => void;
  whaleNetFlowRows: WhaleNetFlowRow[];
  whalePcr: WhalePcRatioSummary;
}

export function WhaleFlowPanel({
  data,
  setWhaleSym,
  whaleRightFilter,
  setWhaleRightFilter,
  whaleMinPremium,
  setWhaleMinPremium,
  whaleSortMode,
  setWhaleSortMode,
  netFlowSort,
  setNetFlowSort,
  whaleNetFlowRows,
  whalePcr,
}: WhaleFlowPanelProps) {
  const { t } = useI18n();
  const whaleEvents = data.whale.topEvents ?? [];

  const whaleCounts = useMemo(() => countWhaleByRight(whaleEvents), [whaleEvents]);
  const whaleCpSummary = useMemo(() => summarizeWhaleCallPut(whaleEvents), [whaleEvents]);
  const filteredWhaleEvents = useMemo(
    () =>
      filterAndSortWhaleEvents(whaleEvents, {
        right: whaleRightFilter,
        minPremium: whaleMinPremium,
        sort: whaleSortMode,
      }),
    [whaleEvents, whaleRightFilter, whaleMinPremium, whaleSortMode],
  );
  const whaleExpiryCluster = useMemo(() => clusterWhaleExpiries(whaleEvents), [whaleEvents]);
  const whalePinRisk = useMemo(
    () => computeWhalePinRisk(whaleEvents, data.whale.gex?.spot ?? null),
    [whaleEvents, data.whale.gex?.spot],
  );
  const whaleSizeTiers = useMemo(() => computeWhaleSizeTiers(filteredWhaleEvents), [filteredWhaleEvents]);

  const deepFlowCount =
    (whaleExpiryCluster.totalEvents > 0 ? 1 : 0) +
    (whalePinRisk.tier !== "empty" && whalePinRisk.topStrike !== null ? 1 : 0) +
    (whaleSizeTiers.skew !== "empty" ? 1 : 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Underlying Picker + GEX/MaxPain KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {(data.whale.status?.underlyings ?? []).map((u) => (
            <button
              key={u}
              onClick={() => setWhaleSym(u)}
              className={`rounded px-2.5 py-1 font-mono text-xs font-semibold transition ${
                data.whale.resolvedUnderlying === u
                  ? "bg-cyan-500/25 text-cyan-300 ring-1 ring-cyan-500/40"
                  : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
              }`}
            >
              {u}
            </button>
          ))}
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          @luxalgo/whale-core (node:sqlite) • {data.whale.status.eventsStored ?? data.whale.topEvents.length} {t("intel.classifiedEvents")}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 font-mono tabular-nums sm:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-3">
          <div className="text-[10px] text-slate-400">{t("intel.spot")}</div>
          <div className="mt-1 text-xl font-bold text-slate-100">
            ${(data.whale.gex?.spot ?? 0).toFixed(2)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-3">
          <div className="text-[10px] text-slate-400">{t("intel.netGex")}</div>
          <div className={`mt-1 text-xl font-bold ${(data.whale.gex?.totalGex ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            ${((data.whale.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-3">
          <div className="text-[10px] text-slate-400">{t("intel.zeroGamma")}</div>
          <div className="mt-1 text-xl font-bold text-amber-300">
            {(() => {
              const zg = data.whale.gex?.zeroGamma;
              const lvl = zg && typeof zg === "object" ? zg.level : typeof zg === "number" ? zg : null;
              return lvl != null && Number.isFinite(lvl) ? `$${lvl.toFixed(2)}` : "—";
            })()}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-3">
          <div className="text-[10px] text-slate-400">{t("intel.maxPain")}</div>
          <div className="mt-1 text-xl font-bold text-cyan-300">
            {data.whale.maxPain?.expiries?.[0]?.maxPainStrike ? `$${data.whale.maxPain.expiries[0].maxPainStrike}` : "—"}
          </div>
        </div>
      </div>

      {/* Live Top Whale Tape + Strike x Expiry GEX Heatmap */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">
              {t("intel.topWhaleFlow")} ({data.whale.resolvedUnderlying})
            </h3>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-300">
              {t("intel.whale.cpRatio")}:{" "}
              <span className={whaleCpSummary.ratioInfinite || (whaleCpSummary.callPutRatio ?? 0) >= 1 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                {whaleCpSummary.ratioInfinite
                  ? "∞"
                  : whaleCpSummary.callPutRatio !== null
                    ? whaleCpSummary.callPutRatio.toFixed(2)
                    : "—"}
              </span>
            </span>
          </div>

          {/* Call vs Put Notional Bar */}
          {whaleCpSummary.totalPremium > 0 && (
            <div className="mb-3 space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                <span className="text-emerald-400">
                  C ${(whaleCpSummary.callPremium / 1e3).toFixed(0)}K ({whaleCpSummary.callSharePct.toFixed(0)}%)
                </span>
                <span className="text-rose-400">
                  P ${(whaleCpSummary.putPremium / 1e3).toFixed(0)}K ({whaleCpSummary.putSharePct.toFixed(0)}%)
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div className="h-full bg-emerald-400" style={{ width: `${whaleCpSummary.callSharePct}%` }} />
                <div className="h-full bg-rose-400" style={{ width: `${whaleCpSummary.putSharePct}%` }} />
              </div>
            </div>
          )}

          {/* Secondary Whale Flow Diagnostics: Expiry Cluster + Pin Magnet + Size Tiers */}
          {deepFlowCount > 0 && (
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
          )}

          {/* Right Filter, Min Notional & Sort Controls */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all", label: `${t("intel.whale.all")} (${whaleCounts.all})`, activeCls: "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40" },
                  { id: "call", label: `${t("intel.whale.calls")} (${whaleCounts.call})`, activeCls: "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40" },
                  { id: "put", label: `${t("intel.whale.puts")} (${whaleCounts.put})`, activeCls: "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40" },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setWhaleRightFilter(pill.id)}
                  className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-semibold transition ${
                    whaleRightFilter === pill.id ? pill.activeCls : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "premium", label: t("intel.whale.sortPremium") },
                  { id: "score", label: t("intel.whale.sortScore") },
                  { id: "size", label: t("intel.whale.sortQty") },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setWhaleSortMode(s.id)}
                  className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] transition ${
                    whaleSortMode === s.id
                      ? "bg-amber-500/20 font-semibold text-amber-300"
                      : "bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[10px] text-slate-500">{t("intel.whale.minPrem")}:</span>
            {MIN_NOTIONAL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setWhaleMinPremium(preset)}
                className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums transition ${
                  whaleMinPremium === preset
                    ? "bg-cyan-500/20 font-semibold text-cyan-300 ring-1 ring-cyan-500/40"
                    : "bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {preset === 0 ? t("intel.whale.anyPrem") : formatMinNotionalLabel(preset)}
              </button>
            ))}
          </div>

          {data.health?.whale && !data.health.whale.ok && (
            <div className="mb-2 rounded border border-amber-500/35 bg-amber-950/20 px-2.5 py-1.5 text-[11px] text-amber-200">
              {t("intel.sourceDegraded")}: {data.health.whale.error ?? "whale-options"}
            </div>
          )}
          <div className="space-y-2">
            {whaleEvents.length === 0 ? (
              <div className="rounded border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500">
                {t("intel.emptyWhale")}
              </div>
            ) : filteredWhaleEvents.length === 0 ? (
              <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-400">
                <p>{t("intel.whale.emptyFiltered")}</p>
                <button
                  type="button"
                  onClick={() => {
                    setWhaleRightFilter("all");
                    setWhaleMinPremium(0);
                  }}
                  className="mt-2 rounded bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-slate-700"
                >
                  {t("intel.whale.reset")}
                </button>
              </div>
            ) : filteredWhaleEvents.map((ev) => {
              const reasonTrail = (ev.reasons ?? ev.score?.reasons ?? []).slice(0, 2);
              const optRight = resolveOptionRight(ev);
              return (
                <div
                  key={ev.id}
                  className="flex items-center justify-between rounded border border-slate-800/80 bg-[#090c13] px-3 py-2 font-mono text-xs tabular-nums"
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-1.5">
                      {optRight !== "U" && (
                        <span
                          className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-bold ${
                            optRight === "C" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {optRight === "C" ? "CALL" : "PUT"}
                        </span>
                      )}
                      <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                        {ev.kind}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] font-bold uppercase ${
                          ev.side === "buy" ? "text-emerald-400" : ev.side === "sell" ? "text-rose-400" : "text-slate-400"
                        }`}
                      >
                        {ev.side}
                      </span>
                      <span className="truncate font-semibold text-slate-100">{ev.contract}</span>
                    </div>
                    <div className="mt-1 truncate font-sans text-[11px] text-slate-400">
                      {reasonTrail.length > 0 ? reasonTrail.join(" • ") : `${ev.size ?? 0} contracts`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-bold text-cyan-300">Score {(ev.score?.total ?? 0).toFixed(0)}</div>
                    <div className="text-[11px] text-slate-300">${Math.round(ev.premium ?? 0).toLocaleString()}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Strike x Expiry GEX Heatmap */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            {t("intel.gexHeatmap")} ({data.whale.resolvedUnderlying})
          </h3>
          {data.whale.heatmap && Array.isArray(data.whale.heatmap.strikes) && data.whale.heatmap.strikes.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] text-slate-400">
                    <th className="py-1.5 text-left">Strike</th>
                    {(data.whale.heatmap.expiries ?? []).slice(0, 4).map((ex) => (
                      <th key={ex} className="py-1.5 text-right">
                        {String(ex ?? "").slice(5)}
                      </th>
                    ))}
                    <th className="py-1.5 text-right">Total GEX</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {data.whale.heatmap.strikes.map((strike, rowIdx) => {
                    const rowCells = data.whale.heatmap?.cells?.[rowIdx] ?? [];
                    const rowTotal = data.whale.heatmap?.strikeTotals?.[rowIdx] ?? 0;
                    const isSpot = data.whale.heatmap?.spotRowIndex === rowIdx;
                    return (
                      <tr key={strike} className={isSpot ? "bg-cyan-950/30" : undefined}>
                        <td className="py-1.5 font-semibold text-slate-200">
                          ${strike} {isSpot ? <span className="ml-1 text-[9px] text-cyan-400">SPOT</span> : null}
                        </td>
                        {rowCells.slice(0, 4).map((val, idx) => (
                          <td
                            key={idx}
                            className={`py-1.5 text-right ${
                              val > 0 ? "text-emerald-400" : val < 0 ? "text-rose-400" : "text-slate-600"
                            }`}
                          >
                            {Math.abs(val) > 1000 ? `${(val / 1e6).toFixed(2)}M` : "—"}
                          </td>
                        ))}
                        <td
                          className={`py-1.5 text-right font-bold ${
                            rowTotal >= 0 ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          ${(rowTotal / 1e6).toFixed(2)}M
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs text-slate-500">{t("intel.noChain")}</div>
          )}
        </div>
      </div>

      {/* Cross-Market Options Net Flow Table */}
      <WhaleNetFlowTable
        whaleNetFlowRows={whaleNetFlowRows}
        netFlowSort={netFlowSort}
        setNetFlowSort={setNetFlowSort}
        whalePcr={whalePcr}
        resolvedUnderlying={data.whale.resolvedUnderlying}
        setWhaleSym={setWhaleSym}
      />
    </div>
  );
}
