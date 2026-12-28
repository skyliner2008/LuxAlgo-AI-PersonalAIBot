/**
 * Extracted journal/risk/pulse inline UX audit checks (Wave 73, Cycle 426).
 */
import { computeJournalDrawdownDuration, formatUnderwaterSpan } from "../../apps/terminal/web/src/journalDrawdownDuration.js";
import { evaluateJournalPfStability } from "../../apps/terminal/web/src/journalPfStability.js";
import { computeWeekdaySkewFromTrades } from "../../apps/terminal/web/src/journalWeekdaySkew.js";
import { computeJournalSizingDiscipline } from "../../apps/terminal/web/src/journalSizingDiscipline.js";
import { computeJournalMistakeCost } from "../../apps/terminal/web/src/journalMistakeCost.js";
import { computeJournalHoldEfficiency } from "../../apps/terminal/web/src/journalHoldEfficiency.js";
import { buildPulseExportFilename, countInsightsByStance, filterLiveInsights, formatInsightPrice, formatLivePulseMarkdown, listDistinctInsightSymbols } from "../../apps/terminal/web/src/livePulseExport.js";
import { computeTagPerformance, formatFilteredTradesCsv } from "../../apps/terminal/web/src/journalTags.js";
import { PROP_SCENARIO_PRESETS, computeDrawdownStress, validateRiskConfigDraft } from "../../apps/terminal/web/src/riskScenarios.js";

export async function runPulseUXCheck(): Promise<string> {
  const sample = [
    {
      id: "i1",
      at: "2026-12-25T12:00:00Z",
      symbol: "FX:EURUSD",
      price: 1.07093,
      bias: "long" as const,
      confidence: 78,
      summary: "HTF breakout above EMA20.",
      providerUsed: "gemini-live",
      modelUsed: "gemini-live-1",
      toolCalls: [{ id: "t1", name: "market_get_snapshot", durationMs: 12, ok: true, resultPreview: "ok" }],
      tokensUsed: 420,
      tpmUtilizationPct: 12,
    },
    {
      id: "i2",
      at: "2026-12-25T12:01:00Z",
      symbol: "BTCUSDT",
      price: 50346.95,
      bias: "short" as const,
      confidence: 65,
      summary: "Swept intraday highs.",
      providerUsed: "local",
      modelUsed: "quant-fallback",
      toolCalls: [],
      tokensUsed: 0,
      tpmUtilizationPct: 12,
    },
    {
      id: "i3",
      at: "2026-12-25T12:02:00Z",
      symbol: "btcusdt",
      price: 50310.1,
      bias: "neutral" as const,
      confidence: 50,
      summary: "Consolidating inside range.",
      providerUsed: "local",
      modelUsed: "quant-fallback",
      toolCalls: [],
      tokensUsed: 0,
      tpmUtilizationPct: 12,
    },
  ];
  const counts = countInsightsByStance(sample);
  const syms = listDistinctInsightSymbols(sample);
  const filtered = filterLiveInsights(sample, { stance: "short", symbol: "btcusdt" });
  const md = formatLivePulseMarkdown(sample);
  const emptyMd = formatLivePulseMarkdown([]);
  const fn = buildPulseExportFilename(new Date("2026-12-25T12:00:00Z"));
  if (
    counts.all !== 3 || counts.long !== 1 || counts.short !== 1 || counts.neutral !== 1 ||
    syms.join(",") !== "BTCUSDT,FX:EURUSD" ||
    filtered.length !== 1 || filtered[0]?.id !== "i2" ||
    formatInsightPrice(1.07093) !== "1.07093" ||
    formatInsightPrice(50346.95) !== "50346.95" ||
    !md.includes("BULLISH/LONG (78%) @ $1.07093") ||
    !md.includes("420 tok · 1 tools") ||
    !emptyMd.includes("No live pulse insights") ||
    fn !== "luxalgo-live-pulse-2026-12-25.md"
  ) {
    throw new Error(`Unexpected PulseUX results: ${JSON.stringify({ counts, syms, filtered, fn })}`);
  }
  return `counts=3(1/1/1) syms=2 fx5dp=1.07093 md=ok file=${fn}`;
}

