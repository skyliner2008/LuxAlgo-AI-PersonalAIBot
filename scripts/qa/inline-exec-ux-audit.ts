/**
 * Extracted execution/MTF inline UX audit checks (Wave 73, Cycle 426).
 */
import { computeOrderMixAudit } from "../../apps/terminal/web/src/orderMixAudit.js";
import { auditExecutionBrackets } from "../../apps/terminal/web/src/execBracketAudit.js";
import { computeExecFillQuality, formatSlippageBps } from "../../apps/terminal/web/src/execFillQuality.js";
import { computeOpenOrderGaps, formatRestingAge } from "../../apps/terminal/web/src/execOpenOrderGap.js";
import { computeExecPositionAges } from "../../apps/terminal/web/src/execPositionAge.js";
import { computeExecSideFillRatio } from "../../apps/terminal/web/src/execSideFillRatio.js";
import { computeExecPartialFillAudit } from "../../apps/terminal/web/src/execPartialFillAudit.js";
import { classifyMtfTrend, computeAtrOrderPreview, summarizeMtfConfluence } from "../../apps/terminal/web/src/mtfAnalysis.js";
import { classifyWorkingOrderKind, countOrdersByKind, filterWorkingOrders, groupOrdersBySymbol, summarizeOrderNotional } from "../../apps/terminal/web/src/ordersFilter.js";

export async function runMtfUXCheck(): Promise<string> {
  const mkBars = (start: number, step: number, count: number) =>
    Array.from({ length: count }, (_, i) => {
      const c = start + step * i;
      return { time: 1_700_000_000_000 + i * 900_000, open: c - step * 0.4, high: c + Math.abs(step) * 0.6 + 0.5, low: c - Math.abs(step) * 0.6 - 0.5, close: c, volume: 100 };
    });
  const bull15m = classifyMtfTrend("15m", mkBars(100, 1.2, 60));
  const bull1h = classifyMtfTrend("1h", mkBars(100, 1.0, 60));
  const bull4h = classifyMtfTrend("4h", mkBars(100, 0.8, 60));
  const flat1d = classifyMtfTrend("1d", mkBars(100, 0, 15));
  if (
    bull15m.direction !== "bull" ||
    bull1h.direction !== "bull" ||
    bull4h.direction !== "bull" ||
    flat1d.direction !== "neutral"
  ) {
    throw new Error(`Unexpected MTF directions: ${JSON.stringify([bull15m, bull1h, bull4h, flat1d])}`);
  }
  if (summarizeMtfConfluence([bull15m, bull1h, bull4h, flat1d]) !== "bull") {
    throw new Error("Expected 3-of-4 BULL HTF confluence");
  }
  const bearBars = mkBars(200, -1.0, 60);
  const bear1d = classifyMtfTrend("1d", bearBars);
  if (bear1d.direction !== "bear" || summarizeMtfConfluence([bull15m, bull1h, bull4h, bear1d]) !== "neutral") {
    throw new Error(`Expected mixed neutral confluence when 1d bears: ${JSON.stringify(bear1d)}`);
  }

  // Golden Wilder ATR(14) parity vector matching Mobile Kotlin CrossPlatformMathParityTest
  let px = 500;
  const goldenBars = Array.from({ length: 60 }, (_, i) => {
    const d = Math.sin(i * 0.45) * 3.2 + Math.cos(i * 0.17) * 1.4;
    const o = px;
    const c = px + d;
    px = c;
    return {
      time: 1_700_000_000_000 + i * 900_000,
      open: o,
      high: Math.max(o, c) + 1.1 + (i % 4) * 0.35,
      low: Math.min(o, c) - 1.0 - (i % 3) * 0.3,
      close: c,
      volume: 100,
    };
  });
  const lastClose = goldenBars[goldenBars.length - 1]!.close;
  const atrPreview = computeAtrOrderPreview(goldenBars, lastClose, 100_000, 0.75);
  const cappedPreview = computeAtrOrderPreview(goldenBars, lastClose, 100_000, 1.5, 4_000);
  const fxBars = mkBars(1.07, 0.0002, 40).map((b) => ({
    ...b,
    high: b.close + 0.001,
    low: b.close - 0.001,
  }));
  const fxPreview = computeAtrOrderPreview(fxBars, 1.07093, 100_000, 0.75);
  if (
    Math.abs(atrPreview.atr14 - 5.166278707461258) > 1e-4 ||
    Math.abs(atrPreview.riskReward - 2.0) > 1e-4 ||
    cappedPreview.notionalUsd !== 4_000 ||
    !cappedPreview.cappedByLimit ||
    fxPreview.priceDecimals !== 5 ||
    fxPreview.longTp <= 1.07093 ||
    fxPreview.longSl >= 1.07093
  ) {
    throw new Error(`Unexpected ATR preview: ${JSON.stringify({ atrPreview, cappedPreview, fxPreview })}`);
  }
  return `bull3of4=ok mixed=ok atr=${atrPreview.atr14.toFixed(4)} rr=1:${atrPreview.riskReward.toFixed(1)} cap=$${cappedPreview.notionalUsd} fx5dp=ok`;
}

