import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CandlestickChart,
  Database,
  Download,
  ExternalLink,
  Flame,
  Pin,
  Play,
  Radar,
  RefreshCw,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  buildIntelExportFilename,
  computeStabilityDeltaPct,
  formatIntelSnapshotCsv,
  formatIntelSnapshotJson,
  removeEdgeComparison,
  upsertEdgeComparison,
  type EdgeComparisonEntry,
} from "../intelExport";
import type { TradingViewQuoteView } from "../types";
import {
  MIN_NOTIONAL_PRESETS,
  countWhaleByRight,
  filterAndSortWhaleEvents,
  formatMinNotionalLabel,
  resolveOptionRight,
  summarizeWhaleCallPut,
  type WhaleRightFilter,
  type WhaleSortMode,
} from "../whaleFilter";
import {
  formatCompactSignedUsd,
  sortWhaleNetFlow,
  summarizeWhaleNetFlow,
  type NetFlowSortMode,
  type WhaleNetFlowRow,
} from "../whaleNetFlow";
import { computeWhalePcRatio, formatPcRatio } from "../whalePcRatio";
import { computeWhalePinRisk } from "../whalePinRisk";
import { computeWhaleSizeTiers } from "../whaleSizeTier";
import {
  clusterWhaleExpiries,
  formatPremiumCompact,
} from "../whaleExpiryCluster";
import { filterTrackers, type TrackerSourceFilter } from "../trackersFilter";
import {
  computeDisclosureLagDays,
  evaluateRecency,
  formatAgeBadge,
  summarizeTrackerRecency,
} from "../trackerRecency";
import {
  formatClusterUsdCompact,
  summarizeInsiderClusters,
} from "../insiderCluster";
import { computeInsiderRoleMix } from "../insiderRoleMix";
import { evaluateInstConviction } from "../intelInstConviction";
import { gradeEdgeSampleQuality } from "../edgeSampleQuality";
import { summarizeCongressSkew } from "../congressSkew";
import { summarizeMarketPulse } from "../intelMarketPulse";
import { computeRatingBreadth } from "../intelRatingBreadth";
import { auditContractAwards } from "../contractAwardAudit";
import { auditFedCadence } from "../fedCadenceAudit";
import { evaluateEntityDivergence, type SignalStance } from "../entityDivergence";
import { ratingBadgeClass } from "./TradingViewSearchModal";

interface IntelligenceTabProps {
  activeSymbol: string;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onOpenTradingViewSymbol?: (symbol: string) => void;
}

interface SourceHealth {
  ok: boolean;
  error?: string;
}

interface IntelSummaryData {
  symbol: string;
  fetchedAt?: string;
  health?: {
    edgeStats?: SourceHealth;
    whale?: SourceHealth;
    trackers?: SourceHealth;
    tradingviewTa?: SourceHealth;
  };
  tradingviewTa?: TradingViewQuoteView | null;
  edgeStats: {
    status: { ready: boolean; error: string | null; presetCount: number; symbols: string[] };
    snapshot: {
      requestedSymbol: string;
      resolvedSymbol: string;
      edges: Array<{
        id: string;
        title: string;
        dsl: string;
        n: number;
        rate: number | null;
        ci95: [number, number] | null;
        status: string;
      }>;
      error?: string;
    };
    presets: Array<{ id: string; title: string; category: string; summary: string; outcome: string; where?: string }>;
  };
  whale: {
    requestedSymbol: string;
    resolvedUnderlying: string;
    topEvents: Array<{
      id: string;
      ts: number;
      underlying: string;
      contract: string;
      kind: string;
      side: string;
      premium: number;
      size: number;
      right?: string;
      strike?: number;
      expiry?: string;
      reasons?: string[];
      score: { total: number; reasons?: string[] };
    }>;
    gex: {
      spot: number;
      totalGex: number;
      zeroGamma: { level: number; method: string } | number | null;
    } | null;
    heatmap: {
      spot: number;
      totalGex: number;
      expiries: string[];
      strikes: number[];
      cells: number[][];
      strikeTotals: number[];
      spotRowIndex: number | null;
    } | null;
    maxPain: { expiries?: Array<{ maxPainStrike: number; expiry: string }> } | null;
    netFlow: WhaleNetFlowRow[];
    status: { underlyings: string[]; ticksStored?: number; eventsStored?: number };
  };
  trackers: {
    requestedSymbol: string;
    congress: Array<{
      id: string;
      chamber: string;
      filedAt: string;
      transactedAt: string;
      ticker: string | null;
      side: string;
      member: { name: string; party: string | null; state: string | null };
      amountRange: { text: string };
      assetDescription: string;
      provenance: { sourceUrl: string };
    }>;
    insiders: Array<{
      id: string;
      ticker: string | null;
      issuerName: string;
      filedAt: string;
      code: string | null;
      shares: number | null;
      pricePerShare: number | null;
      insider: { name: string; title: string | null };
      provenance: { sourceUrl: string };
    }>;
    contracts: Array<{
      id: string;
      agency: string;
      actionDate: string;
      amountUsd: number | null;
      description: string | null;
      recipient: { name: string; tickers: string[] };
      provenance: { sourceUrl: string };
    }>;
    fed: Array<{
      id: string;
      type: string;
      date: string;
      title: string;
      speaker: string | null;
      url: string;
    }>;
  };
}

