/**
 * Chart & Terminal PineTS UX audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 70, Cycle 409): 19 pure client-helper checks covering Chart overlays/alerts/exposure,
 * Recent symbols, and PineTS Library/Compare/Complexity/Templates/Latency/Delta/Dirty/Fresh/
 * Open/Health/Calmar/Regime/Recovery/Clustering/Streak helpers.
 */
import { join } from "node:path";
import {
  MAX_PINE_SNAPSHOTS,
  computePineSnapshotDelta,
  parseStoredPineSnapshots,
  removePineSnapshot,
  upsertPineSnapshot,
  type PineRunSnapshot,
} from "../../apps/terminal/web/src/pineCompare.js";
import {
  analyzePineComplexity,
  formatByteSize,
  PINE_HEAVY_BYTES_THRESHOLD,
} from "../../apps/terminal/web/src/pineComplexity.js";
import {
  getPineTemplateById,
  needsTemplateOverwriteConfirm,
  PINE_STARTER_TEMPLATES,
} from "../../apps/terminal/web/src/pineTemplates.js";
import {
  appendPineLatencySample,
  formatLatencyMs,
  parseStoredPineLatency,
  summarizePineLatency,
  type PineLatencySample,
} from "../../apps/terminal/web/src/pineLatencyHistory.js";
import {
  computePineCompareDelta,
  formatDeltaPf,
  formatDeltaPp,
  formatDeltaUsd,
} from "../../apps/terminal/web/src/pineCompareDelta.js";
import { computeChartExposureBanner } from "../../apps/terminal/web/src/chartExposureBanner.js";
import { computePineDirtyState, formatPineDirtyDelta } from "../../apps/terminal/web/src/pineDirtyGuard.js";
import {
  evaluatePineSignalFreshness,
  formatSignalAge,
} from "../../apps/terminal/web/src/pineSignalFreshness.js";
import { auditPineOpenTrades } from "../../apps/terminal/web/src/pineOpenTradeAudit.js";
import { evaluatePineDiagHealth } from "../../apps/terminal/web/src/pineDiagHealth.js";
import { computePineRecoveryTime } from "../../apps/terminal/web/src/pineRecoveryTime.js";
import { computePineTradeClustering } from "../../apps/terminal/web/src/pineTradeClustering.js";
import { computePineWinLossStreak } from "../../apps/terminal/web/src/pineWinLossStreak.js";
import { computePineCalmar, formatCalmarValue } from "../../apps/terminal/web/src/pineCalmarPill.js";
import {
  computePineRegimeDensity,
  formatRegimePct,
  formatTradesPer100,
} from "../../apps/terminal/web/src/pineRegimeDensity.js";
import {
  buildChartPositionLines,
  formatPositionHudSummary,
} from "../../apps/terminal/web/src/positionLines.js";
import {
  computeDistanceToPricePct,
  formatDistancePct,
  summarizeChartAlerts,
} from "../../apps/terminal/web/src/chartAlertsHelper.js";
import {
  MAX_CUSTOM_PINE_SCRIPTS,
  MAX_PINE_SCRIPT_BYTES,
  deleteCustomPineScript,
  parseStoredPineLibrary,
  renameCustomPineScript,
  slugifyPineId,
  upsertCustomPineScript,
} from "../../apps/terminal/web/src/pineLibrary.js";
import {
  DEFAULT_RECENT_SYMBOLS,
  inferFeedMode,
  parseStoredRecentSymbols,
  pushRecentSymbol,
  shortSymbolLabel,
  togglePinRecentSymbol,
} from "../../apps/terminal/web/src/recentSymbols.js";