export async function runRiskUXCheck(): Promise<string> {
  const ftmo = PROP_SCENARIO_PRESETS.find((p) => p.id === "ftmo-100k");
  const apex = PROP_SCENARIO_PRESETS.find((p) => p.id === "apex-50k-trailing");
  if (!ftmo || !apex || PROP_SCENARIO_PRESETS.length < 4) {
    throw new Error(`Missing prop scenario presets: ${JSON.stringify(PROP_SCENARIO_PRESETS)}`);
  }
  const ftmoStress = computeDrawdownStress({
    accountSize: ftmo.accountSize,
    dailyLossPct: ftmo.dailyLossPct,
    maxLossPct: ftmo.maxLossPct,
    riskPerTradePct: ftmo.maxRiskPerTradePct,
    payoutBufferUsd: ftmo.payoutBufferUsd,
  });
  const apexStress = computeDrawdownStress({
    accountSize: apex.accountSize,
    dailyLossPct: apex.dailyLossPct,
    maxLossPct: apex.maxLossPct,
    riskPerTradePct: apex.maxRiskPerTradePct,
    payoutBufferUsd: apex.payoutBufferUsd,
  });
  const fragile = computeDrawdownStress({
    accountSize: 100_000,
    dailyLossPct: 5,
    maxLossPct: 10,
    riskPerTradePct: 3,
    payoutBufferUsd: 0,
  });
  if (
    ftmoStress.consecutiveLossesToDaily !== 5 ||
    ftmoStress.consecutiveLossesToMax !== 10 ||
    ftmoStress.survivalTier !== "safe" ||
    apexStress.consecutiveLossesToDaily !== 6 ||
    Math.abs(apexStress.bufferRatioPct - 80) > 1e-4 ||
    fragile.consecutiveLossesToMax !== 3 ||
    fragile.survivalTier !== "fragile" ||
    !fragile.steps.some((s) => s.breached) ||
    validateRiskConfigDraft({ dailyLossPct: 12, maxLossPct: 10, maxRiskPerTradePct: 1 }) ||
    validateRiskConfigDraft({ dailyLossPct: Number.NaN, maxLossPct: 10, maxRiskPerTradePct: 1 }) ||
    !validateRiskConfigDraft({ dailyLossPct: 5, maxLossPct: 10, maxRiskPerTradePct: 1 })
  ) {
    throw new Error(`Unexpected RiskUX results: ${JSON.stringify({ ftmoStress, apexStress, fragile })}`);
  }
  return `presets=4 ftmo=${ftmoStress.consecutiveLossesToMax}x(${ftmoStress.survivalTier}) apexBuf=80% fragile=3x validate=ok`;
}

export async function runTagPerfUXCheck(): Promise<string> {
  const sample = [
    { symbol: "BTCUSDT", direction: "long", status: "win" as const, avgEntry: 90000, avgExit: 91000, netPnl: 300, annotations: { tags: ["SMC OB", "Breakout"] }, note: "=SUM(1,2)" },
    { symbol: "EURUSD", direction: "short", status: "loss" as const, avgEntry: 1.08012, avgExit: 1.08512, netPnl: -100, annotations: { tags: ["smc ob"] } },
    { symbol: "XAUUSD", direction: "long", status: "win" as const, avgEntry: 2650, avgExit: 2665, netPnl: 150, annotations: { tags: ["FVG"] } },
    { symbol: "AAPL", direction: "long", status: "open" as const, avgEntry: 220, netPnl: 999, annotations: { tags: ["FVG"] } },
    { symbol: "ETHUSDT", direction: "long", status: "loss" as const, avgEntry: 3000, netPnl: Number.NaN, annotations: { tags: ["FVG"] } },
  ];
  const rows = computeTagPerformance(sample);
  const smc = rows.find((r) => r.tag.toLowerCase() === "smc ob");
  const fvg = rows.find((r) => r.tag.toLowerCase() === "fvg");
  const csv = formatFilteredTradesCsv(sample.slice(0, 2));
  if (
    rows.length !== 3 ||
    !smc || smc.trades !== 2 || smc.wins !== 1 || smc.losses !== 1 || smc.netPnl !== 200 || smc.winRatePct !== 50 || smc.profitFactor !== 3 ||
    !fvg || fvg.trades !== 1 || !fvg.profitFactorIsInfinite || fvg.profitFactor !== null ||
    !csv.includes("'=SUM(1,2)") || !csv.includes("1.08012") || !csv.includes("SMC OB | Breakout")
  ) {
    throw new Error(`Unexpected TagPerfUX result: ${JSON.stringify({ rows, csv })}`);
  }
  return `tags=${rows.length} smc=${smc.winRatePct}%/PF=${smc.profitFactor} fvgInf=ok fx5dp=ok csvGuard=ok`;
}

