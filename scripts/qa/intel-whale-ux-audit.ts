/**
 * Intel & Whale UX audit checks — part 1 (split Wave 77, Cycle 448):
 * 10 pure client-helper checks covering Intel Export, Whale Flow/NetFlow/Expiry,
 * Trackers/Entity-Diversity/Age, Watchlist Filter, Insider Cluster, and Congress Skew.
 */
import {
  countWhaleByRight,
  filterAndSortWhaleEvents,
  formatMinNotionalLabel,
  resolveOptionRight,
  summarizeWhaleCallPut,
} from "../../apps/terminal/web/src/whaleFilter.js";
import { formatCompactSignedUsd, sortWhaleNetFlow, summarizeWhaleNetFlow } from "../../apps/terminal/web/src/whaleNetFlow.js";
import { filterTrackers } from "../../apps/terminal/web/src/trackersFilter.js";
import {
  classifyWatchlistCategory,
  computeRangePositionPct,
  countWatchlistByCategory,
  filterAndSortWatchlist,
} from "../../apps/terminal/web/src/watchlistFilter.js";
import { evaluateEntityDivergence } from "../../apps/terminal/web/src/entityDivergence.js";
import {
  computeDisclosureLagDays,
  evaluateRecency,
  formatAgeBadge,
  summarizeTrackerRecency,
} from "../../apps/terminal/web/src/trackerRecency.js";
import { clusterWhaleExpiries, formatPremiumCompact } from "../../apps/terminal/web/src/whaleExpiryCluster.js";
import { formatClusterUsdCompact, summarizeInsiderClusters } from "../../apps/terminal/web/src/insiderCluster.js";
import { summarizeCongressSkew } from "../../apps/terminal/web/src/congressSkew.js";
import {
  MAX_EDGE_COMPARISONS,
  buildIntelExportFilename,
  computeStabilityDeltaPct,
  escapeCsvCell,
  formatIntelSnapshotCsv,
  formatIntelSnapshotJson,
  removeEdgeComparison,
  upsertEdgeComparison,
  type EdgeComparisonEntry,
} from "../../apps/terminal/web/src/intelExport.js";

export async function runIntelExportUXCheck(): Promise<string> {
  if (
    escapeCsvCell("=SUM(A1)") !== "'=SUM(A1)" ||
    escapeCsvCell('a,"b"') !== '"a,""b"""' ||
    buildIntelExportFilename("OANDA:XAUUSD", "csv", "2026-12-25T10:00:00Z") !== "luxalgo-intel-oanda-xauusd-2026-12-25.csv"
  ) {
    throw new Error("CSV escape or filename slug mismatch");
  }
  const base: EdgeComparisonEntry = {
    id: "preset:gap-fill",
    label: "Gap Fill",
    dsl: "gapFill WHERE gapUp",
    symbol: "SPY",
    n: 120,
    successes: 78,
    estimate: 0.65,
    ci95: [0.56, 0.73],
    firstHalf: 0.60,
    secondHalf: 0.72,
    lowSample: false,
    refused: false,
    capturedAt: "2026-12-25T10:00:00Z",
  };
  let list = upsertEdgeComparison([], base);
  list = upsertEdgeComparison(list, { ...base, estimate: 0.68 });
  const drift = computeStabilityDeltaPct(base);
  if (list.length !== 1 || list[0]?.estimate !== 0.68 || drift === null || Math.abs(drift - 12) > 1e-6) {
    throw new Error(`Unexpected compare dedupe/drift: ${JSON.stringify({ list, drift })}`);
  }
  for (let i = 0; i < MAX_EDGE_COMPARISONS + 2; i++) {
    list = upsertEdgeComparison(list, { ...base, id: `p:${i}`, label: `Preset ${i}` });
  }
  if (list.length !== MAX_EDGE_COMPARISONS) {
    throw new Error(`Expected cap ${MAX_EDGE_COMPARISONS}, got ${list.length}`);
  }
  const removed = removeEdgeComparison(list, list[0]!.id, "SPY");
  if (removed.length !== MAX_EDGE_COMPARISONS - 1) {
    throw new Error(`Unexpected remove result: ${removed.length}`);
  }
  const csv = formatIntelSnapshotCsv({
    symbol: "SPY",
    fetchedAt: "2026-12-25T10:00:00Z",
    edgeSnapshot: {
      resolvedSymbol: "SPY",
      edges: [{ id: "e1", title: "=Formula Edge", dsl: "closeGreen,gapUp", n: 50, rate: 0.6, ci95: [0.46, 0.72], status: "ok" }],
    },
    edgeComparisons: list,
  });
  const jsonRaw = formatIntelSnapshotJson({ symbol: "SPY", edgeComparisons: list }, "2026-12-25T10:00:00Z");
  const parsed = JSON.parse(jsonRaw) as { schema?: string; edgeComparisons?: unknown[] };
  if (!csv.includes("'=Formula Edge") || !csv.includes('"closeGreen,gapUp"') || parsed.schema !== "luxalgo-intel-snapshot-v1" || parsed.edgeComparisons?.length !== MAX_EDGE_COMPARISONS) {
    throw new Error(`Unexpected CSV/JSON export output`);
  }
  return `cap=${MAX_EDGE_COMPARISONS} drift=12.0pp csvGuard=ok jsonSchema=v1`;
}