export async function runChartUXCheck(): Promise<string> {
  const samplePositions = [
    { symbol: "EURUSD", quantity: 10000, marketValue: 10750, averageEntryPrice: 1.07093, currentPrice: 1.075, unrealizedPnl: 40.7, unrealizedPnlPct: 0.38 },
    { symbol: "FX:EURUSD", quantity: 1e-7, marketValue: 0, averageEntryPrice: 1.07, currentPrice: 1.07, unrealizedPnl: 0, unrealizedPnlPct: 0 }, // dust
    { symbol: "BTCUSDT", quantity: -0.1, marketValue: -5000, averageEntryPrice: 50000, currentPrice: 49500, unrealizedPnl: 50, unrealizedPnlPct: 1.0 },
  ];
  const sampleOrders = [
    { id: "o-tp", clientOrderId: "sig-1:tp", symbol: "EURUSD", side: "sell" as const, type: "limit" as const, status: "new", limitPrice: 1.08125, filledQuantity: 0 },
    { id: "o-sl", clientOrderId: "sig-1:sl", symbol: "EURUSD", side: "sell" as const, type: "stop" as const, status: "new", stopPrice: 1.0645, filledQuantity: 0 },
    { id: "o-lim", clientOrderId: "manual-limit", symbol: "FX:EURUSD", side: "buy" as const, type: "limit" as const, status: "new", limitPrice: 1.06801, filledQuantity: 0 },
    { id: "o-done", clientOrderId: "old:tp", symbol: "EURUSD", side: "sell" as const, type: "limit" as const, status: "filled", limitPrice: 1.09, filledQuantity: 100 },
  ];
  const lines = buildChartPositionLines(samplePositions, sampleOrders, "FX:EURUSD");
  const entry = lines.find((l) => l.kind === "entry");
  const tp = lines.find((l) => l.kind === "tp");
  const sl = lines.find((l) => l.kind === "sl");
  const lim = lines.find((l) => l.kind === "limit");
  if (
    lines.length !== 4 ||
    !entry || entry.lineStyle !== "solid" || !entry.title.includes("1.07093") ||
    !tp || tp.lineStyle !== "dashed" || tp.color !== "#10b981" || !tp.title.includes("1.08125") ||
    !sl || sl.lineStyle !== "dashed" || sl.color !== "#f43f5e" || !sl.title.includes("1.06450") ||
    !lim || lim.color !== "#38bdf8" || !lim.title.startsWith("LIMIT")
  ) {
    throw new Error(`Unexpected chart position lines: ${JSON.stringify(lines)}`);
  }
  const hud = formatPositionHudSummary(samplePositions, "FX:EURUSD");
  if (!hud || !hud.isLong || hud.formattedEntry !== "1.07093" || hud.formattedPnl !== "+$40.70" || hud.count !== 1) {
    throw new Error(`Unexpected position HUD summary: ${JSON.stringify(hud)}`);
  }
  return "prefixMatch=FX:EURUSD fx5dp=1.07093 dustDropped=ok tp=emerald sl=rose limit=cyan closedExcluded=ok";
}

export async function runRecentUXCheck(): Promise<string> {
  const seed = parseStoredRecentSymbols("{bad-json");
  if (seed.length !== DEFAULT_RECENT_SYMBOLS.length) {
    throw new Error(`Expected fallback defaults on corrupt storage: ${JSON.stringify(seed)}`);
  }
  let list = pushRecentSymbol(seed, { symbol: "SET:PTT", feedMode: "tradingview" });
  list = togglePinRecentSymbol(list, "OANDA:XAUUSD");
  list = pushRecentSymbol(list, { symbol: "SOLUSDT", feedMode: "crypto-live" });
  list = pushRecentSymbol(list, { symbol: "AAPL", feedMode: "tradingview" });
  list = pushRecentSymbol(list, { symbol: "ETHUSDT", feedMode: "crypto-live" });
  if (
    list.length !== 6 ||
    list[0]?.symbol !== "OANDA:XAUUSD" ||
    !list[0]?.pinned ||
    shortSymbolLabel("FX:EURUSD") !== "EURUSD" ||
    inferFeedMode("BTCUSDT") !== "crypto-live" ||
    inferFeedMode("SET:PTT") !== "tradingview"
  ) {
    throw new Error(`Unexpected recent symbols state: ${JSON.stringify(list)}`);
  }
  const roundTrip = parseStoredRecentSymbols(JSON.stringify(list));
  if (roundTrip.length !== 6 || !roundTrip[0]?.pinned || roundTrip[0].symbol !== "OANDA:XAUUSD") {
    throw new Error(`Unexpected recent symbols round-trip: ${JSON.stringify(roundTrip)}`);
  }
  return `cap=6 pinnedFirst=OANDA:XAUUSD corruptFallback=ok short=EURUSD feedInfer=ok`;
}