export async function runOrdersUXCheck(): Promise<string> {
  const sample = [
    { id: "o1", clientOrderId: "p1:tp", symbol: "BTCUSDT", side: "sell" as const, type: "limit" as const, status: "open", quantity: 0.2, limitPrice: 95000, filledQuantity: 0 },
    { id: "o2", clientOrderId: "p1:sl", symbol: "BTCUSDT", side: "sell" as const, type: "stop" as const, status: "open", quantity: 0.2, stopPrice: 88000, filledQuantity: 0 },
    { id: "o3", symbol: "EURUSD", side: "buy" as const, type: "limit" as const, status: "open", quantity: 10000, limitPrice: 1.07234, filledQuantity: 0 },
    { id: "o4", symbol: "AAPL", side: "buy" as const, type: "stop" as const, status: "open", notional: 5000, filledQuantity: 0 },
  ];
  const counts = countOrdersByKind(sample);
  const groups = groupOrdersBySymbol(sample);
  const btcOnly = filterWorkingOrders(sample, "btcusdt");
  const notional = summarizeOrderNotional(sample);
  if (
    classifyWorkingOrderKind(sample[0]) !== "tp" ||
    classifyWorkingOrderKind(sample[1]) !== "sl" ||
    counts.total !== 4 || counts.tp !== 1 || counts.sl !== 1 || counts.limit !== 1 || counts.stop !== 1 ||
    groups[0].symbol !== "BTCUSDT" || groups[0].orders.length !== 2 ||
    btcOnly.length !== 2 ||
    Math.abs(notional - (19000 + 17600 + 10723.4 + 5000)) > 1e-4
  ) {
    throw new Error(`Unexpected OrdersUX result: ${JSON.stringify({ counts, groups: groups.map((g) => g.symbol), btcOnly: btcOnly.length, notional })}`);
  }
  return `total=4(1TP/1SL/1LMT/1STP) top=${groups[0].symbol}(2) notional=$${Math.round(notional)}`;
}

export async function runOrderMixUXCheck(): Promise<string> {
  const baseOrd = (id: string, symbol: string, type: "market" | "limit" | "stop", cid: string, status: string, qty: number, px: number) => ({
    id,
    symbol,
    side: "sell" as const,
    type,
    status: status as "new" | "filled",
    quantity: qty,
    filledQuantity: 0,
    limitPrice: type === "limit" ? px : undefined,
    stopPrice: type === "stop" ? px : undefined,
    clientOrderId: cid,
    submittedAt: "2026-12-26T10:00:00Z",
    updatedAt: "2026-12-26T10:00:00Z",
  });
  const heavy = computeOrderMixAudit(
    [
      { symbol: "BTCUSDT", quantity: 0.15, averageEntryPrice: 50000, currentPrice: 50000 }, // $7500 (75%)
      { symbol: "ETHUSDT", quantity: 1.0, averageEntryPrice: 2500, currentPrice: 2500 },    // $2500 (25%)
      { symbol: "DUST", quantity: 1e-10, averageEntryPrice: 100, currentPrice: 100 },       // ignored
    ],
    [
      baseOrd("1", "BTCUSDT", "market", "m1", "new", 0.01, 50000),
      baseOrd("2", "SOLUSDT", "limit", "l1", "new", 10, 100), // extra non-position symbol? No, let's check combined!
      baseOrd("3", "ETHUSDT", "stop", "s1", "new", 0.5, 2400),
      baseOrd("4", "BTCUSDT", "limit", "b1:tp", "new", 0.15, 55000),
      baseOrd("5", "BTCUSDT", "stop", "b1:sl", "new", 0.15, 48000),
      baseOrd("6", "BTCUSDT", "limit", "old:tp", "filled", 1, 50000), // excluded
    ],
  );
  const balanced = computeOrderMixAudit(
    [
      { symbol: "A", quantity: 10, averageEntryPrice: 100, currentPrice: 100 },
      { symbol: "B", quantity: 10, averageEntryPrice: 100, currentPrice: 100 },
      { symbol: "C", quantity: 10, averageEntryPrice: 100, currentPrice: 100 },
    ],
    [],
  );
  if (
    heavy.kindMix.total !== 5 ||
    heavy.kindMix.market !== 1 ||
    heavy.kindMix.limit !== 1 ||
    heavy.kindMix.stop !== 1 ||
    heavy.kindMix.tp !== 1 ||
    heavy.kindMix.sl !== 1 ||
    !heavy.hasOverweightWarning ||
    heavy.topSymbol !== "BTCUSDT" ||
    heavy.overweightCount !== 1 ||
    balanced.hasOverweightWarning ||
    balanced.symbolShares.length !== 3
  ) {
    throw new Error(
      `Unexpected OrderMixUX: heavy=${JSON.stringify(heavy)} balanced=${JSON.stringify(balanced)}`,
    );
  }
  return `mix=M1/L1/S1/TP1/SL1 top=BTCUSDT(${heavy.topSharePct.toFixed(1)}%) overweight=1 balanced=ok`;
}