function formatQuotePrice(price: number): string {
  if (!Number.isFinite(price)) return "—";
  const dec = price > 0 && price < 10 ? 5 : 2;
  return price.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

export function IntelligenceTab({ activeSymbol, onToast, onOpenTradingViewSymbol }: IntelligenceTabProps) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<"edge" | "whale" | "trackers" | "tv">("edge");
  const [data, setData] = useState<IntelSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const tvSeqRef = useRef(0);

  // TradingView Screener state
  const [tvMarket, setTvMarket] = useState<"america" | "thailand" | "crypto" | "forex" | "cfd">("america");
  const [tvQuery, setTvQuery] = useState("");
  const [tvRows, setTvRows] = useState<TradingViewQuoteView[]>([]);
  const [tvLoading, setTvLoading] = useState(false);

  // Edge-Stats controls (DSL syntax: <outcome> [WHERE <boolExpr>])
  const [dsl, setDsl] = useState("closeGreen WHERE orbBroke(15m, 'up')");
  const [selectedPreset, setSelectedPreset] = useState("");
  const [edgeResult, setEdgeResult] = useState<Record<string, unknown> | null>(null);
  const [edgeComparisons, setEdgeComparisons] = useState<EdgeComparisonEntry[]>([]);
  const [edgeRunning, setEdgeRunning] = useState(false);

  // Whale controls
  const [whaleSym, setWhaleSym] = useState(activeSymbol.endsWith("USDT") ? "NVDA" : activeSymbol);
  const [whaleRightFilter, setWhaleRightFilter] = useState<WhaleRightFilter>("all");
  const [whaleMinPremium, setWhaleMinPremium] = useState<number>(0);
  const [whaleSortMode, setWhaleSortMode] = useState<WhaleSortMode>("premium");
  const [netFlowSort, setNetFlowSort] = useState<NetFlowSortMode>("absNet");

  // Trackers controls
  const [searchQ, setSearchQ] = useState("");
  const [trackerSource, setTrackerSource] = useState<TrackerSourceFilter>("all");
  const [searchResults, setSearchResults] = useState<unknown[] | null>(null);
  const [syncingGov, setSyncingGov] = useState(false);

  const loadSummary = useCallback(
    async (sym: string) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      try {
        const res = (await api.getIntelSummary(sym)) as unknown as IntelSummaryData & { ok: boolean };
        if (seq !== loadSeqRef.current) return;
        setData(res);
        setLoadError(null);
        if (!selectedPreset && res.edgeStats?.presets?.[0]) {
          setSelectedPreset(res.edgeStats.presets[0].id);
        }
      } catch (e) {
        if (seq !== loadSeqRef.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        setLoadError(msg);
        onToast("err", msg);
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [onToast, selectedPreset],
  );

  useEffect(() => {
    const target = subTab === "whale" ? whaleSym : activeSymbol;
    void loadSummary(target);
  }, [activeSymbol, whaleSym, subTab, loadSummary]);

  const loadTvScreener = useCallback(async (mkt: typeof tvMarket, q: string) => {
    const seq = ++tvSeqRef.current;
    setTvLoading(true);
    try {
      const res = q.trim()
        ? await api.searchTradingView(q.trim(), mkt, 16)
        : await api.getTradingViewScreener(mkt);
      if (seq !== tvSeqRef.current) return;
      setTvRows(res.results ?? []);
    } catch (e) {
      if (seq !== tvSeqRef.current) return;
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      if (seq === tvSeqRef.current) setTvLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (subTab !== "tv") return;
    void loadTvScreener(tvMarket, tvQuery);
  }, [subTab, tvMarket, tvQuery, loadTvScreener]);

  const whaleEvents = data?.whale.topEvents ?? [];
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
  const whaleNetFlowRows = data?.whale.netFlow ?? [];
  const sortedNetFlow = useMemo(() => sortWhaleNetFlow(whaleNetFlowRows, netFlowSort), [whaleNetFlowRows, netFlowSort]);
  const netFlowTotals = useMemo(() => summarizeWhaleNetFlow(whaleNetFlowRows), [whaleNetFlowRows]);
  const whalePcr = useMemo(() => computeWhalePcRatio(whaleNetFlowRows), [whaleNetFlowRows]);
  const whaleExpiryCluster = useMemo(
    () => clusterWhaleExpiries(data?.whale.topEvents ?? []),
    [data?.whale.topEvents],
  );
  const whalePinRisk = useMemo(
    () => computeWhalePinRisk(data?.whale.topEvents ?? [], data?.whale.gex?.spot ?? null),
    [data?.whale.topEvents, data?.whale.gex?.spot],
  );
  const whaleSizeTiers = useMemo(
    () => computeWhaleSizeTiers(filteredWhaleEvents),
    [filteredWhaleEvents],
  );
  const filteredTrackers = useMemo(
    () =>
      filterTrackers(data?.trackers ?? {}, {
        query: searchQ,
        source: trackerSource,
      }),
    [data?.trackers, searchQ, trackerSource],
  );
  const insiderClusters = useMemo(
    () => summarizeInsiderClusters(filteredTrackers.insiders),
    [filteredTrackers.insiders],
  );
  const insiderRoleMix = useMemo(
    () => computeInsiderRoleMix(filteredTrackers.insiders),
    [filteredTrackers.insiders],
  );
  const congressSkew = useMemo(
    () => summarizeCongressSkew(filteredTrackers.congress),
    [filteredTrackers.congress],
  );
  const marketPulse = useMemo(
    () => summarizeMarketPulse(tvRows),
    [tvRows],
  );
  const ratingBreadth = useMemo(
    () => computeRatingBreadth(tvRows),
    [tvRows],
  );
  const contractAudit = useMemo(
    () => auditContractAwards(filteredTrackers.contracts),
    [filteredTrackers.contracts],
  );
  const fedCadence = useMemo(
    () => auditFedCadence(filteredTrackers.fed, Date.now()),
    [filteredTrackers.fed],
  );
  const instConviction = useMemo(
    () =>
      evaluateInstConviction({
        whale: { grossTotal: whalePcr.grossTotal, regime: whalePcr.regime },
        insider: { totalFilings: insiderRoleMix.totalFilings, convictionTier: insiderRoleMix.convictionTier },
        congress: { total: congressSkew.total, bias: congressSkew.bias, isBipartisanBuy: congressSkew.isBipartisanBuy },
        contracts: {
          pricedContracts: contractAudit.pricedContracts,
          megaAwardCount: contractAudit.megaAwardCount,
          totalAwardUsd: contractAudit.totalAwardUsd,
        },
      }),
    [whalePcr, insiderRoleMix, congressSkew, contractAudit],
  );
  const confluence = useMemo(
    () =>
      evaluateEntityDivergence({
        symbol: subTab === "whale" ? whaleSym : activeSymbol,
        whaleNetFlow: whaleNetFlowRows,
        tvRating: data?.tradingviewTa?.rating ?? null,
        congress: data?.trackers.congress,
        insiders: data?.trackers.insiders,
      }),
    [subTab, whaleSym, activeSymbol, whaleNetFlowRows, data?.tradingviewTa?.rating, data?.trackers.congress, data?.trackers.insiders],
  );

  const recordComparisonFromResult = (id: string, label: string, raw: Record<string, unknown>) => {
    const r = raw as {
      query?: { dsl?: string };
      n?: number;
      successes?: number;
      estimate?: number | null;
      ci95?: [number, number] | null;
      guards?: { lowSample?: boolean; refused?: boolean };
      stability?: { firstHalf?: { estimate?: number | null }; secondHalf?: { estimate?: number | null } };
    };
    const entry: EdgeComparisonEntry = {
      id,
      label,
      dsl: String(r.query?.dsl ?? dsl),
      symbol: activeSymbol.toUpperCase(),
      n: typeof r.n === "number" ? r.n : 0,
      successes: typeof r.successes === "number" ? r.successes : 0,
      estimate: typeof r.estimate === "number" ? r.estimate : null,
      ci95: Array.isArray(r.ci95) && r.ci95.length === 2 ? [Number(r.ci95[0]), Number(r.ci95[1])] : null,
      firstHalf: typeof r.stability?.firstHalf?.estimate === "number" ? r.stability.firstHalf.estimate : null,
      secondHalf: typeof r.stability?.secondHalf?.estimate === "number" ? r.stability.secondHalf.estimate : null,
      lowSample: Boolean(r.guards?.lowSample),
      refused: Boolean(r.guards?.refused),
      capturedAt: new Date().toISOString(),
    };
    setEdgeComparisons((prev) => upsertEdgeComparison(prev, entry));
  };

  const handleSeedSnapshotComparisons = () => {
    const snap = data?.edgeStats?.snapshot;
    if (!snap || !snap.edges || snap.edges.length === 0) return;
    const nowIso = new Date().toISOString();
    setEdgeComparisons((prev) => {
      let next = prev;
      for (const e of [...snap.edges].reverse()) {
        next = upsertEdgeComparison(next, {
          id: `snap:${e.id}`,
          label: e.title,
          dsl: e.dsl,
          symbol: snap.resolvedSymbol,
          n: e.n,
          successes: e.rate !== null ? Math.round(e.rate * e.n) : 0,
          estimate: e.rate,
          ci95: e.ci95,
          firstHalf: null,
          secondHalf: null,
          lowSample: e.status.toLowerCase().includes("low"),
          refused: e.status.toLowerCase().includes("refus"),
          capturedAt: nowIso,
        });
      }
      return next;
    });
  };

  const handleExportIntel = (ext: "csv" | "json") => {
    if (!data) return;
    const payload = {
      symbol: activeSymbol,
      ...(data.fetchedAt ? { fetchedAt: data.fetchedAt } : {}),
      ...(data.health ? { health: data.health as Record<string, { ok: boolean; error?: string } | undefined> } : {}),
      edgeSnapshot: data.edgeStats.snapshot,
      edgeComparisons,
      whale: {
        resolvedUnderlying: data.whale.resolvedUnderlying,
        topEvents: data.whale.topEvents,
      },
      trackers: data.trackers,
    };
    const body = ext === "csv" ? formatIntelSnapshotCsv(payload) : formatIntelSnapshotJson(payload);
    const mime = ext === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";
    const filename = buildIntelExportFilename(activeSymbol, ext);
    const blob = new Blob([body], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast("ok", `${t("intel.export.done")}: ${filename}`);
  };

  const handleRunDsl = async () => {
    setEdgeRunning(true);
    try {
      const res = (await api.runEdgeQuery({ symbol: activeSymbol, dsl })) as { ok: boolean; result?: Record<string, unknown>; error?: string };
      if (!res.ok) {
        onToast("err", res.error ?? t("intel.invalidDsl"));
      } else if (res.result) {
        setEdgeResult(res.result);
        recordComparisonFromResult(`dsl:${dsl.trim().toLowerCase()}`, dsl.trim(), res.result);
        onToast("ok", t("intel.dslDone"));
      }
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setEdgeRunning(false);
    }
  };

  const handleRunPreset = async () => {
    if (!selectedPreset) return;
    setEdgeRunning(true);
    try {
      const res = await api.runEdgePreset({ symbol: activeSymbol, presetId: selectedPreset });
      const raw = res.result as Record<string, unknown>;
      setEdgeResult(raw);
      const meta = data?.edgeStats.presets.find((p) => p.id === selectedPreset);
      recordComparisonFromResult(`preset:${selectedPreset}`, meta?.title ?? selectedPreset, raw);
      onToast("ok", `${t("intel.presetDone")}: ${selectedPreset}`);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setEdgeRunning(false);
    }
  };

  const handleTrackerSearch = async () => {
    if (!searchQ.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await api.searchTrackers(searchQ.trim());
      setSearchResults(res.results);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handleSyncGov = async () => {
    setSyncingGov(true);
    try {
      const res = await api.syncTrackers(["federalreserve"]);
      onToast(res.ok ? "ok" : "warn", res.ok ? t("intel.syncOk") : t("intel.syncPartial"));
      await loadSummary(activeSymbol);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSyncingGov(false);
    }
  };

  const eqResult = edgeResult as
    | {
        query?: { dsl?: string };
        n?: number;
        successes?: number;
        estimate?: number | null;
        ci95?: [number, number] | null;
        guards?: { lowSample?: boolean; refused?: boolean };
        stability?: { firstHalf?: { estimate?: number | null }; secondHalf?: { estimate?: number | null } };
      }
    | null;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Intel 360° Header & Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0c1018] px-5 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
            <Radar className="h-4 w-4 text-cyan-400" />
            <span>{t("intel.title")}</span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-emerald-300">{activeSymbol}</span>
          </div>

          <div className="flex rounded-md border border-slate-800 bg-[#080b11] p-0.5 text-xs">
            <button
              onClick={() => setSubTab("edge")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "edge" ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" /> {t("intel.subEdge")}
            </button>
            <button
              onClick={() => setSubTab("whale")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "whale" ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Flame className="h-3.5 w-3.5" /> {t("intel.subWhale")}
            </button>
            <button
              onClick={() => setSubTab("trackers")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "trackers" ? "bg-amber-500/20 text-amber-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Building2 className="h-3.5 w-3.5" /> {t("intel.subTrackers")}
            </button>
            <button
              onClick={() => setSubTab("tv")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "tv" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" /> {t("intel.subTv")}
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {data?.health && (() => {
            const entries = [data.health.edgeStats, data.health.whale, data.health.trackers, data.health.tradingviewTa].filter(
              (x): x is SourceHealth => Boolean(x),
            );
            const degraded = entries.filter((x) => !x.ok).length;
            const timeLabel = data.fetchedAt
              ? new Date(data.fetchedAt).toLocaleTimeString([], { hour12: false })
              : "";
            return (
              <>
                <span
                  className={`hidden items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[10px] sm:inline-flex ${
                    degraded > 0
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  }`}
                >
                  {degraded > 0 && <AlertTriangle className="h-3 w-3 shrink-0" />}
                  {degraded > 0
                    ? `${entries.length - degraded}/${entries.length} ${t("intel.partialBadge")}`
                    : `${entries.length}/${entries.length} ${t("intel.freshBadge")}`}
                  {timeLabel && <span className="text-slate-400">· {timeLabel}</span>}
                </span>
                {confluence.activeSources >= 2 && (() => {
                  const sLabel = (st: SignalStance) =>
                    st === "bull" ? t("intel.div.bull") : st === "bear" ? t("intel.div.bear") : st === "neutral" ? "—" : "n/a";
                  const tip = `${t("intel.div.whale")}: ${sLabel(confluence.whale)} · ${t("intel.div.ta")}: ${sLabel(confluence.tvTa)} · ${t("intel.div.gov")}: ${sLabel(confluence.gov)} (${confluence.govBuyCount}B/${confluence.govSellCount}S)`;
                  const cls =
                    confluence.verdict === "aligned_bull"
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : confluence.verdict === "aligned_bear"
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : confluence.verdict === "divergent"
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-slate-700 bg-slate-800/80 text-slate-300";
                  return (
                    <span
                      title={tip}
                      className={`hidden items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[9.5px] font-bold xl:inline-flex ${cls}`}
                    >
                      {t(`intel.div.${confluence.verdict}`)} ({confluence.bullSources}B/{confluence.bearSources}S)
                    </span>
                  );
                })()}
              </>
            );
          })()}
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExportIntel("csv")}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-40"
          >
            <Download className="h-3 w-3" /> {t("intel.export.csv")}
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExportIntel("json")}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
          >
            <Download className="h-3 w-3" /> {t("intel.export.json")}
          </button>
          <button
            onClick={() => void loadSummary(subTab === "whale" ? whaleSym : activeSymbol)}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> {t("intel.refresh")}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {!data && loadError ? (
          <div className="mx-auto mt-10 max-w-md rounded-lg border border-rose-500/40 bg-rose-950/20 p-5 text-center text-xs">
            <AlertTriangle className="mx-auto mb-2 h-5 w-5 text-rose-400" />
            <div className="font-semibold text-rose-200">{t("intel.loadErrTitle")}</div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">{loadError}</div>
            <button
              type="button"
              onClick={() => void loadSummary(subTab === "whale" ? whaleSym : activeSymbol)}
              className="mt-3 rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              {t("intel.retry")}
            </button>
          </div>
        ) : !data ? (
          <div className="flex h-48 items-center justify-center font-mono text-xs text-slate-400">
            {t("intel.loading")}
          </div>
        ) : subTab === "edge" ? (
          <div className="mx-auto max-w-7xl space-y-5">
            {(data.health?.edgeStats && !data.health.edgeStats.ok) || data.edgeStats?.snapshot?.error ? (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  {t("intel.sourceDegraded")}: {data.edgeStats?.snapshot?.error ?? data.health?.edgeStats?.error ?? "edge-stats"}
                </span>
              </div>
            ) : null}
            {/* Instant Conditional Edge Cards */}
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  {t("intel.condProbTitle")} — {data.edgeStats.snapshot.resolvedSymbol} (DuckDB + Parquet)
                </span>
                <span className="font-mono text-[11px] text-emerald-400">
                  {data.edgeStats.status.presetCount} {t("intel.presetsReady")}
                </span>
              </div>

              {(data.edgeStats.snapshot.edges ?? []).length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                  {t("intel.emptyEdge")}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {(data.edgeStats.snapshot.edges ?? []).map((e) => (
                  <div key={e.id} className="rounded-lg border border-slate-800 bg-[#0d121c] p-3.5">
                    <div className="text-xs font-medium text-slate-300">{e.title}</div>
                    <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
                      <span className="text-2xl font-bold text-emerald-400">
                        {e.rate !== null ? `${(e.rate * 100).toFixed(1)}%` : "—"}
                      </span>
                      <span className="text-xs text-slate-400">N={e.n}</span>
                    </div>
                    {e.ci95 && (
                      <div className="mt-1 font-mono text-[10px] text-slate-400">
                        Wilson 95% CI: [{(e.ci95[0] * 100).toFixed(1)}% – {(e.ci95[1] * 100).toFixed(1)}%]
                      </div>
                    )}
                    <div className="mt-1.5 truncate font-mono text-[10px] text-slate-500">{e.dsl}</div>
                  </div>
                ))}
                </div>
              )}
            </div>

            {/* Interactive DSL Query + 42 Presets Runner */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
                <h3 className="text-sm font-semibold text-slate-100">{t("intel.dslTitle")}</h3>
                <p className="mt-1 text-xs text-slate-400">{t("intel.dslDesc")}</p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={dsl}
                    onChange={(e) => setDsl(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    disabled={edgeRunning}
                    onClick={() => void handleRunDsl()}
                    className="flex items-center gap-1 rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" /> {t("intel.queryBtn")}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    "gapFill WHERE gapUp",
                    "gapFill WHERE gapDown",
                    "closeGreen WHERE orbBroke(15m, 'up')",
                    "touchPrevHigh WHERE gapUp",
                  ].map((sample) => (
                    <button
                      key={sample}
                      onClick={() => setDsl(sample)}
                      className="rounded bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
                <h3 className="text-sm font-semibold text-slate-100">
                  {t("intel.catalogTitle")} ({data.edgeStats.presets.length})
                </h3>
                <p className="mt-1 text-xs text-slate-400">{t("intel.catalogDesc")}</p>
                <div className="mt-3 flex gap-2">
                  <select
                    value={selectedPreset}
                    onChange={(e) => setSelectedPreset(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  >
                    {data.edgeStats.presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.category}] {p.title}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={edgeRunning || !selectedPreset}
                    onClick={() => void handleRunPreset()}
                    className="flex items-center gap-1 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" /> {t("intel.runPreset")}
                  </button>
                </div>
              </div>
            </div>

            {eqResult && (() => {
              const eqGrade = gradeEdgeSampleQuality({
                n: eqResult.n,
                estimate: eqResult.estimate,
                ci95: eqResult.ci95,
                refused: eqResult.guards?.refused,
                firstHalfEstimate: eqResult.stability?.firstHalf?.estimate,
                secondHalfEstimate: eqResult.stability?.secondHalf?.estimate,
              });
              return (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-4 font-mono text-xs tabular-nums">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-300">{String(eqResult.query?.dsl ?? "")}</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        eqGrade.tier === "high_conf"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : eqGrade.tier === "moderate"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : eqGrade.tier === "refused"
                              ? "bg-rose-500/25 text-rose-300"
                              : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {eqGrade.tier === "high_conf"
                        ? t("intel.eq.highConf")
                        : eqGrade.tier === "moderate"
                          ? t("intel.eq.moderate")
                          : eqGrade.tier === "refused"
                            ? t("intel.eq.refused")
                            : t("intel.eq.lowSample")}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                      {t("intel.sample")} {eqResult.guards?.refused ? "refused" : eqResult.guards?.lowSample ? "low-sample" : "ok"}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-[10px] text-slate-400">{t("intel.probability")}</div>
                    <div className="text-xl font-bold text-emerald-400">
                      {eqResult.estimate != null ? `${(eqResult.estimate * 100).toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">{t("intel.sampleSize")}</div>
                    <div className="text-xl font-bold text-slate-100">
                      {eqResult.successes ?? 0} / {eqResult.n ?? 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">{t("intel.wilsonCi")}</div>
                    <div className="text-base font-bold text-cyan-300">
                      {eqResult.ci95
                        ? `${(eqResult.ci95[0] * 100).toFixed(1)}% – ${(eqResult.ci95[1] * 100).toFixed(1)}%`
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">{t("intel.halfSplit")}</div>
                    <div className="text-sm font-semibold text-slate-200">
                      H1 {eqResult.stability?.firstHalf?.estimate != null ? `${(eqResult.stability.firstHalf.estimate * 100).toFixed(0)}%` : "—"} vs H2{" "}
                      {eqResult.stability?.secondHalf?.estimate != null ? `${(eqResult.stability.secondHalf.estimate * 100).toFixed(0)}%` : "—"}
                    </div>
                  </div>
                </div>
                {(eqGrade.ciWidthPp !== null || eqGrade.halfSplitDriftPp !== null) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-emerald-500/20 pt-2 text-[10px] text-slate-400">
                    {eqGrade.ciWidthPp !== null && (
                      <span>
                        {t("intel.eq.ciWidth")}:{" "}
                        <strong className={eqGrade.isWideCi ? "text-amber-300" : "text-slate-200"}>
                          {eqGrade.ciWidthPp.toFixed(1)}pp
                        </strong>
                        {eqGrade.isWideCi && (
                          <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[8.5px] font-bold text-amber-200">
                            {t("intel.eq.wideCi")}
                          </span>
                        )}
                      </span>
                    )}
                    {eqGrade.halfSplitDriftPp !== null && (
                      <span>
                        {t("intel.eq.halfDrift")}:{" "}
                        <strong className={eqGrade.isHalfSplitDrift ? "text-rose-300" : "text-slate-200"}>
                          {eqGrade.halfSplitDriftPp.toFixed(1)}pp
                        </strong>
                        {eqGrade.isHalfSplitDrift && (
                          <span className="ml-1 rounded bg-rose-500/20 px-1 py-0.5 text-[8.5px] font-bold text-rose-300">
                            {t("intel.eq.drift")}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                )}
              </div>
              );
            })()}

            {/* Side-by-Side Edge-Stats Preset & DSL Comparison Card */}
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    {t("intel.compare.title")} ({edgeComparisons.length}/6)
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={(data.edgeStats.snapshot.edges ?? []).length === 0}
                    onClick={handleSeedSnapshotComparisons}
                    className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                  >
                    <Pin className="h-3 w-3" /> {t("intel.compare.seedBtn")}
                  </button>
                  {edgeComparisons.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEdgeComparisons([])}
                      className="rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                    >
                      {t("intel.compare.clearBtn")}
                    </button>
                  )}
                </div>
              </div>
              {edgeComparisons.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
                  {t("intel.compare.empty")}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                        <th className="py-1.5 pr-3">{t("intel.compare.colLabel")}</th>
                        <th className="py-1.5 pr-3">Symbol</th>
                        <th className="py-1.5 pr-3">{t("intel.compare.colProb")}</th>
                        <th className="py-1.5 pr-3">N</th>
                        <th className="py-1.5 pr-3">{t("intel.compare.colCi")}</th>
                        <th className="py-1.5 pr-3">{t("intel.compare.colDrift")}</th>
                        <th className="py-1.5 text-right" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {edgeComparisons.map((c) => {
                        const drift = computeStabilityDeltaPct(c);
                        const driftTone =
                          drift === null
                            ? "text-slate-500"
                            : drift <= 10
                              ? "text-emerald-300"
                              : drift <= 20
                                ? "text-amber-300"
                                : "text-rose-300";
                        return (
                          <tr key={`${c.id}:${c.symbol}`} className="hover:bg-slate-800/30">
                            <td className="max-w-[260px] py-2 pr-3">
                              <div className="truncate font-sans font-medium text-slate-100">{c.label}</div>
                              <div className="truncate text-[9.5px] text-slate-500">{c.dsl}</div>
                            </td>
                            <td className="py-2 pr-3 text-slate-300">{c.symbol}</td>
                            <td className="py-2 pr-3 font-bold text-emerald-400">
                              {c.estimate !== null ? `${(c.estimate * 100).toFixed(1)}%` : "—"}
                            </td>
                            <td className="py-2 pr-3 text-slate-300">{c.n}</td>
                            <td className="py-2 pr-3 text-cyan-300">
                              {c.ci95 ? `${(c.ci95[0] * 100).toFixed(1)}–${(c.ci95[1] * 100).toFixed(1)}%` : "—"}
                            </td>
                            <td className={`py-2 pr-3 font-semibold ${driftTone}`}>
                              {drift !== null ? `${drift.toFixed(1)}pp` : "—"}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() => setEdgeComparisons((prev) => removeEdgeComparison(prev, c.id, c.symbol))}
                                title={t("intel.compare.removeCd")}
                                className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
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
              )}
            </div>
          </div>
        ) : subTab === "whale" ? (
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

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono tabular-nums">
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

                {whaleExpiryCluster.totalEvents > 0 && (
                  <div className="mb-3 rounded border border-slate-800/80 bg-[#090d16] p-2 font-mono text-[10px] tabular-nums">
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
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{t("intel.netFlow.title")}</h3>
                  <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-slate-500">
                    {t("intel.netFlow.formula")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {netFlowTotals.underlyings > 0 && (
                    <span className="shrink-0 whitespace-nowrap rounded border border-slate-800 bg-[#090c13] px-2 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
                      {t("intel.netFlow.aggNet")}:{" "}
                      <span className={netFlowTotals.netPremium > 0 ? "font-bold text-emerald-400" : netFlowTotals.netPremium < 0 ? "font-bold text-rose-400" : "text-slate-300"}>
                        {formatCompactSignedUsd(netFlowTotals.netPremium)}
                      </span>
                      <span className="ml-1.5 text-slate-500">
                        ({t("intel.netFlow.bull")} {netFlowTotals.bullishCount} · {t("intel.netFlow.bear")} {netFlowTotals.bearishCount})
                      </span>
                    </span>
                  )}
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "absNet", label: t("intel.netFlow.sortAbs") },
                        { id: "netDesc", label: t("intel.netFlow.sortBull") },
                        { id: "netAsc", label: t("intel.netFlow.sortBear") },
                        { id: "events", label: t("intel.netFlow.sortEvents") },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setNetFlowSort(s.id)}
                        className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] transition ${
                          netFlowSort === s.id
                            ? "bg-cyan-500/20 font-semibold text-cyan-300 ring-1 ring-cyan-500/40"
                            : "bg-slate-900 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {sortedNetFlow.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
                  {t("intel.netFlow.empty")}
                </div>
              ) : (
                <>
                  {whalePcr.grossTotal > 0 && (
                    <div className="mb-3 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                            {t("intel.pcr.title")}
                          </span>
                          <span
                            className={`font-bold ${
                              whalePcr.regime === "extreme_put" || whalePcr.regime === "put_heavy"
                                ? "text-rose-300"
                                : whalePcr.regime === "extreme_call" || whalePcr.regime === "call_heavy"
                                  ? "text-emerald-300"
                                  : "text-cyan-300"
                            }`}
                          >
                            {formatPcRatio(whalePcr.putCallRatio, whalePcr.ratioInfinite)}
                          </span>
                          <span className="text-slate-400">
                            C {whalePcr.callSharePct.toFixed(0)}% / P {whalePcr.putSharePct.toFixed(0)}%
                          </span>
                          {whalePcr.mostExtreme && (
                            <span className="text-slate-500">
                              {t("intel.pcr.topSkew")}:{" "}
                              <strong className="text-slate-200">{whalePcr.mostExtreme.underlying}</strong>{" "}
                              ({formatPcRatio(whalePcr.mostExtreme.pcr, whalePcr.mostExtreme.ratioInfinite)})
                            </span>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            whalePcr.regime === "extreme_put"
                              ? "bg-rose-500/20 text-rose-300"
                              : whalePcr.regime === "put_heavy"
                                ? "bg-amber-500/20 text-amber-200"
                                : whalePcr.regime === "extreme_call"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : whalePcr.regime === "call_heavy"
                                    ? "bg-cyan-500/15 text-cyan-300"
                                    : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {whalePcr.regime === "extreme_put"
                            ? t("intel.pcr.extremePut")
                            : whalePcr.regime === "put_heavy"
                              ? t("intel.pcr.putHeavy")
                              : whalePcr.regime === "extreme_call"
                                ? t("intel.pcr.extremeCall")
                                : whalePcr.regime === "call_heavy"
                                  ? t("intel.pcr.callHeavy")
                                  : t("intel.pcr.balanced")}
                        </span>
                      </div>
                      <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full bg-emerald-500"
                          style={{ width: `${Math.min(100, Math.max(0, whalePcr.callSharePct))}%` }}
                        />
                        <div
                          className="h-full bg-rose-500"
                          style={{ width: `${Math.min(100, Math.max(0, whalePcr.putSharePct))}%` }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                  <table className="w-full font-mono text-[11px] tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] text-slate-400">
                        <th className="py-1.5 pr-3 text-left">{t("intel.netFlow.colSymbol")}</th>
                        <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colEvents")}</th>
                        <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colCallNet")}</th>
                        <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colPutNet")}</th>
                        <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colNet")}</th>
                        <th className="py-1.5 text-right">{t("intel.netFlow.colBias")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {sortedNetFlow.map((row) => {
                        const isSelected = data.whale.resolvedUnderlying === row.underlying;
                        const barPct = netFlowTotals.maxAbsNet > 0
                          ? Math.min(100, (Math.abs(row.netPremium) / netFlowTotals.maxAbsNet) * 100)
                          : 0;
                        const biasLabel = row.bias === "bullish"
                          ? t("intel.netFlow.bull")
                          : row.bias === "bearish"
                            ? t("intel.netFlow.bear")
                            : t("intel.netFlow.flat");
                        const biasCls = row.bias === "bullish"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : row.bias === "bearish"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-slate-800 text-slate-400";
                        return (
                          <tr
                            key={row.underlying}
                            className={`transition hover:bg-slate-800/35 ${isSelected ? "bg-cyan-950/25" : ""}`}
                          >
                            <td className="py-1.5 pr-3">
                              <button
                                type="button"
                                onClick={() => setWhaleSym(row.underlying)}
                                className={`shrink-0 whitespace-nowrap font-bold transition hover:underline ${
                                  isSelected ? "text-cyan-300" : "text-slate-100"
                                }`}
                              >
                                {row.underlying}
                              </button>
                            </td>
                            <td className="py-1.5 pr-3 text-right text-slate-300">{row.events}</td>
                            <td className={`py-1.5 pr-3 text-right ${row.callNet > 0 ? "text-emerald-400" : row.callNet < 0 ? "text-rose-400" : "text-slate-400"}`}>
                              {formatCompactSignedUsd(row.callNet)}
                            </td>
                            <td className={`py-1.5 pr-3 text-right ${row.putNet > 0 ? "text-rose-400" : row.putNet < 0 ? "text-emerald-400" : "text-slate-400"}`}>
                              {formatCompactSignedUsd(row.putNet)}
                            </td>
                            <td className="min-w-[140px] py-1.5 pr-3">
                              <div className="flex items-center justify-end gap-2">
                                <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-800 sm:block">
                                  <div
                                    className={`h-full ${row.netPremium >= 0 ? "bg-emerald-400" : "bg-rose-400"}`}
                                    style={{ width: `${barPct}%` }}
                                  />
                                </div>
                                <span className={`font-bold ${row.netPremium > 0 ? "text-emerald-400" : row.netPremium < 0 ? "text-rose-400" : "text-slate-300"}`}>
                                  {formatCompactSignedUsd(row.netPremium)}
                                </span>
                              </div>
                            </td>
                            <td className="py-1.5 text-right">
                              <span className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9.5px] font-bold ${biasCls}`}>
                                {biasLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-700 bg-[#090c13]/70 text-[10.5px] font-bold text-slate-200">
                        <td className="py-1.5 pr-3">{t("intel.netFlow.total")} ({netFlowTotals.underlyings})</td>
                        <td className="py-1.5 pr-3 text-right">{netFlowTotals.events}</td>
                        <td className={`py-1.5 pr-3 text-right ${netFlowTotals.callNet >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                          {formatCompactSignedUsd(netFlowTotals.callNet)}
                        </td>
                        <td className={`py-1.5 pr-3 text-right ${netFlowTotals.putNet > 0 ? "text-rose-300" : "text-emerald-300"}`}>
                          {formatCompactSignedUsd(netFlowTotals.putNet)}
                        </td>
                        <td className={`py-1.5 pr-3 text-right ${netFlowTotals.netPremium > 0 ? "text-emerald-300" : netFlowTotals.netPremium < 0 ? "text-rose-300" : "text-slate-300"}`}>
                          {formatCompactSignedUsd(netFlowTotals.netPremium)}
                        </td>
                        <td className="py-1.5 text-right text-slate-400">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                </>
              )}
            </div>
          </div>
        ) : subTab === "tv" ? (
          /* Sub-tab D: TradingView Live Technical Analysis & Multi-Market Screener */
          <div className="mx-auto max-w-7xl space-y-5">
            {!data.tradingviewTa && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{t("intel.emptyTvTa")}</span>
              </div>
            )}
            {data.tradingviewTa && (
              <div className="rounded-lg border border-sky-500/30 bg-[#0d121c] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-sky-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      {t("tv.taTitle")} — {data.tradingviewTa.symbol}
                    </h3>
                    <span className="text-xs text-slate-400">{data.tradingviewTa.description}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs">
                    <span className="font-bold text-slate-100">{formatQuotePrice(data.tradingviewTa.close)}</span>
                    {data.tradingviewTa.changePct !== null && (
                      <span className={data.tradingviewTa.changePct >= 0 ? "text-emerald-400" : "text-rose-400"}>
                        {data.tradingviewTa.changePct >= 0 ? "+" : ""}
                        {data.tradingviewTa.changePct.toFixed(2)}%
                      </span>
                    )}
                  </div>
                </div>

                {/* 3 TradingView Rating Gauges */}
                <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {[
                    { label: t("tv.overall"), rating: data.tradingviewTa.rating, score: data.tradingviewTa.recommendAll },
                    { label: t("tv.movingAvg"), rating: data.tradingviewTa.maRating, score: data.tradingviewTa.recommendMa },
                    { label: t("tv.oscillators"), rating: data.tradingviewTa.oscRating, score: data.tradingviewTa.recommendOsc },
                  ].map((g) => (
                    <div key={g.label} className="flex items-center justify-between rounded border border-slate-800 bg-[#090c13] px-3 py-2.5">
                      <div>
                        <div className="text-[10px] text-slate-400">{g.label}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          Score: {g.score !== null ? g.score.toFixed(2) : "—"}
                        </div>
                      </div>
                      <span className={`rounded px-2 py-1 font-mono text-xs font-bold ${ratingBadgeClass(g.rating)}`}>
                        {g.rating.replace("_", " ")}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Key Technical Indicators */}
                <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-4 lg:grid-cols-7">
                  {[
                    { k: "RSI (14)", v: data.tradingviewTa.rsi?.toFixed(1) ?? "—" },
                    { k: "MACD", v: data.tradingviewTa.macd?.toFixed(3) ?? "—" },
                    { k: "MACD Sig", v: data.tradingviewTa.macdSignal?.toFixed(3) ?? "—" },
                    { k: "EMA 20", v: data.tradingviewTa.ema20?.toLocaleString() ?? "—" },
                    { k: "EMA 50", v: data.tradingviewTa.ema50?.toLocaleString() ?? "—" },
                    { k: "EMA 200", v: data.tradingviewTa.ema200?.toLocaleString() ?? "—" },
                    { k: "ADX (14)", v: data.tradingviewTa.adx?.toFixed(1) ?? "—" },
                  ].map((ind) => (
                    <div key={ind.k} className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
                      <div className="text-[10px] text-slate-500">{ind.k}</div>
                      <div className="mt-0.5 font-semibold text-slate-200">{ind.v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Multi-Market TradingView Screener */}
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">{t("tv.screenerTitle")}</h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "america", label: t("tv.mktUs") },
                      { id: "thailand", label: t("tv.mktTh") },
                      { id: "crypto", label: t("tv.mktCrypto") },
                      { id: "forex", label: t("tv.mktForex") },
                      { id: "cfd", label: t("tv.mktCfd") },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setTvMarket(m.id);
                        setTvQuery("");
                      }}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        tvMarket === m.id
                          ? "bg-sky-500/25 text-sky-300 ring-1 ring-sky-500/40"
                          : "bg-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-3 flex items-center gap-2 rounded-md border border-slate-800 bg-[#090c13] px-3 py-1.5">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  value={tvQuery}
                  onChange={(e) => setTvQuery(e.target.value)}
                  placeholder={t("tv.searchPlaceholder")}
                  className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              {!tvLoading && marketPulse.total > 0 && (
                <div className="mb-3 rounded-md border border-slate-800/80 bg-[#090c13] px-3 py-2 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("intel.mp.title")} ({marketPulse.total})
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          marketPulse.regime === "risk_on"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : marketPulse.regime === "risk_off"
                              ? "bg-rose-500/15 text-rose-300"
                              : "bg-amber-500/15 text-amber-200"
                        }`}
                      >
                        {marketPulse.regime === "risk_on"
                          ? t("intel.mp.riskOn")
                          : marketPulse.regime === "risk_off"
                            ? t("intel.mp.riskOff")
                            : t("intel.mp.mixed")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] text-slate-400">
                      <span className="text-emerald-300">
                        {t("intel.mp.bull")} {marketPulse.bullPct.toFixed(0)}% ({marketPulse.bullCount})
                      </span>
                      <span className="text-slate-300">
                        {t("intel.mp.neutral")} {marketPulse.neutralPct.toFixed(0)}% ({marketPulse.neutralCount})
                      </span>
                      <span className="text-rose-300">
                        {t("intel.mp.bear")} {marketPulse.bearPct.toFixed(0)}% ({marketPulse.bearCount})
                      </span>
                      {marketPulse.avgRsi !== null && (
                        <span className="text-cyan-300">
                          {t("intel.mp.avgRsi")} {marketPulse.avgRsi.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    {marketPulse.bullPct > 0 && (
                      <div className="h-full bg-emerald-400" style={{ width: `${marketPulse.bullPct.toFixed(1)}%` }} />
                    )}
                    {marketPulse.neutralPct > 0 && (
                      <div className="h-full bg-slate-500" style={{ width: `${marketPulse.neutralPct.toFixed(1)}%` }} />
                    )}
                    {marketPulse.bearPct > 0 && (
                      <div className="h-full bg-rose-400" style={{ width: `${marketPulse.bearPct.toFixed(1)}%` }} />
                    )}
                  </div>
                  {(ratingBreadth.topGroupLabel || ratingBreadth.advancers + ratingBreadth.decliners > 0) && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        {ratingBreadth.topGroupLabel && (
                          <span>
                            {ratingBreadth.groupDimension === "sector"
                              ? t("intel.rb.sector")
                              : t("intel.rb.topEx")}{" "}
                            <strong className="text-slate-200">
                              {ratingBreadth.topGroupLabel} {ratingBreadth.topGroupSharePct.toFixed(0)}%
                            </strong>
                            {ratingBreadth.distinctGroups > 1 && (
                              <span className="ml-1 text-slate-500">({ratingBreadth.distinctGroups})</span>
                            )}
                          </span>
                        )}
                        <span>
                          {t("intel.rb.strong")}{" "}
                          <strong className="text-cyan-300">
                            {ratingBreadth.strongConvictionPct.toFixed(0)}%
                          </strong>
                        </span>
                        {ratingBreadth.advancers + ratingBreadth.decliners + ratingBreadth.unchanged > 0 && (
                          <span>
                            {t("intel.rb.movers")}{" "}
                            <strong className="text-emerald-300">{ratingBreadth.advancers}</strong>
                            <span className="text-slate-600">/</span>
                            <strong className="text-rose-300">{ratingBreadth.decliners}</strong>
                          </span>
                        )}
                        {ratingBreadth.moverSpreadPct !== null && (
                          <span className="text-slate-500">
                            {t("intel.rb.spread")} {ratingBreadth.moverSpreadPct.toFixed(1)}%
                          </span>
                        )}
                      </div>
                      {ratingBreadth.concentrationTier !== "empty" && (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                            ratingBreadth.concentrationTier === "concentrated"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {ratingBreadth.concentrationTier === "concentrated"
                            ? t("intel.rb.concentrated")
                            : t("intel.rb.diversified")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {tvLoading ? (
                <div className="py-8 text-center font-mono text-xs text-slate-400">
                  {t("intel.tvLoading")}
                </div>
              ) : tvRows.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                  {t("intel.emptyTvRows")}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                        <th className="py-2 pr-3">Symbol</th>
                        <th className="py-2 pr-3">Price</th>
                        <th className="py-2 pr-3">Chg %</th>
                        <th className="py-2 pr-3">RSI 14</th>
                        <th className="py-2 pr-3">EMA 20</th>
                        <th className="py-2 pr-3">Rating</th>
                        <th className="py-2 text-right">Chart</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {tvRows.map((row) => (
                        <tr key={row.symbol} className="hover:bg-slate-800/30">
                          <td className="py-2 pr-3">
                            <div className="font-bold text-slate-100">{row.symbol}</div>
                            <div className="max-w-[220px] truncate font-sans text-[10px] text-slate-400">
                              {row.description}
                            </div>
                          </td>
                          <td className="py-2 pr-3 font-semibold text-slate-100">{formatQuotePrice(row.close)}</td>
                          <td
                            className={`py-2 pr-3 font-semibold ${
                              (row.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {row.changePct !== null ? `${row.changePct >= 0 ? "+" : ""}${row.changePct.toFixed(2)}%` : "—"}
                          </td>
                          <td className="py-2 pr-3 text-slate-300">{row.rsi !== null ? row.rsi.toFixed(1) : "—"}</td>
                          <td className="py-2 pr-3 text-slate-300">{row.ema20 !== null ? row.ema20.toLocaleString() : "—"}</td>
                          <td className="py-2 pr-3">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${ratingBadgeClass(row.rating)}`}>
                              {row.rating.replace("_", " ")}
                            </span>
                          </td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              onClick={() => onOpenTradingViewSymbol?.(row.symbol)}
                              className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2.5 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/30"
                            >
                              <CandlestickChart className="h-3 w-3" /> {t("tv.openChart")}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Sub-tab C: Public Market Trackers */
          <div className="mx-auto max-w-7xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d121c] p-3.5">
              <div className="flex flex-1 items-center gap-2">
                <Search className="h-4 w-4 text-slate-400" />
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleTrackerSearch();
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
                  onClick={() => void handleTrackerSearch()}
                  className="rounded bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
                >
                  {t("intel.searchBtn")}
                </button>
              </div>
              <button
                disabled={syncingGov}
                onClick={() => void handleSyncGov()}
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
            {(() => {
              const recSum = summarizeTrackerRecency({
                congress: filteredTrackers.congress,
                insiders: filteredTrackers.insiders,
                nowMs: Date.now(),
              });
              if (recSum.freshCount + recSum.recentCount + recSum.agedCount === 0) return null;
              return (
                <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-300">
                    {t("intel.age.fresh")}: {recSum.freshCount}
                  </span>
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
                    {t("intel.age.recent")}: {recSum.recentCount}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                    {t("intel.age.aged")}: {recSum.agedCount}
                  </span>
                  {recSum.avgDisclosureLagDays !== null && (
                    <span className="rounded border border-slate-700/80 bg-[#090c13] px-1.5 py-0.5 text-cyan-300">
                      {t("intel.age.avgLag")}: {recSum.avgDisclosureLagDays.toFixed(1)}d
                    </span>
                  )}
                </div>
              );
            })()}
            {instConviction.tier !== "empty" && (
              <div className="mb-3 rounded-lg border border-slate-800 bg-[#0d121c] px-3.5 py-2.5 font-mono text-[10.5px] tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-sans text-xs font-semibold text-slate-200">
                      {t("intel.ic.title")}
                    </span>
                    <span
                      className={`font-bold ${
                        instConviction.score > 0
                          ? "text-emerald-300"
                          : instConviction.score < 0
                            ? "text-rose-300"
                            : "text-slate-300"
                      }`}
                    >
                      {instConviction.score > 0 ? "+" : ""}
                      {instConviction.score.toFixed(0)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {instConviction.pillars.map((p) => (
                        <span
                          key={p.id}
                          className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                            p.signal === "bull"
                              ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                              : p.signal === "bear"
                                ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                                : p.signal === "neutral"
                                  ? "border-slate-700 bg-slate-800/80 text-slate-300"
                                  : "border-slate-800 bg-[#090c13] text-slate-600"
                          }`}
                        >
                          {p.id === "whale"
                            ? t("intel.ic.whale")
                            : p.id === "insider"
                              ? t("intel.ic.insider")
                              : p.id === "congress"
                                ? t("intel.ic.congress")
                                : t("intel.ic.contracts")}{" "}
                          {p.signal === "bull" ? "▲" : p.signal === "bear" ? "▼" : p.signal === "neutral" ? "•" : "—"}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      instConviction.tier === "strong_bull"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : instConviction.tier === "lean_bull"
                          ? "bg-cyan-500/15 text-cyan-300"
                          : instConviction.tier === "strong_bear"
                            ? "bg-rose-500/20 text-rose-300"
                            : instConviction.tier === "lean_bear"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {instConviction.tier === "strong_bull"
                      ? t("intel.ic.strongBull")
                      : instConviction.tier === "lean_bull"
                        ? t("intel.ic.leanBull")
                        : instConviction.tier === "strong_bear"
                          ? t("intel.ic.strongBear")
                          : instConviction.tier === "lean_bear"
                            ? t("intel.ic.leanBear")
                            : t("intel.ic.mixed")}
                  </span>
                </div>
              </div>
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
                {congressSkew.total > 0 && (
                  <div className="mb-2.5 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {congressSkew.parties.map((p) => (
                          <span
                            key={p.party}
                            className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                              p.party === "D"
                                ? "bg-sky-500/15 text-sky-300"
                                : p.party === "R"
                                  ? "bg-rose-500/15 text-rose-300"
                                  : p.party === "I"
                                    ? "bg-violet-500/15 text-violet-300"
                                    : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {p.party} {p.count} ({p.sharePct.toFixed(0)}%)
                          </span>
                        ))}
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        <span className="text-emerald-300">
                          {t("intel.cs.buy")} {congressSkew.buySharePct.toFixed(0)}%
                        </span>
                        {" · "}
                        <span className="text-rose-300">
                          {t("intel.cs.sell")} {congressSkew.sellSharePct.toFixed(0)}%
                        </span>
                        {congressSkew.otherSideCount > 0 && (
                          <span className="text-slate-500">
                            {" · "}
                            {t("intel.cs.other")} {congressSkew.otherSideCount}
                          </span>
                        )}
                      </div>
                    </div>
                    {(congressSkew.buyCount > 0 || congressSkew.sellCount > 0) && (
                      <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        {congressSkew.buySharePct > 0 && (
                          <div
                            className="h-full bg-emerald-400"
                            style={{ width: `${congressSkew.buySharePct.toFixed(1)}%` }}
                          />
                        )}
                        {congressSkew.sellSharePct > 0 && (
                          <div
                            className="h-full bg-rose-400"
                            style={{ width: `${congressSkew.sellSharePct.toFixed(1)}%` }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className="space-y-2 text-xs">
                  {filteredTrackers.congress.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
                  ) : filteredTrackers.congress.map((c) => {
                    const age = evaluateRecency(c.filedAt, Date.now());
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
                  );})}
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
                {insiderRoleMix.totalFilings > 0 && (
                  <div className="mb-3 rounded border border-slate-800/80 bg-[#090c13] p-2">
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-slate-300">{t("intel.irole.title")}</span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                          insiderRoleMix.convictionTier === "c_suite_buy"
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : insiderRoleMix.convictionTier === "c_suite_sell"
                              ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                              : insiderRoleMix.convictionTier === "mixed"
                                ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                                : "border-slate-700 bg-slate-800/60 text-slate-400"
                        }`}
                      >
                        {insiderRoleMix.convictionTier === "c_suite_buy"
                          ? t("intel.irole.cSuiteBuy")
                          : insiderRoleMix.convictionTier === "c_suite_sell"
                            ? t("intel.irole.cSuiteSell")
                            : insiderRoleMix.convictionTier === "mixed"
                              ? t("intel.irole.mixed")
                              : t("intel.irole.nonExec")}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {insiderRoleMix.rows.map((r) => (
                        <div
                          key={r.role}
                          className={`rounded border px-2 py-1 font-mono text-[10px] ${
                            r.totalCount === 0
                              ? "border-slate-800/50 bg-slate-900/30 text-slate-500"
                              : insiderRoleMix.dominantRole === r.role
                                ? "border-sky-500/40 bg-sky-500/10 text-slate-200"
                                : "border-slate-800/80 bg-[#0d121c] text-slate-300"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[9.5px] text-slate-400">
                              {r.role === "c_suite"
                                ? t("intel.irole.c_suite")
                                : r.role === "director"
                                  ? t("intel.irole.director")
                                  : r.role === "owner_10pct"
                                    ? t("intel.irole.owner_10pct")
                                    : t("intel.irole.other")}
                            </span>
                            <span className="font-bold">{r.totalCount}</span>
                          </div>
                          {r.totalCount > 0 && (
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[9.5px]">
                              <span>
                                <span className="text-emerald-300">P{r.buyCount}</span>
                                <span className="text-slate-600">/</span>
                                <span className="text-rose-300">S{r.sellCount}</span>
                              </span>
                              <span className={r.netUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                                {formatClusterUsdCompact(r.netUsd)}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {insiderClusters.rows.length > 0 && (
                  <div className="mb-3 rounded border border-slate-800/80 bg-[#090c13] p-2">
                    <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-400">
                      <span className="font-semibold text-slate-300">{t("intel.icl.title")}</span>
                      {insiderClusters.clusterBuyCount === 0 && (
                        <span>{t("intel.icl.none")}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {insiderClusters.rows.slice(0, 6).map((cl) => {
                        const isActiveFilter = searchQ.trim().toUpperCase() === cl.ticker;
                        return (
                          <button
                            key={cl.ticker}
                            type="button"
                            title={t("intel.icl.clickFilter")}
                            onClick={() => setSearchQ(isActiveFilter ? "" : cl.ticker)}
                            className={`flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                              cl.isClusterBuy
                                ? isActiveFilter
                                  ? "border-emerald-400 bg-emerald-500/30 text-emerald-100"
                                  : "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                                : isActiveFilter
                                  ? "border-sky-400 bg-sky-500/25 text-sky-100"
                                  : "border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                            }`}
                          >
                            <span className="font-bold">{cl.ticker}</span>
                            {cl.distinctBuyers > 0 && (
                              <span className="text-emerald-300">
                                {cl.distinctBuyers} {t("intel.icl.buyers")}
                              </span>
                            )}
                            {cl.distinctBuyers === 0 && cl.distinctSellers > 0 && (
                              <span className="text-rose-300">
                                {cl.distinctSellers} {t("intel.icl.sellers")}
                              </span>
                            )}
                            <span className={cl.netUsd >= 0 ? "text-emerald-200" : "text-rose-300"}>
                              {formatClusterUsdCompact(cl.totalBuyUsd > 0 ? cl.totalBuyUsd : cl.netUsd)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="space-y-2 text-xs">
                  {filteredTrackers.insiders.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
                  ) : filteredTrackers.insiders.map((ins) => {
                    const age = evaluateRecency(ins.filedAt, Date.now());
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
                  );})}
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
                  <div className="mb-2.5 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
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
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-400">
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
        )}
      </div>
    </div>
  );
}