export async function runPineLibUXCheck(): Promise<string> {
  const emptyErr = upsertCustomPineScript([], { name: "   ", source: "plot(close)" });
  const srcErr = upsertCustomPineScript([], { name: "Valid", source: "   " });
  const bigErr = upsertCustomPineScript([], {
    name: "Huge",
    source: "x".repeat(MAX_PINE_SCRIPT_BYTES + 10),
  });
  if (
    emptyErr.ok || emptyErr.reason !== "empty_name" ||
    srcErr.ok || srcErr.reason !== "empty_source" ||
    bigErr.ok || bigErr.reason !== "too_large"
  ) {
    throw new Error(`Expected validation errors, got ${JSON.stringify({ emptyErr, srcErr, bigErr })}`);
  }
  const created1 = upsertCustomPineScript([], {
    name: "My SMC Scalp!",
    source: "//@version=6\nindicator('SMC')\nplot(close)",
    now: 1000,
  });
  if (!created1.ok || created1.saved.id !== slugifyPineId("My SMC Scalp!")) {
    throw new Error(`Unexpected create1: ${JSON.stringify(created1)}`);
  }
  const created2 = upsertCustomPineScript(created1.scripts, {
    name: "EMA Pullback",
    source: "plot(ta.ema(close, 21))",
    now: 2000,
  });
  if (!created2.ok || created2.scripts.length !== 2) {
    throw new Error(`Unexpected create2: ${JSON.stringify(created2)}`);
  }
  // Updating existing by case-insensitive name must deduplicate in place
  const updated1 = upsertCustomPineScript(created2.scripts, {
    name: "my smc scalp!",
    source: "plot(hl2)",
    now: 3000,
  });
  if (!updated1.ok || updated1.scripts.length !== 2 || updated1.saved.source !== "plot(hl2)") {
    throw new Error(`Expected in-place dedupe update, got ${JSON.stringify(updated1)}`);
  }
  const dupRename = renameCustomPineScript(updated1.scripts, created2.saved.id, "MY SMC SCALP!");
  if (dupRename.ok || dupRename.reason !== "duplicate_name") {
    throw new Error(`Expected duplicate_name rejection, got ${JSON.stringify(dupRename)}`);
  }
  const renamed = renameCustomPineScript(updated1.scripts, created2.saved.id, "EMA 21 Scalp", 4000);
  if (!renamed.ok || renamed.updated.name !== "EMA 21 Scalp") {
    throw new Error(`Expected rename success, got ${JSON.stringify(renamed)}`);
  }
  const parsed = parseStoredPineLibrary(JSON.stringify(renamed.scripts));
  const corrupt = parseStoredPineLibrary("{bad-json");
  if (parsed.length !== 2 || parsed[0]?.name !== "EMA 21 Scalp" || corrupt.length !== 0) {
    throw new Error(`Unexpected parseStoredPineLibrary result: ${JSON.stringify({ parsed, corrupt })}`);
  }
  let full = renamed.scripts;
  for (let i = full.length; i < MAX_CUSTOM_PINE_SCRIPTS; i++) {
    const add = upsertCustomPineScript(full, { name: `Script ${i}`, source: "plot(close)", now: 5000 + i });
    if (!add.ok) throw new Error(`Unexpected cap error at ${i}`);
    full = add.scripts;
  }
  const overflow = upsertCustomPineScript(full, { name: "One Too Many", source: "plot(close)" });
  if (overflow.ok || overflow.reason !== "limit_reached") {
    throw new Error(`Expected limit_reached at cap=${MAX_CUSTOM_PINE_SCRIPTS}, got ${JSON.stringify(overflow)}`);
  }
  const afterDel = deleteCustomPineScript(renamed.scripts, created1.saved.id);
  if (afterDel.length !== 1 || afterDel[0]?.id !== created2.saved.id) {
    throw new Error(`Unexpected delete result: ${JSON.stringify(afterDel)}`);
  }
  return `cap=${MAX_CUSTOM_PINE_SCRIPTS} slug=${created1.saved.id} dedupe=ok rename=ok bounds=ok corrupt=0`;
}

export async function runChartAlertsUXCheck(): Promise<string> {
  const sample = [
    { id: "a1", symbol: "FX:EURUSD", condition: "above", targetPrice: 1.111, active: true, triggered: false },
    { id: "a2", symbol: "EURUSD", condition: "below", targetPrice: 1.0945, active: true, triggered: false },
    { id: "a3", symbol: "EURUSD", condition: "above", targetPrice: 1.12, active: false, triggered: true },
    { id: "a4", symbol: "EURUSD", condition: "below", targetPrice: 1.05, active: false, triggered: false },
    { id: "a5", symbol: "BTCUSDT", condition: "above", targetPrice: 99000, active: true, triggered: false },
  ];
  const sum = summarizeChartAlerts(sample, "FX:EURUSD", 1.1);
  if (
    sum.total !== 4 ||
    sum.active !== 2 ||
    sum.triggered !== 1 ||
    sum.paused !== 1 ||
    sum.nearestCondition !== "below" ||
    sum.nearestDistancePct === null ||
    Math.abs(sum.nearestDistancePct - (-0.5)) > 1e-4 ||
    computeDistanceToPricePct(0, 1.1) !== null ||
    computeDistanceToPricePct(1.1, Number.NaN) !== null ||
    formatDistancePct(-0.5) !== "-0.50%" ||
    formatDistancePct(12.34) !== "+12.3%"
  ) {
    throw new Error(`Unexpected ChartAlertsUX result: ${JSON.stringify(sum)}`);
  }
  return `eur=${sum.total}(${sum.active}A/${sum.triggered}T/${sum.paused}P) nearest=${sum.nearestCondition}(${formatDistancePct(sum.nearestDistancePct)})`;
}

export async function runPineCompareUXCheck(): Promise<string> {
  const mk = (id: string, strategyName: string, netProfit: number, maxDrawdownPct: number, winRatePct: number | null = 55): PineRunSnapshot => ({
    id,
    at: "2026-12-26T00:00:00.000Z",
    strategyName,
    symbol: "BTCUSDT",
    timeframe: "15m",
    netProfit,
    returnPct: netProfit / 1000,
    profitFactor: 1.8,
    profitFactorInfinite: false,
    maxDrawdownPct,
    closedTrades: 12,
    winRatePct,
  });
  let list: PineRunSnapshot[] = [];
  for (let i = 1; i <= 5; i++) {
    list = upsertPineSnapshot(list, mk(`r${i}`, `Strat ${i}`, i * 250, 2 + i * 0.5));
  }
  const deduped = upsertPineSnapshot(list, mk("r5-dup", "Strat 5", 1250, 4.5));
  const delta = computePineSnapshotDelta(deduped[0]!, deduped[1]!);
  const removed = removePineSnapshot(deduped, deduped[0]!.id);
  const corrupt = parseStoredPineSnapshots("{not-json");
  const badItems = parseStoredPineSnapshots(JSON.stringify([{ id: "bad", netProfit: "x" }, mk("ok1", "EMA", 500, 1.2)]));
  if (
    list.length !== MAX_PINE_SNAPSHOTS ||
    deduped.length !== MAX_PINE_SNAPSHOTS ||
    deduped[0]?.id !== "r5-dup" ||
    delta.netProfitUsd !== 250 ||
    removed.length !== MAX_PINE_SNAPSHOTS - 1 ||
    corrupt.length !== 0 ||
    badItems.length !== 1
  ) {
    throw new Error(`Unexpected PineCompareUX result: ${JSON.stringify({ len: list.length, dedupLen: deduped.length, delta, corruptLen: corrupt.length, badLen: badItems.length })}`);
  }
  return `cap=${MAX_PINE_SNAPSHOTS} dedupe=ok dNet=+$${delta.netProfitUsd} corrupt=0 validFilter=1`;
}