export async function runBracketAuditUXCheck(): Promise<string> {
  const mkPos = (symbol: string, quantity: number) => ({
    symbol,
    quantity,
    marketValue: Math.abs(quantity) * 100,
    averageEntryPrice: 100,
    currentPrice: 100,
    unrealizedPnl: 0,
    unrealizedPnlPct: 0,
  });
  const mkOrd = (id: string, symbol: string, type: string, clientOrderId: string, status = "open") => ({
    id,
    symbol,
    side: "sell" as const,
    type: type as "limit" | "stop" | "market",
    quantity: 1,
    status,
    clientOrderId,
    createdAt: "2026-12-26T10:00:00.000Z",
  });
  const res = auditExecutionBrackets(
    [mkPos("FX:EURUSD", 1000), mkPos("BTCUSDT", 0.1), mkPos("NVDA", 10), mkPos("DUST", 0)],
    [
      mkOrd("1", "EURUSD", "limit", "oco-1:tp"),
      mkOrd("2", "EURUSD", "stop", "oco-1:sl"),
      mkOrd("3", "BTCUSDT", "limit", "oco-2:tp"), // tp_only
      mkOrd("4", "SOLUSDT", "stop", "oco-3:sl"), // orphaned!
      mkOrd("5", "AAPL", "limit", "entry-limit-1"), // standalone entry -> NOT orphaned
      mkOrd("6", "XRPUSDT", "limit", "oco-4:tp", "canceled"), // non-working -> ignored
    ],
  );
  if (
    res.orphanedCount !== 1 ||
    res.orphanedOrders[0]?.id !== "4" ||
    res.completeCount !== 1 ||
    res.tpOnlyCount !== 1 ||
    res.slOnlyCount !== 0 ||
    res.unbracketedCount !== 1 ||
    !res.hasIssues
  ) {
    throw new Error(`Unexpected BracketAuditUX: ${JSON.stringify(res)}`);
  }
  return `orphans=1(SOLUSDT) complete=1 tpOnly=1 unbracketed=1 standaloneExcluded=ok`;
}