export async function runWhaleUXCheck(): Promise<string> {
  const events = [
    { id: "e1", ts: 1, underlying: "NVDA", contract: "NVDA270101C00190000", kind: "sweep", side: "buy", premium: 600000, size: 400, score: { total: 72 } },
    { id: "e2", ts: 2, underlying: "NVDA", contract: "NVDA270101P00180000", kind: "block", side: "buy", premium: 300000, size: 1200, right: "P", score: { total: 88 } },
    { id: "e3", ts: 3, underlying: "NVDA", contract: "NVDA270115C00200000", kind: "sweep", side: "sell", premium: 40000, size: 100, right: "call", score: { total: 65 } },
  ];
  const counts = countWhaleByRight(events);
  const cp = summarizeWhaleCallPut(events);
  const callsOnly = filterAndSortWhaleEvents(events, { right: "call", minPremium: 100000, sort: "premium" });
  const byScore = filterAndSortWhaleEvents(events, { right: "all", minPremium: 0, sort: "score" });
  const bySize = filterAndSortWhaleEvents(events, { right: "all", minPremium: 0, sort: "size" });
  const infCp = summarizeWhaleCallPut([events[0]]);
  if (
    resolveOptionRight(events[0]) !== "C" ||
    counts.all !== 3 || counts.call !== 2 || counts.put !== 1 ||
    cp.callPutRatio === null || Math.abs(cp.callPutRatio - 640000 / 300000) > 1e-6 ||
    callsOnly.length !== 1 || callsOnly[0].id !== "e1" ||
    byScore[0].id !== "e2" || bySize[0].id !== "e2" ||
    !infCp.ratioInfinite || infCp.callPutRatio !== null ||
    formatMinNotionalLabel(1000000) !== "$1M" || formatMinNotionalLabel(250000) !== "$250K"
  ) {
    throw new Error(`Unexpected WhaleUX result: ${JSON.stringify({ counts, cp, callsOnly, byScore, bySize, infCp })}`);
  }
  return `counts=3(2C/1P) cp=${cp.callPutRatio.toFixed(2)} min100K=${callsOnly.length}C topScore=e2 infOk=true`;
}

export async function runNetFlowUXCheck(): Promise<string> {
  const sample = [
    { underlying: "tsla", events: 145, callBuyPremium: 9057377, callSellPremium: 14942298, putBuyPremium: 26333970, putSellPremium: 9313303, netPremium: -22905588, callNet: -5884921, putNet: 17020667 },
    { underlying: "NVDA", events: 210, callBuyPremium: 8000000, callSellPremium: 2000000, putBuyPremium: 1500000, putSellPremium: 500000 }, // omit derived fields -> verify fallback
    { underlying: "QQQ", events: 40, callBuyPremium: 1000000, callSellPremium: 1000000, putBuyPremium: 500000, putSellPremium: 500000, netPremium: 0, callNet: 0, putNet: 0 },
    { underlying: "   ", events: 99, callBuyPremium: Number.NaN },
  ];
  const byAbs = sortWhaleNetFlow(sample, "absNet");
  const byBull = sortWhaleNetFlow(sample, "netDesc");
  const byBear = sortWhaleNetFlow(sample, "netAsc");
  const byEv = sortWhaleNetFlow(sample, "events");
  const totals = summarizeWhaleNetFlow(sample);
  if (
    byAbs.length !== 3 ||
    byAbs[0]?.underlying !== "TSLA" ||
    byBull[0]?.underlying !== "NVDA" ||
    byBull[0]?.callNet !== 6000000 ||
    byBull[0]?.putNet !== 1000000 ||
    byBull[0]?.netPremium !== 5000000 ||
    byBear[0]?.underlying !== "TSLA" ||
    byEv[0]?.underlying !== "NVDA" ||
    totals.underlyings !== 3 ||
    totals.events !== 395 ||
    totals.bullishCount !== 1 ||
    totals.bearishCount !== 1 ||
    totals.neutralCount !== 1 ||
    totals.netPremium !== -17905588 ||
    formatCompactSignedUsd(totals.netPremium) !== "-$17.91M" ||
    formatCompactSignedUsd(5000000) !== "+$5.00M" ||
    formatCompactSignedUsd(0) !== "$0" ||
    formatCompactSignedUsd(Number.NaN) !== "—"
  ) {
    throw new Error(`Unexpected NetFlowUX result: ${JSON.stringify({ byAbs: byAbs.map((r) => [r.underlying, r.netPremium]), totals })}`);
  }
  return `rows=3(1B/1R/1F) top=TSLA(${formatCompactSignedUsd(-22905588)}) agg=${formatCompactSignedUsd(totals.netPremium)} fallback=ok`;
}