export async function runPineComplexityUXCheck(): Promise<string> {
  const empty = analyzePineComplexity("   \n ");
  const sample = [
    '//@version=5',
    '// request.security("BTC", "1h", close) comment ignored',
    'label.new(bar_index, high, "for while security(")',
    'htf = request.security(syminfo.tickerid, "60", close)',
    'arr = array.new_float(0)',
    'for i = 0 to 10',
    '    while false',
    '        break',
  ].join("\n");
  const light = analyzePineComplexity(sample);
  const heavySrc = `//@version=5\nplot(close)\n// ${"x".repeat(PINE_HEAVY_BYTES_THRESHOLD)}`;
  const heavy = analyzePineComplexity(heavySrc);
  if (
    empty.tier !== "empty" ||
    empty.score !== 0 ||
    light.loops !== 2 ||
    light.securityCalls !== 1 ||
    light.arrayCalls !== 1 ||
    light.heavyMutexActive ||
    !heavy.heavyMutexActive ||
    heavy.tier !== "heavy" ||
    formatByteSize(512) !== "512 B" ||
    formatByteSize(1536) !== "1.5 KB"
  ) {
    throw new Error(
      `Unexpected PineComplexityUX: empty=${JSON.stringify(empty)} light=${JSON.stringify(light)} heavy=${JSON.stringify(heavy)}`,
    );
  }
  return `light=${light.tier}(L=${light.loops},sec=${light.securityCalls},arr=${light.arrayCalls}) heavy=${formatByteSize(heavy.bytes)}(mutex=on)`;
}

export async function runPineTplUXCheck(): Promise<string> {
  const ids = new Set(PINE_STARTER_TEMPLATES.map((tpl) => tpl.id));
  const allV5 = PINE_STARTER_TEMPLATES.every(
    (tpl) => tpl.source.includes("//@version=5") && tpl.source.includes("strategy("),
  );
  const ema = getPineTemplateById("ema_cross");
  const rsi = getPineTemplateById("rsi_mean_rev");
  if (
    ids.size !== 4 ||
    !allV5 ||
    !ema ||
    !rsi ||
    getPineTemplateById("missing") !== null ||
    needsTemplateOverwriteConfirm("", ema.source) ||
    needsTemplateOverwriteConfirm(ema.source, rsi.source) ||
    !needsTemplateOverwriteConfirm("//@version=5\nplot(open) // custom", rsi.source)
  ) {
    throw new Error("Unexpected PineTplUX template or overwrite-guard behavior");
  }
  return `templates=${ids.size} allV5=true overwriteGuard=ok`;
}

export async function runPineLatUXCheck(): Promise<string> {
  let list: PineLatencySample[] = [];
  const sampleDurations = [120, 200, 300, 400, 500, 600, 700, 800, 12800];
  sampleDurations.forEach((ms, i) => {
    list = appendPineLatencySample(list, {
      id: `p-${i}`,
      strategyId: i === 8 ? "smc-v15-6" : "ema-rsi",
      symbol: "XAUUSD",
      timeframe: "15m",
      durationMs: ms,
      bars: 250,
      at: `2026-12-26T10:0${i}:00Z`,
    });
  });
  const afterBad = appendPineLatencySample(list, {
    strategyId: "bad",
    symbol: "XAUUSD",
    timeframe: "15m",
    durationMs: Number.NaN,
    bars: 0,
  });
  const sum = summarizePineLatency(afterBad);
  const parsedBad = parseStoredPineLatency("{not-json");
  const parsedValid = parseStoredPineLatency(JSON.stringify(afterBad));
  if (
    afterBad.length !== 8 ||
    afterBad[0]?.durationMs !== 200 ||
    sum.count !== 8 ||
    sum.slowCount !== 1 ||
    !sum.hasSlowRun ||
    sum.p95Ms !== 12800 ||
    sum.maxMs !== 12800 ||
    Math.abs((sum.avgMs ?? 0) - 2037.5) > 1e-6 ||
    formatLatencyMs(420) !== "420ms" ||
    formatLatencyMs(12800) !== "12.8s" ||
    parsedBad.length !== 0 ||
    parsedValid.length !== 8
  ) {
    throw new Error(`Unexpected PineLatUX: len=${afterBad.length} sum=${JSON.stringify(sum)}`);
  }
  return `cap=8 dropped=120/NaN avg=${formatLatencyMs(sum.avgMs)} p95=${formatLatencyMs(sum.p95Ms)} slow=1`;
}