export async function runFillQualUXCheck(): Promise<string> {
  const mkOrd = (
    id: string,
    side: "buy" | "sell",
    type: "market" | "limit" | "stop",
    status: string,
    filledQty: number,
    filledPx?: number,
    limitPx?: number,
    stopPx?: number,
  ) => ({
    id,
    symbol: "BTCUSDT",
    side,
    type,
    status,
    filledQuantity: filledQty,
    ...(filledPx !== undefined ? { filledAvgPrice: filledPx } : {}),
    ...(limitPx !== undefined ? { limitPrice: limitPx } : {}),
    ...(stopPx !== undefined ? { stopPrice: stopPx } : {}),
  });
  // 1. Clean: 2 filled (buy +10bp adverse, sell -10bp improvement -> avg 0.0bp), 1 canceled, 1 open
  const clean = computeExecFillQuality([
    mkOrd("1", "buy", "limit", "filled", 1, 100.1, 100.0), // +10bp
    mkOrd("2", "sell", "stop", "filled", 1, 100.1, undefined, 100.0), // -10bp (sold higher)
    mkOrd("3", "buy", "limit", "canceled", 0, undefined, 95.0),
    mkOrd("4", "buy", "limit", "open", 0, undefined, 90.0),
  ]);
  // 2. Degraded: 1 filled (+20bp), 1 rejected (50% reject rate)
  const bad = computeExecFillQuality([
    mkOrd("5", "buy", "limit", "filled", 1, 100.2, 100.0),
    mkOrd("6", "sell", "market", "rejected", 0),
  ]);
  const empty = computeExecFillQuality([]);
  if (
    clean.terminalOrders !== 3 ||
    clean.workingCount !== 1 ||
    clean.filledCount !== 2 ||
    clean.canceledCount !== 1 ||
    clean.rejectedCount !== 0 ||
    clean.slippageSamples !== 2 ||
    clean.avgSlippageBps === null ||
    Math.abs(clean.avgSlippageBps) > 1e-6 ||
    clean.worstSlippageBps === null ||
    Math.abs(clean.worstSlippageBps - 10) > 1e-6 ||
    clean.tier !== "healthy" ||
    bad.rejectRatePct !== 50 ||
    bad.tier !== "degraded" ||
    empty.tier !== "no_data" ||
    formatSlippageBps(2.44) !== "+2.4 bp" ||
    formatSlippageBps(null) !== "—"
  ) {
    throw new Error(`Unexpected FillQualUX: clean=${JSON.stringify(clean)} bad=${JSON.stringify(bad)} empty=${JSON.stringify(empty)}`);
  }
  return `clean=67%fill(avg=0.0bp,worst=+10.0bp) bad=50%rej(degraded) empty=no_data`;
}