export async function runTrackersUXCheck(): Promise<string> {
  const sample = {
    congress: [
      { ticker: "NVDA", side: "buy", member: { name: "Nancy Pelosi", party: "D", state: "CA" }, assetDescription: "Call options" },
      { ticker: "AAPL", side: "sell", member: { name: "John Doe", party: "R", state: "TX" }, assetDescription: "Common stock" },
    ],
    insiders: [
      { ticker: "NVDA", issuerName: "NVIDIA Corp", code: "P", insider: { name: "Jensen Huang", title: "CEO" } },
    ],
    contracts: [
      { agency: "DoD", description: "AI compute cluster", recipient: { name: "Palantir", tickers: ["PLTR", "NVDA"] } },
    ],
    fed: [
      { type: "speech", title: "Inflation outlook and rates", speaker: "Chair Powell", date: "2026-12-20" },
    ],
  };
  const all = filterTrackers(sample);
  const nvda = filterTrackers(sample, { query: "nvda" });
  const pelosi = filterTrackers(sample, { query: "pelosi buy" });
  const onlyContracts = filterTrackers(sample, { query: "nvda", source: "contracts" });
  if (
    all.counts.all !== 5 ||
    nvda.counts.all !== 3 ||
    nvda.counts.congress !== 1 ||
    nvda.counts.insiders !== 1 ||
    nvda.counts.contracts !== 1 ||
    nvda.counts.fed !== 0 ||
    pelosi.counts.all !== 1 ||
    onlyContracts.totalVisible !== 1 ||
    onlyContracts.congress.length !== 0
  ) {
    throw new Error(`Unexpected TrackersUX result: ${JSON.stringify({ all: all.counts, nvda: nvda.counts, pelosi: pelosi.counts, onlyContracts: onlyContracts.totalVisible })}`);
  }
  return `all=5 nvda=3(1C/1I/1K/0F) multiToken=1 scoped=1`;
}

export async function runWatchlistFilterUXCheck(): Promise<string> {
  const sample = [
    { symbol: "BTCUSDT", assetClass: "crypto", price: 95000, change24hPct: 2.5, low: 90000, high: 100000 },
    { symbol: "FX:EURUSD", assetClass: "forex", price: 1.07, change24hPct: -0.4, low: 1.06, high: 1.08, pinned: true },
    { symbol: "OANDA:XAUUSD", assetClass: "commodity", price: 2700, change24hPct: 1.2, low: 2680, high: 2700 },
    { symbol: "NASDAQ:NVDA", assetClass: "equity", price: 140, change24hPct: null, low: 138, high: 142 },
    { symbol: "ETHUSDT", assetClass: "crypto", price: 3200, change24hPct: -3.1, low: 3100, high: 3300 },
  ];
  const counts = countWatchlistByCategory(sample);
  const gainers = filterAndSortWatchlist(sample, "all", "gainers");
  const losers = filterAndSortWatchlist(sample, "all", "losers");
  const def = filterAndSortWatchlist(sample, "all", "default");
  const cryptoOnly = filterAndSortWatchlist(sample, "crypto", "gainers");
  if (
    classifyWatchlistCategory({ symbol: "OANDA:XAUUSD" }) !== "metals" ||
    classifyWatchlistCategory({ symbol: "BTCUSDT" }) !== "crypto" ||
    classifyWatchlistCategory({ symbol: "FX:EURUSD" }) !== "fx" ||
    counts.all !== 5 ||
    counts.crypto !== 2 ||
    counts.fx !== 1 ||
    counts.metals !== 1 ||
    counts.us !== 1 ||
    gainers[0]!.symbol !== "BTCUSDT" ||
    gainers[gainers.length - 1]!.symbol !== "NASDAQ:NVDA" ||
    losers[0]!.symbol !== "ETHUSDT" ||
    def[0]!.symbol !== "FX:EURUSD" ||
    cryptoOnly.length !== 2 ||
    computeRangePositionPct(95000, 90000, 100000) !== 50 ||
    computeRangePositionPct(2700, 2680, 2700) !== 100 ||
    computeRangePositionPct(10, 20, 20) !== null
  ) {
    throw new Error(`Unexpected WatchlistFilterUX result: ${JSON.stringify({ counts, gainers, losers, def })}`);
  }
  return `all=5(2C/1FX/1M/1US) top=BTCUSDT(+2.5%) low=ETHUSDT(-3.1%) rng=50%/100%`;
}