export async function runPineDeltaUXCheck(): Promise<string> {
  const baseSnap = {
    id: "s1",
    at: "2026-12-26T10:00:00Z",
    strategyName: "ema-rsi",
    symbol: "BTCUSDT",
    timeframe: "15m",
    netProfit: 1000,
    returnPct: 1.0,
    profitFactor: 1.5,
    profitFactorInfinite: false,
    maxDrawdownPct: 4.0,
    closedTrades: 20,
    winRatePct: 50,
  };
  const betterSnap = {
    ...baseSnap,
    id: "s2",
    netProfit: 1800,
    returnPct: 1.8,
    profitFactor: 2.2,
    maxDrawdownPct: 2.5,
    winRatePct: 60,
  };
  const infSnap = { ...baseSnap, id: "s3", netProfit: 1500, profitFactor: null, profitFactorInfinite: true, maxDrawdownPct: 1.0, winRatePct: 100 };
  const better = computePineCompareDelta(betterSnap, baseSnap);
  const worse = computePineCompareDelta(baseSnap, betterSnap);
  const inf = computePineCompareDelta(infSnap, baseSnap);
  const even = computePineCompareDelta(baseSnap, baseSnap);
  if (
    better.verdict !== "better" ||
    worse.verdict !== "worse" ||
    even.verdict !== "even" ||
    !inf.pfImproved ||
    formatDeltaPf(inf) !== "→∞" ||
    formatDeltaUsd(better.netProfitUsd) !== "+$800" ||
    formatDeltaPp(better.winRatePp) !== "+10.0pp" ||
    formatDeltaPp(better.maxDrawdownPp) !== "-1.5pp"
  ) {
    throw new Error(
      `Unexpected PineDeltaUX: better=${JSON.stringify(better)} worse=${JSON.stringify(worse)} inf=${JSON.stringify(inf)}`,
    );
  }
  return `better=+$800/+10.0pp/+0.70/-1.5pp worse=ok infPf=ok even=ok`;
}

export async function runChartExpUXCheck(): Promise<string> {
  const mkPos = (symbol: string, qty: number, entry: number, pnl: number) => ({
    symbol,
    quantity: qty,
    averageEntryPrice: entry,
    currentPrice: entry,
    marketValue: Math.abs(qty) * entry,
    unrealizedPnl: pnl,
    unrealizedPnlPct: 0,
  });
  const fx = computeChartExposureBanner(
    [
      mkPos("FX:EURUSD", 1000, 1.08, 10),
      mkPos("EURUSD", 1000, 1.10, 20),
      mkPos("BTCUSDT", 0.5, 50_000, 100),
    ],
    "EURUSD",
    1.10,
  );
  const hedged = computeChartExposureBanner(
    [mkPos("BTCUSDT", 1, 50_000, 0), mkPos("BINANCE:BTCUSDT", -1, 51_000, 0)],
    "BTCUSDT",
    50_500,
  );
  const empty = computeChartExposureBanner([mkPos("BTCUSDT", 0, 50_000, 0)], "ETHUSDT", 3_000);
  const expectedBe = (1.09 * 1.0004) / 0.9996;
  if (
    !fx ||
    fx.positionCount !== 2 ||
    fx.direction !== "long" ||
    Math.abs(fx.weightedEntry - 1.09) > 1e-9 ||
    fx.breakEvenPrice === null ||
    Math.abs(fx.breakEvenPrice - expectedBe) > 1e-6 ||
    !fx.isAboveBreakEven ||
    fx.formattedEntry !== "1.09000" ||
    fx.totalUnrealizedPnl !== 30 ||
    !hedged ||
    hedged.direction !== "hedged" ||
    hedged.breakEvenPrice !== null ||
    empty !== null
  ) {
    throw new Error(`Unexpected ChartExpUX: fx=${JSON.stringify(fx)} hedged=${JSON.stringify(hedged)}`);
  }
  return `eur=2pos(avg=1.09000,be=${fx.formattedBreakEven},pnl=+$30) hedged=ok empty=null`;
}

export async function runPineDirtyUXCheck(): Promise<string> {
  const clean = computePineDirtyState("a = 1\r\nb = 2", "a = 1\nb = 2");
  const edited = computePineDirtyState("a = 1\nb = 2\nc = 3", "a = 1\nb = 99\nc = 3\nd = 4");
  const reordered = computePineDirtyState("line1\nline2", "line2\nline1");
  const noBase = computePineDirtyState(null, "a = 1");
  if (
    clean.isDirty ||
    clean.changedLines !== 0 ||
    !edited.isDirty ||
    edited.addedLines !== 2 ||
    edited.removedLines !== 1 ||
    formatPineDirtyDelta(edited) !== "+2 / -1" ||
    !reordered.isDirty ||
    !reordered.reorderedOrWhitespaceOnly ||
    formatPineDirtyDelta(reordered) !== "~" ||
    noBase.isDirty
  ) {
    throw new Error(`Unexpected PineDirtyUX: clean=${JSON.stringify(clean)} edited=${JSON.stringify(edited)} reord=${JSON.stringify(reordered)} noBase=${JSON.stringify(noBase)}`);
  }
  return `clean=crlfOk edit=+2/-1 reorder=~ noBase=clean`;
}