export async function runDdDurationUXCheck(): Promise<string> {
  const day = (n: number, v: number) => ({
    t: new Date(Date.parse("2026-12-01T00:00:00.000Z") + n * 86_400_000).toISOString(),
    cumNetPnl: v,
  });
  // Episode 1: peak 200 (day 0) -> 50 (day 2) -> 250 (day 4, recovered!). Episode 2: peak 250 -> 150 (day 5) -> 210 (day 6, recovering 60%)
  const rec = computeJournalDrawdownDuration([
    day(0, 200),
    day(1, 100),
    day(2, 50),
    day(4, 250),
    day(5, 150),
    day(6, 210),
  ]);
  // Opening loss from $0 baseline
  const openLoss = computeJournalDrawdownDuration([day(0, -100)]);
  const empty = computeJournalDrawdownDuration([]);
  if (
    rec.pointCount !== 6 ||
    rec.episodeCount !== 2 ||
    !rec.currentlyUnderwater ||
    rec.currentDrawdownUsd !== 40 ||
    rec.maxDrawdownUsd !== 150 ||
    rec.currentUnderwaterTrades !== 2 ||
    rec.currentUnderwaterDays !== 2 ||
    rec.maxUnderwaterTrades !== 2 ||
    rec.maxUnderwaterDays !== 2 ||
    Math.abs(rec.recoveryProgressPct - 60) > 1e-6 ||
    rec.tier !== "recovering" ||
    !openLoss.currentlyUnderwater ||
    openLoss.currentDrawdownUsd !== 100 ||
    empty.tier !== "no_data" ||
    formatUnderwaterSpan(2, 2.5) !== "2t · 2.5d"
  ) {
    throw new Error(`Unexpected DdDurationUX: rec=${JSON.stringify(rec)} open=${JSON.stringify(openLoss)} empty=${JSON.stringify(empty)}`);
  }
  return `ep=2 cur=2t·2.0d(-$40,rec=60%,recovering) maxDD=$150 openLoss=ok`;
}

export async function runJrnPfStabUXCheck(): Promise<string> {
  // Reversed timestamps confirm chronological sorting before splitting H1 vs H2.
  const expanding = evaluateJournalPfStability([
    { status: "closed", closedAt: "2026-12-08T00:00:00Z", netPnl: -100 },
    { status: "closed", closedAt: "2026-12-07T00:00:00Z", netPnl: 200 },
    { status: "closed", closedAt: "2026-12-06T00:00:00Z", netPnl: -100 },
    { status: "closed", closedAt: "2026-12-05T00:00:00Z", netPnl: 200 },
    { status: "closed", closedAt: "2026-12-04T00:00:00Z", netPnl: -100 },
    { status: "closed", closedAt: "2026-12-03T00:00:00Z", netPnl: 100 },
    { status: "closed", closedAt: "2026-12-02T00:00:00Z", netPnl: -100 },
    { status: "closed", closedAt: "2026-12-01T00:00:00Z", netPnl: 100 },
  ]);
  const decaying = evaluateJournalPfStability([
    { netPnl: 200 }, { netPnl: -100 }, { netPnl: 200 }, { netPnl: -100 },
    { netPnl: 80 }, { netPnl: -100 }, { netPnl: 80 }, { netPnl: -100 },
  ]);
  const stable = evaluateJournalPfStability([
    { netPnl: 150 }, { netPnl: -100 }, { netPnl: 150 }, { netPnl: -100 },
    { netPnl: 160 }, { netPnl: -100 }, { netPnl: 160 }, { netPnl: -100 },
  ]);
  const infUp = evaluateJournalPfStability([
    { netPnl: 100 }, { netPnl: -100 }, { netPnl: 100 },
    { netPnl: 100 }, { netPnl: 100 }, { netPnl: 100 },
  ]);
  const shortList = evaluateJournalPfStability([{ netPnl: 100 }, { netPnl: -50 }]);
  if (
    expanding.tier !== "expanding" ||
    expanding.pfDelta === null ||
    Math.abs(expanding.pfDelta - 1.0) > 1e-6 ||
    expanding.asymmetryDelta === null ||
    Math.abs(expanding.asymmetryDelta - 1.0) > 1e-6 ||
    decaying.tier !== "decaying" ||
    stable.tier !== "stable" ||
    infUp.tier !== "expanding" ||
    infUp.secondHalf.profitFactorIsInfinite !== true ||
    shortList.tier !== "insufficient"
  ) {
    throw new Error(
      `Unexpected JrnPfStabUX: exp=${JSON.stringify(expanding)} dec=${JSON.stringify(decaying)} st=${JSON.stringify(stable)} inf=${JSON.stringify(infUp)} sh=${JSON.stringify(shortList)}`,
    );
  }
  return `exp=1.00->2.00(+1.00) dec=2.00->0.80 st=1.50->1.60 inf=ok short=ok`;
}