export async function runEntityDivUXCheck(): Promise<string> {
  const bull = evaluateEntityDivergence({
    symbol: "NASDAQ:NVDA",
    whaleNetFlow: [{ underlying: "NVDA", netPremium: 1_500_000 }],
    tvRating: "STRONG_BUY",
    congress: [{ side: "Purchase" }],
    insiders: [{ code: "P" }],
  });
  const div = evaluateEntityDivergence({
    symbol: "TSLA",
    whaleNetFlow: [{ underlying: "TSLA", netPremium: -2_000_000 }],
    tvRating: "BUY",
    congress: [{ side: "Sale" }],
    insiders: [{ code: "S" }],
  });
  const mixed = evaluateEntityDivergence({
    whaleNetFlow: [{ underlying: "SPY", netPremium: 0 }],
    tvRating: "BUY",
    congress: [],
    insiders: [],
  });
  const low = evaluateEntityDivergence({ tvRating: "BUY" });
  if (
    bull.verdict !== "aligned_bull" ||
    bull.bullSources !== 3 ||
    bull.govBuyCount !== 2 ||
    div.verdict !== "divergent" ||
    div.bullSources !== 1 ||
    div.bearSources !== 2 ||
    mixed.verdict !== "mixed" ||
    low.verdict !== "insufficient"
  ) {
    throw new Error(`Unexpected EntityDivUX result: ${JSON.stringify({ bull, div, mixed, low })}`);
  }
  return `bull=3/3 div=1B/2S mixed=ok low=ok`;
}

export async function runTrackerAgeUXCheck(): Promise<string> {
  const nowMs = Date.parse("2026-12-26T12:00:00Z");
  const sum = summarizeTrackerRecency({
    congress: [
      { filedAt: "2026-12-25T12:00:00Z", transactedAt: "2026-12-20T12:00:00Z" }, // fresh 1d, lag 5d
      { filedAt: "2026-12-10T12:00:00Z", transactedAt: "2026-11-25T12:00:00Z" }, // aged 16d, lag 15d
    ],
    insiders: [
      { filedAt: "2026-12-22T12:00:00Z" }, // recent 4d
      { filedAt: "invalid-date" },         // unknown
    ],
    nowMs,
  });
  const fresh = evaluateRecency("2026-12-25T12:00:00Z", nowMs);
  const badLag = computeDisclosureLagDays("2026-12-01", "2026-12-05");
  if (
    sum.freshCount !== 1 ||
    sum.recentCount !== 1 ||
    sum.agedCount !== 1 ||
    sum.unknownCount !== 1 ||
    sum.lagSampleCount !== 2 ||
    Math.abs((sum.avgDisclosureLagDays ?? 0) - 10) > 1e-6 ||
    Math.abs((sum.maxDisclosureLagDays ?? 0) - 15) > 1e-6 ||
    fresh.tier !== "fresh" ||
    formatAgeBadge(fresh.ageDays) !== "1d" ||
    badLag !== null
  ) {
    throw new Error(`Unexpected TrackerAgeUX: ${JSON.stringify(sum)}`);
  }
  return `fresh=1 recent=1 aged=1 avgLag=10d maxLag=15d`;
}