export async function runPineFreshUXCheck(): Promise<string> {
  const refSec = 1_766_750_400; // exact unix seconds
  const fresh = evaluatePineSignalFreshness(
    {
      timeframe: "15m",
      latestSignal: { action: "buy", price: 2650, time: refSec - 1800 }, // 2 bars ago (30m)
      trades: [],
    },
    refSec * 1000,
  );
  const aging = evaluatePineSignalFreshness(
    {
      timeframe: "15m",
      latestSignal: null,
      trades: [
        {
          id: 1,
          entryId: "S1",
          entryPrice: 2660,
          entryTime: (refSec - 7200) * 1000, // 8 bars ago (2.0h) in ms
          size: -1,
          status: "open",
        },
      ],
    },
    refSec * 1000,
  );
  const stale = evaluatePineSignalFreshness(
    {
      timeframe: "15m",
      latestSignal: { action: "sell", price: 2640, time: refSec - 86_400 }, // 96 bars ago (1.0d)
      trades: [],
    },
    refSec * 1000,
  );
  const none = evaluatePineSignalFreshness(
    { timeframe: "15m", latestSignal: null, trades: [] },
    refSec * 1000,
  );
  if (
    fresh.tier !== "fresh" ||
    fresh.barsAgo !== 2 ||
    formatSignalAge(fresh.elapsedMs) !== "30m" ||
    aging.tier !== "aging" ||
    aging.action !== "sell" ||
    aging.source !== "trade" ||
    aging.barsAgo !== 8 ||
    stale.tier !== "stale" ||
    stale.barsAgo !== 96 ||
    formatSignalAge(stale.elapsedMs) !== "1.0d" ||
    none.tier !== "none"
  ) {
    throw new Error(
      `Unexpected PineFreshUX: fresh=${JSON.stringify(fresh)} aging=${JSON.stringify(aging)} stale=${JSON.stringify(stale)} none=${JSON.stringify(none)}`,
    );
  }
  return `fresh=2b(30m) aging=8b(trade-fb) stale=96b(1.0d) none=ok`;
}

export async function runPineOpenUXCheck(): Promise<string> {
  const refSec = 1_766_750_400;
  const mixed = auditPineOpenTrades(
    [
      {
        id: 1,
        entryId: "L1",
        entryPrice: 100,
        entryTime: refSec - 7200, // 2h ago
        size: 1,
        status: "open",
      },
      {
        id: 2,
        entryId: "S1",
        entryPrice: 104,
        entryTime: refSec - 3600, // 1h ago
        size: -1,
        status: "open",
      },
      {
        id: 3,
        entryId: "L0",
        entryPrice: 95,
        entryTime: refSec - 14400,
        exitPrice: 98,
        exitTime: refSec - 10800,
        size: 1,
        status: "closed",
      },
    ],
    102, // long +2%, short +1.923% -> avg +1.96%
    refSec * 1000,
  );
  const flat = auditPineOpenTrades([], 102, refSec * 1000);
  if (
    mixed.totalTrades !== 3 ||
    mixed.openCount !== 2 ||
    mixed.closedCount !== 1 ||
    mixed.netOpenBias !== "hedged" ||
    mixed.avgOpenDriftPct === null ||
    Math.abs(mixed.avgOpenDriftPct - 1.9615) > 0.01 ||
    mixed.oldestOpenAgeMs !== 7_200_000 ||
    flat.netOpenBias !== "flat"
  ) {
    throw new Error(`Unexpected PineOpenUX: mixed=${JSON.stringify(mixed)} flat=${JSON.stringify(flat)}`);
  }
  return `open=2(hedged,+1.96%) closed=1 age=2.0h flat=ok`;
}

export async function runPineHealthUXCheck(): Promise<string> {
  const clean = evaluatePineDiagHealth({
    barsEvaluated: 250,
    boxes: [1, 2, 3, 4],
    lines: Array(20).fill(0),
    labels: Array(15).fill(0),
    tables: [1],
    alerts: [1, 2],
    warnings: [],
  });
  const noisy = evaluatePineDiagHealth({
    barsEvaluated: 100,
    alerts: Array(12).fill(0),
    warnings: [],
  });
  const heavy = evaluatePineDiagHealth({
    barsEvaluated: 250,
    lines: Array(310).fill(0),
    warnings: [{ message: "w1" }],
  });
  const warnOnly = evaluatePineDiagHealth({
    barsEvaluated: 250,
    warnings: [{ message: "w1" }],
  });
  const empty = evaluatePineDiagHealth(null);
  if (
    clean.tier !== "clean" ||
    clean.totalDrawObjects !== 40 ||
    noisy.tier !== "warn" ||
    !noisy.isNoisyAlerts ||
    Math.abs(noisy.alertsPer100Bars - 12) > 1e-6 ||
    warnOnly.tier !== "warn" ||
    heavy.tier !== "heavy" ||
    empty.tier !== "clean"
  ) {
    throw new Error(
      `Unexpected PineHealthUX: clean=${JSON.stringify(clean)} noisy=${JSON.stringify(noisy)} heavy=${JSON.stringify(heavy)}`,
    );
  }
  return `clean=40/300(0w) noisy=12/100b(warn) warn1=warn heavy=310/300 empty=ok`;
}