export async function runHoldEffUXCheck(): Promise<string> {
  const res = computeJournalHoldEfficiency([
    // 10m scalp: +$100 -> $600/h (best $/h!)
    { status: "closed", openedAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-01T00:10:00Z", netPnl: 100 },
    // 1h intraday: +$150 -> $150/h
    { status: "closed", openedAt: "2026-12-01T01:00:00Z", closedAt: "2026-12-01T02:00:00Z", netPnl: 150 },
    // 10h swing: -$50 -> -$5/h
    { status: "closed", openedAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-01T10:00:00Z", netPnl: -50 },
    // 2d position: +$240 -> $5/h (best expectancy!)
    { status: "closed", openedAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-03T00:00:00Z", netPnl: 240 },
    // Ignored invalid/open trades
    { status: "open", openedAt: "2026-12-04T00:00:00Z", netPnl: 99 },
    { status: "closed", openedAt: "2026-12-05T02:00:00Z", closedAt: "2026-12-05T01:00:00Z", netPnl: 50 },
  ]);
  const scalp = res.buckets[0]!;
  if (
    res.totalClosed !== 4 ||
    res.skippedCount !== 1 ||
    res.bestEfficiencyId !== "lt15m" ||
    res.bestExpectancyId !== "gt1d" ||
    scalp.pnlPerHourUsd === null ||
    Math.abs(scalp.pnlPerHourUsd - 600) > 1e-4
  ) {
    throw new Error(`Unexpected HoldEffUX: ${JSON.stringify(res)}`);
  }
  return `closed=4 skip=1 best$/h=lt15m($600/h) bestExp=gt1d($240/t)`;
}

export async function runJrnDowUXCheck(): Promise<string> {
  // 2026-12-21=Mon, 22=Tue, 23=Wed, 25=Fri, 26=Sat
  const conc = computeWeekdaySkewFromTrades([
    { status: "closed", closedAt: "2026-12-21T10:00:00Z", netPnl: 100 }, // Mon
    { status: "closed", closedAt: "2026-12-21T14:00:00Z", netPnl: 100 }, // Mon -> $200, $100/t
    { status: "closed", closedAt: "2026-12-22T10:00:00Z", netPnl: 400 }, // Tue -> $400, $400/t
    { status: "closed", closedAt: "2026-12-25T10:00:00Z", netPnl: -150 }, // Fri -> -$150, -$150/t
    { status: "closed", closedAt: "2026-12-26T10:00:00Z", netPnl: -50 }, // Sat -> -$50, -$50/t
    { status: "open", closedAt: "2026-12-23T10:00:00Z", netPnl: 999 }, // ignored
  ]);
  const empty = computeWeekdaySkewFromTrades([]);
  if (
    conc.activeDays !== 4 ||
    conc.greenDays !== 2 ||
    conc.redDays !== 2 ||
    conc.topProfitDayKey !== "tue" ||
    Math.abs(conc.topProfitSharePct - (400 / 600) * 100) > 1e-6 ||
    conc.skewTier !== "concentrated" ||
    conc.bestExpDay?.key !== "tue" ||
    conc.worstExpDay?.key !== "fri" ||
    conc.midweek.netPnl !== 400 ||
    conc.edgeDays.netPnl !== 50 ||
    conc.weekend.netPnl !== -50 ||
    empty.skewTier !== "empty"
  ) {
    throw new Error(`Unexpected JrnDowUX: conc=${JSON.stringify(conc)} empty=${JSON.stringify(empty)}`);
  }
  return `conc=tue(67%,$400/t) worst=fri(-$150/t) mid=$400 edge=$50 wknd=-$50 empty=ok`;
}

export async function runJrnSizingUXCheck(): Promise<string> {
  const tilted = computeJournalSizingDiscipline([
    { status: "win", quantity: 1, avgEntry: 1000, netPnl: 50 },
    { status: "win", quantity: 1, avgEntry: 1000, netPnl: 40 },
    { status: "loss", quantity: 1, avgEntry: 1000, netPnl: -20 },
    { status: "loss", quantity: 3, avgEntry: 1000, netPnl: -250 }, // 3x median -> tilted
    { status: "open", quantity: 10, avgEntry: 1000, netPnl: -999 }, // ignored
  ]);
  const disc = computeJournalSizingDiscipline([
    { status: "win", quantity: 1, avgEntry: 1000, netPnl: 50 },
    { status: "win", quantity: 1.05, avgEntry: 1000, netPnl: 40 },
    { status: "loss", quantity: 0.95, avgEntry: 1000, netPnl: -20 },
  ]);
  const shortSample = computeJournalSizingDiscipline([
    { status: "win", quantity: 1, avgEntry: 1000, netPnl: 50 },
  ]);
  const empty = computeJournalSizingDiscipline([]);
  if (
    tilted.tier !== "tilted" ||
    tilted.totalClosed !== 4 ||
    tilted.medianNotional !== 1000 ||
    tilted.oversized.count !== 1 ||
    tilted.oversized.netPnl !== -250 ||
    tilted.disciplined.count !== 3 ||
    tilted.disciplined.netPnl !== 70 ||
    disc.tier !== "disciplined" ||
    shortSample.tier !== "insufficient" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected JrnSizingUX: tilted=${JSON.stringify(tilted)} disc=${JSON.stringify(disc)} short=${JSON.stringify(shortSample)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `tilted=1/4(-$250,cv=${(tilted.cv * 100).toFixed(0)}%) disc=ok short=ok empty=ok`;
}

export async function runJrnMistakeUXCheck(): Promise<string> {
  const severe = computeJournalMistakeCost([
    { status: "loss", netPnl: -200, annotations: { mistakes: ["FOMO", "fomo"] } }, // deduped per trade
    { status: "loss", netPnl: -100, annotations: { mistakes: ["Late Stop"] } },
    { status: "loss", netPnl: -100, annotations: { mistakes: [] } },
    { status: "open", netPnl: -999, annotations: { mistakes: ["FOMO"] } }, // ignored
  ]);
  const contained = computeJournalMistakeCost([
    { status: "loss", netPnl: -10, annotations: { mistakes: ["Slippage"] } },
    { status: "loss", netPnl: -90 },
  ]);
  const empty = computeJournalMistakeCost([{ status: "win", netPnl: 100 }]);
  if (
    severe.tier !== "severe" ||
    severe.taggedTradeCount !== 2 ||
    severe.totalMistakeLossUsd !== 300 ||
    Math.abs(severe.mistakeShareOfGrossLossPct - 75) > 1e-6 ||
    severe.topMistake?.label !== "FOMO" ||
    severe.topMistake.count !== 1 ||
    contained.tier !== "contained" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected JrnMistakeUX: sev=${JSON.stringify(severe)} con=${JSON.stringify(contained)} e=${JSON.stringify(empty)}`,
    );
  }
  return `severe=FOMO($200,75%share,dedup=ok) contained=ok empty=ok`;
}