export async function runOrderGapUXCheck(): Promise<string> {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const res = computeOpenOrderGaps(
    [
      {
        id: "o1",
        symbol: "BINANCE:BTCUSDT",
        side: "buy",
        type: "limit",
        limitPrice: 99_600,
        submittedAt: "2026-12-26T11:30:00.000Z", // 30m
      },
      {
        id: "o2",
        symbol: "ETHUSDT",
        side: "sell",
        type: "limit",
        limitPrice: 3_900, // mark 4000 -> crossed!
        submittedAt: "2026-12-26T09:00:00.000Z", // 3.0h
      },
      {
        id: "o3",
        symbol: "NVDA",
        side: "buy",
        type: "stop",
        stopPrice: 150, // no mark
      },
    ],
    [{ symbol: "BTCUSDT", price: 100_000 }],
    [{ symbol: "ETHUSDT", currentPrice: 4_000 }],
    now,
  );
  const empty = computeOpenOrderGaps([], [], [], now);
  if (
    res.totalOrders !== 3 ||
    res.pricedOrders !== 2 ||
    res.nearCount !== 1 ||
    res.crossedCount !== 1 ||
    res.noMarkCount !== 1 ||
    res.closestOrder?.id !== "o2" ||
    formatRestingAge(res.oldestAgeMs) !== "3.0h" ||
    empty.totalOrders !== 0
  ) {
    throw new Error(`Unexpected OrderGapUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `total=3 near=1(BTCUSDT -0.40%) crossed=1(ETHUSDT) oldest=3.0h noMark=1`;
}

export async function runPosAgeUXCheck(): Promise<string> {
  const now = Date.parse("2026-12-27T00:00:00Z");
  const res = computeExecPositionAges(
    [
      { symbol: "BTCUSDT", quantity: 1, marketValue: 50_000 },
      { symbol: "ETHUSDT", quantity: -2, marketValue: -20_000 },
      { symbol: "SOLUSDT", quantity: 10, marketValue: 10_000, openedAt: "2026-12-26T20:00:00Z" },
      { symbol: "XAUUSD", quantity: 1, marketValue: 20_000 }, // unmatched
    ],
    [
      { symbol: "BTCUSDT", side: "buy", status: "filled", filledQuantity: 0.5, submittedAt: "2026-12-22T00:00:00Z" },
      { symbol: "BTCUSDT", side: "buy", status: "filled", filledQuantity: 0.5, submittedAt: "2026-12-25T12:00:00Z" },
      { symbol: "ETHUSDT", side: "sell", status: "filled", filledQuantity: 2, submittedAt: "2026-12-25T12:00:00Z" },
      { symbol: "BTCUSDT", side: "buy", status: "filled", filledQuantity: 1, submittedAt: "2026-12-01T00:00:00Z" }, // older filled qty already covered
    ],
    now,
  );
  const empty = computeExecPositionAges([], [], now);
  const multi = res.buckets.find((b) => b.bucket === "multi_day")!;
  const over = res.buckets.find((b) => b.bucket === "overnight")!;
  const intra = res.buckets.find((b) => b.bucket === "intraday")!;
  const unk = res.buckets.find((b) => b.bucket === "unknown")!;
  if (
    res.tier !== "aged" ||
    res.totalPositions !== 4 ||
    res.knownCount !== 3 ||
    res.unknownCount !== 1 ||
    res.oldestSymbol !== "BTCUSDT" ||
    Math.abs((res.oldestAgeMs ?? 0) - 5 * 86_400_000) > 1000 ||
    Math.abs(res.overnightSharePct - 70) > 1e-6 ||
    multi.count !== 1 ||
    over.count !== 1 ||
    intra.count !== 1 ||
    unk.count !== 1 ||
    empty.tier !== "no_positions"
  ) {
    throw new Error(`Unexpected PosAgeUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `aged=70%carry oldest=BTCUSDT(5.0d) buckets=1i/1o/1m/1u empty=ok`;
}

export async function runSideFillUXCheck(): Promise<string> {
  const res = computeExecSideFillRatio([
    { side: "buy", status: "filled", filledQuantity: 1 },
    { side: "buy", status: "filled", filledQuantity: 1 },
    { side: "buy", status: "filled", filledQuantity: 1 },
    { side: "sell", status: "canceled", filledQuantity: 0 },
    { side: "invalid", status: "filled", filledQuantity: 1 }, // skipped
  ]);
  const balanced = computeExecSideFillRatio([
    { side: "buy", status: "filled", filledQuantity: 1 },
    { side: "sell", status: "filled", filledQuantity: 1 },
  ]);
  const empty = computeExecSideFillRatio([]);
  if (
    res.totalOrders !== 4 ||
    res.skippedOrders !== 1 ||
    res.imbalanceTier !== "buy_skew" ||
    Math.abs(res.buy.fillRatePct - 100) > 1e-6 ||
    Math.abs(res.sell.fillRatePct - 0) > 1e-6 ||
    !res.fillGapAlert ||
    balanced.imbalanceTier !== "balanced" ||
    balanced.fillGapAlert ||
    empty.imbalanceTier !== "empty"
  ) {
    throw new Error(`Unexpected SideFillUX: res=${JSON.stringify(res)} bal=${JSON.stringify(balanced)} e=${JSON.stringify(empty)}`);
  }
  return `buySkew=75%(B:100%/S:0%,gapWarn=ok) skip=1 bal=ok empty=ok`;
}

export async function runPartialFillUXCheck(): Promise<string> {
  const now = Date.parse("2026-12-27T01:00:00Z");
  const stale = computeExecPartialFillAudit(
    [
      {
        symbol: "btcusdt",
        status: "partially_filled",
        quantity: 2,
        filledQuantity: 0.5,
        filledAvgPrice: 100_000,
        submittedAt: "2026-12-27T00:15:00Z", // 45m -> stale
      },
      {
        symbol: "ETHUSDT",
        status: "canceled",
        quantity: 10,
        filledQuantity: 4,
        limitPrice: 3_000,
      },
      {
        symbol: "SOLUSDT",
        status: "filled",
        quantity: 5,
        filledQuantity: 5, // ignored
      },
    ],
    now,
  );
  const abandoned = computeExecPartialFillAudit(
    [{ symbol: "ETHUSDT", status: "canceled", quantity: 10, filledQuantity: 2 }],
    now,
  );
  const none = computeExecPartialFillAudit([], now);
  if (
    stale.tier !== "stale" ||
    stale.activePartialCount !== 1 ||
    stale.abandonedPartialCount !== 1 ||
    stale.totalPartialCount !== 2 ||
    Math.abs(stale.avgCompletionPct - 25) > 1e-6 ||
    Math.abs(stale.residualNotionalUsd - 150_000) > 1e-6 ||
    !stale.stalePartial ||
    stale.oldestSymbol !== "BTCUSDT" ||
    abandoned.tier !== "abandoned" ||
    none.tier !== "none"
  ) {
    throw new Error(
      `Unexpected PartialFillUX: stale=${JSON.stringify(stale)} ab=${JSON.stringify(abandoned)} none=${JSON.stringify(none)}`,
    );
  }
  return `stale=1/2(25%,$150k,45m) abandoned=ok none=ok`;
}