export async function runPineCalmarUXCheck(): Promise<string> {
  const strong = computePineCalmar({ netProfit: 3000, returnPct: 12, maxDrawdown: 1000, maxDrawdownPct: 4, closedTrades: 15 });
  const moderate = computePineCalmar({ netProfit: 1500, returnPct: 6, maxDrawdown: 1200, maxDrawdownPct: 5, closedTrades: 10 });
  const weak = computePineCalmar({ netProfit: 200, returnPct: 2, maxDrawdown: 1000, maxDrawdownPct: 5, closedTrades: 8 });
  const neg = computePineCalmar({ netProfit: -500, returnPct: -5, maxDrawdown: 1000, maxDrawdownPct: 10, closedTrades: 6 });
  const infZeroDd = computePineCalmar({ netProfit: 800, returnPct: 8, maxDrawdown: 0, maxDrawdownPct: 0, closedTrades: 4 });
  const empty = computePineCalmar(null);
  if (
    strong.tier !== "strong" ||
    strong.calmarRatio === null ||
    Math.abs(strong.calmarRatio - 3.0) > 1e-6 ||
    strong.recoveryFactor === null ||
    Math.abs(strong.recoveryFactor - 3.0) > 1e-6 ||
    moderate.tier !== "moderate" ||
    weak.tier !== "weak" ||
    neg.tier !== "negative" ||
    infZeroDd.tier !== "strong" ||
    infZeroDd.calmarIsInfinite !== true ||
    formatCalmarValue(infZeroDd.calmarRatio, infZeroDd.calmarIsInfinite) !== "∞" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineCalmarUX: s=${JSON.stringify(strong)} m=${JSON.stringify(moderate)} w=${JSON.stringify(weak)} n=${JSON.stringify(neg)} inf=${JSON.stringify(infZeroDd)} e=${JSON.stringify(empty)}`,
    );
  }
  return `strong=3.00x mod=1.20x weak=0.40x neg=-0.50x zeroDd=∞ empty=ok`;
}

export async function runPineRegimeUXCheck(): Promise<string> {
  const chop = computePineRegimeDensity({
    bars: [
      { high: 100.2, low: 100.0, close: 100.0 },
      { high: 100.2, low: 100.0, close: 100.0 },
      { high: 99.0, low: 101.0, close: 100.0 }, // invalid: high < low
      { high: Number.NaN, low: 100.0, close: 100.0 }, // invalid: NaN
    ],
    barsEvaluated: 50,
    closedTrades: 5,
    openTrades: 1,
  });
  const volActive = computePineRegimeDensity({
    bars: [
      { high: 103.0, low: 100.0, close: 100.0 },
      { high: 102.0, low: 100.0, close: 100.0 },
    ],
    barsEvaluated: 100,
    closedTrades: 9,
  });
  const balanced = computePineRegimeDensity({
    bars: [{ high: 100.8, low: 100.0, close: 100.0 }],
    barsEvaluated: 100,
    closedTrades: 4,
  });
  const noBars = computePineRegimeDensity({
    bars: [],
    barsEvaluated: 200,
    closedTrades: 6,
  });
  const empty = computePineRegimeDensity(null);
  if (
    chop.tier !== "overactive_chop" ||
    chop.validBars !== 2 ||
    chop.skippedBars !== 2 ||
    formatRegimePct(chop.avgBarRangePct) !== "0.20%" ||
    formatTradesPer100(chop.tradesPer100Bars) !== "12.0" ||
    volActive.tier !== "high_vol_active" ||
    balanced.tier !== "balanced" ||
    noBars.volRegime !== "unknown" ||
    noBars.tier !== "balanced" ||
    noBars.avgBarRangePct !== null ||
    formatRegimePct(noBars.avgBarRangePct) !== "—" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineRegimeUX: chop=${JSON.stringify(chop)} vol=${JSON.stringify(volActive)} bal=${JSON.stringify(balanced)} nb=${JSON.stringify(noBars)} e=${JSON.stringify(empty)}`,
    );
  }
  return `chop=0.20%/12.0t(skip=2) volAct=2.50%/9.0t bal=0.80%/4.0t noBars=ok empty=ok`;
}