export async function runWhaleExpUXCheck(): Promise<string> {
  const nowMs = Date.parse("2026-12-26T12:00:00Z");
  const sum = clusterWhaleExpiries(
    [
      { expiry: "2026-12-29", right: "call", premium: 300_000 }, // 3d -> 0-7d
      { expiry: "2026-12-31", contract: "SPY261231P00580000", premium: 100_000 }, // 5d -> 0-7d (OCC fallback)
      { expiry: "2027-01-15", right: "put", premium: 500_000 }, // 20d -> 8-30d
      { expiry: "2027-03-19", right: "call", premium: 200_000 }, // 83d -> 31d+
      { expiry: "2026-12-01", right: "call", premium: 999_000 }, // expired -> unknown
      { expiry: "invalid", right: "put", premium: 50_000 }, // invalid -> unknown
    ],
    nowMs,
  );
  if (
    sum.totalEvents !== 4 ||
    sum.unknownCount !== 2 ||
    sum.dominantBucket !== "8-30d" ||
    sum.nearTermSkew !== "call" ||
    Math.abs(sum.totalPremiumUsd - 1_100_000) > 1e-6 ||
    sum.buckets[0]?.eventCount !== 2 ||
    sum.buckets[1]?.skew !== "put" ||
    sum.buckets[2]?.totalPremiumUsd !== 200_000 ||
    formatPremiumCompact(1_100_000) !== "$1.10M" ||
    formatPremiumCompact(300_000) !== "$300K"
  ) {
    throw new Error(`Unexpected WhaleExpUX: ${JSON.stringify(sum)}`);
  }
  return `0-7d=$400K(call) 8-30d=$500K(put,dom) 31d+=$200K unknown=2`;
}

export async function runInsiderClusUXCheck(): Promise<string> {
  const sum = summarizeInsiderClusters([
    { ticker: "nvda", code: "P", shares: 1000, pricePerShare: 120, filedAt: "2026-12-24", insider: { name: "Alice Chen" } },
    { ticker: "NASDAQ:NVDA", code: "P", shares: 1500, pricePerShare: 120, filedAt: "2026-12-25", insider: { name: "Bob Patel" } },
    { ticker: "AAPL", code: "P", shares: 500, pricePerShare: 200, filedAt: "2026-12-23", insider: { name: "Tim Cook" } },
    { ticker: "AAPL", code: "P", shares: 250, pricePerShare: 200, filedAt: "2026-12-24", insider: { name: "  tim  cook " } },
    { ticker: "TSLA", code: "S", shares: 400, pricePerShare: 250, filedAt: "2026-12-22", insider: { name: "Jane Doe" } },
    { ticker: "  ", code: "P", shares: Number.NaN, pricePerShare: 10, filedAt: "2026-12-21", insider: { name: "Ghost" } },
  ]);
  const nvda = sum.rows[0];
  const aapl = sum.rows.find((r) => r.ticker === "AAPL");
  const tsla = sum.rows.find((r) => r.ticker === "TSLA");
  if (
    sum.clusterBuyCount !== 1 ||
    sum.skippedTickers !== 1 ||
    nvda?.ticker !== "NVDA" ||
    !nvda.isClusterBuy ||
    nvda.distinctBuyers !== 2 ||
    nvda.totalBuyUsd !== 300_000 ||
    nvda.latestFiledAt !== "2026-12-25" ||
    aapl?.distinctBuyers !== 1 ||
    aapl.isClusterBuy ||
    tsla?.distinctSellers !== 1 ||
    tsla.netUsd !== -100_000 ||
    formatClusterUsdCompact(300_000) !== "$300K" ||
    formatClusterUsdCompact(-100_000) !== "-$100K"
  ) {
    throw new Error(`Unexpected InsiderClusUX: ${JSON.stringify(sum)}`);
  }
  return `clusters=1 top=NVDA(2b,$300K) dedupe=AAPL(1b) sell=TSLA(-$100K) skipped=1`;
}

export async function runCongSkewUXCheck(): Promise<string> {
  const skewed = summarizeCongressSkew([
    { side: "buy", member: { party: "D" } },
    { side: "Purchase", member: { party: "Republican" } },
    { side: "buy", member: { party: "D" } },
    { side: "sale", member: { party: "I" } },
    { side: "exchange", member: { party: null } },
  ]);
  const balanced = summarizeCongressSkew([
    { side: "buy", member: { party: "D" } },
    { side: "sell", member: { party: "R" } },
  ]);
  const empty = summarizeCongressSkew([]);
  const d = skewed.parties.find((p) => p.party === "D");
  const r = skewed.parties.find((p) => p.party === "R");
  if (
    skewed.total !== 5 ||
    skewed.buyCount !== 3 ||
    skewed.sellCount !== 1 ||
    skewed.otherSideCount !== 1 ||
    skewed.bias !== "buy" ||
    !skewed.isBipartisanBuy ||
    d?.count !== 2 ||
    r?.count !== 1 ||
    balanced.bias !== "balanced" ||
    balanced.isBipartisanBuy ||
    empty.bias !== "none" ||
    empty.parties.length !== 0
  ) {
    throw new Error(`Unexpected CongSkewUX: skewed=${JSON.stringify(skewed)} bal=${JSON.stringify(balanced)} empty=${JSON.stringify(empty)}`);
  }
  return `skew=buy(3B/1S,bipartisan=ok,D=2,R=1,I=1,U=1) bal=ok empty=none`;
}