export async function runPineRecovUXCheck(): Promise<string> {
  const recovered = computePineRecoveryTime([
    { equity: 1000 },
    { equity: 950 }, // ep1 len 1
    { equity: 970 }, // ep1 len 2
    { equity: 1020 }, // recovered ep1
    { equity: 990 }, // ep2 len 1
    { equity: 1050 }, // recovered ep2
  ]);
  const stillUnderwater = computePineRecoveryTime([
    { equity: 1000 },
    { equity: 980 },
    { equity: 960 },
  ]);
  const atHigh = computePineRecoveryTime([
    { equity: 1000 },
    { equity: 1010 },
    { equity: 1030 },
  ]);
  const empty = computePineRecoveryTime([{ equity: 1000 }]);
  if (
    recovered.episodeCount !== 2 ||
    recovered.recoveredEpisodes !== 2 ||
    recovered.maxUnderwaterTrades !== 2 ||
    Math.abs((recovered.avgRecoveryTrades ?? 0) - 1.5) > 1e-6 ||
    Math.abs(recovered.underwaterPct - 60) > 1e-6 ||
    recovered.tier !== "moderate" ||
    stillUnderwater.tier !== "recovering" ||
    stillUnderwater.currentUnderwaterTrades !== 2 ||
    atHigh.tier !== "at_high" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineRecovUX: rec=${JSON.stringify(recovered)} uw=${JSON.stringify(stillUnderwater)} hi=${JSON.stringify(atHigh)} e=${JSON.stringify(empty)}`,
    );
  }
  return `ep=2 max=2t avg=1.5t uw=60% recov=ok atHigh=ok empty=ok`;
}

export async function runPineClusterUXCheck(): Promise<string> {
  const base = 1_700_000_000;
  const tf = 900; // 15m in seconds
  const over = computePineTradeClustering({
    timeframe: "15m",
    trades: [
      { entryTime: base + 0 * tf, status: "closed", profit: -10 },
      { entryTime: base + 2 * tf, status: "closed", profit: -5 }, // gap 2
      { entryTime: base + 3 * tf, status: "closed", profit: 20 }, // gap 1
      { entryTime: base + 5 * tf, status: "closed", profit: -12 }, // gap 2 => run=4
      { entryTime: base + 25 * tf, status: "closed", profit: 40 }, // steady
    ],
  });
  const steady = computePineTradeClustering({
    timeframe: "15m",
    trades: [
      { entryTime: base + 0 * tf, status: "closed", profit: 15 },
      { entryTime: base + 12 * tf, status: "closed", profit: 10 },
      { entryTime: base + 24 * tf, status: "closed", profit: -5 },
    ],
  });
  const empty = computePineTradeClustering({ timeframe: "15m", trades: [{ entryTime: base }] });
  if (
    over.tier !== "overtrading" ||
    over.burstTrades !== 4 ||
    over.maxBurstRun !== 4 ||
    Math.abs(over.burstSharePct - 80) > 1e-6 ||
    over.burstWinRatePct !== 25 ||
    over.steadyWinRatePct !== 100 ||
    steady.tier !== "steady" ||
    steady.burstTrades !== 0 ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineClusterUX: over=${JSON.stringify(over)} steady=${JSON.stringify(steady)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `over=4/5(run=4,WR=25%/100%) steady=ok empty=ok`;
}

export async function runPineStreakUXCheck(): Promise<string> {
  const tilt = computePineWinLossStreak([
    { status: "closed", profit: 10, exitTime: 100 },
    { status: "closed", profit: 15, exitTime: 200 },
    { status: "closed", profit: -5, exitTime: 300 },
    { status: "closed", profit: -8, exitTime: 400 },
    { status: "closed", profit: -6, exitTime: 500 },
    { status: "closed", profit: 20, exitTime: 600 }, // rebound win after L3
    { status: "open", profit: -999, exitTime: 700 }, // open ignored
    { status: "closed", profit: -4, exitTime: 800 },
    { status: "closed", profit: -3, exitTime: 900 },
    { status: "closed", profit: -2, exitTime: 1000 }, // current 3L => loss_tilt
  ]);
  const hot = computePineWinLossStreak([
    { status: "closed", profit: 5, exitTime: 10 },
    { status: "closed", profit: 8, exitTime: 20 },
    { status: "closed", profit: 12, exitTime: 30 },
    { status: "closed", profit: 6, exitTime: 40 },
  ]);
  const flat = computePineWinLossStreak([
    { status: "closed", profit: 0, exitTime: 10 },
    { status: "closed", profit: 5, exitTime: 20 },
  ]);
  const empty = computePineWinLossStreak([]);
  if (
    tilt.tier !== "loss_tilt" ||
    tilt.totalClosed !== 9 ||
    tilt.maxWinStreak !== 2 ||
    tilt.maxLossStreak !== 3 ||
    tilt.currentKind !== "loss" ||
    tilt.currentCount !== 3 ||
    tilt.reboundSamples !== 5 ||
    tilt.reboundWins !== 1 ||
    tilt.reboundWinRatePct === null ||
    Math.abs(tilt.reboundWinRatePct - 20) > 1e-6 ||
    hot.tier !== "hot_run" ||
    hot.maxWinStreak !== 4 ||
    flat.tier !== "balanced" ||
    flat.flats !== 1 ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineStreakUX: tilt=${JSON.stringify(tilt)} hot=${JSON.stringify(hot)} flat=${JSON.stringify(flat)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `tilt=2W/3L(now=3L,reb=20%) hot=4W flat=ok empty=ok`;
}
