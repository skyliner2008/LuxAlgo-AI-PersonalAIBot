/**
 * Core Risk, Exposure & Order-Preview UX audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 71, Cycle 418): 14 pure client-helper checks.
 */
import { evaluateBrokerGraduation } from "../../apps/terminal/web/src/brokerGraduation.js";
import { computeRiskOfRuin, evaluateDrawdownAlerts } from "../../apps/terminal/web/src/riskOfRuin.js";
import { evaluateCombinedExposure } from "../../apps/terminal/web/src/exposureGuard.js";
import { computePayoutTracker } from "../../apps/terminal/web/src/payoutTracker.js";
import { computeDailyResetBudget } from "../../apps/terminal/web/src/riskResetTimer.js";
import { evaluateRiskConsistencyGate } from "../../apps/terminal/web/src/riskConsistencyGate.js";
import { evaluateChallengeTradingDays } from "../../apps/terminal/web/src/riskChallengeTimer.js";
import { computeGuardrailTrend } from "../../apps/terminal/web/src/guardrailTrend.js";
import { buildRiskPayoutChecklist } from "../../apps/terminal/web/src/riskPayoutChecklist.js";
import { evaluateRiskBreachGauge } from "../../apps/terminal/web/src/riskBreachGauge.js";
import { computeRiskBurnRate } from "../../apps/terminal/web/src/riskBurnRate.js";
import { computeNotionalFromRiskPct, computeOrderTicketPreview } from "../../apps/terminal/web/src/orderPreview.js";
import { MAX_RISK_HISTORY, computeRiskDelta, parseStoredRiskHistory, removeRiskHistory, upsertRiskHistory } from "../../apps/terminal/web/src/riskHistory.js";

export async function runOrderPreviewUXCheck(): Promise<string> {
  const fxBuy = computeOrderTicketPreview({
    side: "buy",
    entryPrice: 1.1,
    notional: "10000",
    quantity: "",
    useBracket: true,
    tpPct: "3.0",
    slPct: "1.5",
    dailyHeadroom: 500,
    notionalCap: 20000,
  });
  const sellOver = computeOrderTicketPreview({
    side: "sell",
    entryPrice: 100,
    notional: "1000",
    quantity: "300",
    useBracket: true,
    tpPct: "1.0",
    slPct: "1.0",
    dailyHeadroom: 200,
    notionalCap: 25000,
  });
  const noBracket = computeOrderTicketPreview({
    side: "buy",
    entryPrice: 50000,
    notional: "5,000",
    quantity: "",
    useBracket: false,
    tpPct: "2",
    slPct: "1",
    dailyHeadroom: 500,
  });
  if (
    fxBuy.priceDecimals !== 5 ||
    fxBuy.tpPrice !== 1.133 ||
    fxBuy.slPrice !== 1.0835 ||
    Math.abs(fxBuy.estRoundTripFeeUsd - 8) > 1e-6 ||
    Math.abs(fxBuy.netRewardUsd - 292) > 1e-6 ||
    Math.abs(fxBuy.netRiskUsd - 158) > 1e-6 ||
    fxBuy.rrTier !== "strong" ||
    fxBuy.exceedsHeadroom ||
    fxBuy.exceedsNotionalCap ||
    sellOver.effectiveNotional !== 30000 ||
    sellOver.tpPrice !== 99 ||
    sellOver.slPrice !== 101 ||
    sellOver.rrTier !== "poor" ||
    !sellOver.exceedsHeadroom ||
    !sellOver.exceedsNotionalCap ||
    noBracket.effectiveNotional !== 5000 ||
    Math.abs(noBracket.estRoundTripFeeUsd - 4) > 1e-6 ||
    noBracket.tpPrice !== null ||
    noBracket.slPrice !== null ||
    noBracket.rrTier !== "invalid" ||
    noBracket.exceedsHeadroom
  ) {
    throw new Error(`Unexpected OrderPreviewUX result: ${JSON.stringify({ fxBuy, sellOver, noBracket })}`);
  }
  return `fx5dp=${fxBuy.tpPrice}/${fxBuy.slPrice} rtFee=$${fxBuy.estRoundTripFeeUsd.toFixed(2)} netTP=$${fxBuy.netRewardUsd.toFixed(0)} netSL=$${fxBuy.netRiskUsd.toFixed(0)} tier=${fxBuy.rrTier} warns=ok`;
}

export async function runGraduationUXCheck(): Promise<string> {
  const ready = evaluateBrokerGraduation({
    closedTrades: 28,
    wins: 17,
    profitFactor: 1.82,
    profitFactorIsInfinite: false,
    edgeScore: 64.2,
    dailyLossPctUsed: 12,
    maxLossPctUsed: 24,
    breached: null,
    killSwitchOn: false,
    pausedEndpointsCount: 0,
    maxDailyLoss: 2000,
    maxPositionNotional: 10000,
  });
  const blocked = evaluateBrokerGraduation({
    closedTrades: 40,
    wins: 28,
    profitFactor: 2.5,
    profitFactorIsInfinite: false,
    edgeScore: 78,
    dailyLossPctUsed: 10,
    maxLossPctUsed: 15,
    breached: null,
    killSwitchOn: true,
    pausedEndpointsCount: 0,
    maxDailyLoss: 2000,
    maxPositionNotional: 10000,
  });
  const fresh = evaluateBrokerGraduation({
    closedTrades: Number.NaN,
    wins: 0,
    profitFactor: null,
    profitFactorIsInfinite: false,
    edgeScore: null,
    dailyLossPctUsed: 0,
    maxLossPctUsed: 0,
    breached: null,
    killSwitchOn: false,
    pausedEndpointsCount: 0,
    unlimitedPositionSize: true,
    noDailyLossLimit: true,
  });
  const breach = evaluateBrokerGraduation({
    closedTrades: 25,
    wins: 15,
    profitFactor: 1.4,
    profitFactorIsInfinite: false,
    edgeScore: 55,
    dailyLossPctUsed: 95,
    maxLossPctUsed: 40,
    breached: "daily-loss",
    killSwitchOn: false,
    pausedEndpointsCount: 1,
    maxDailyLoss: 2000,
  });
  if (
    ready.score !== 100 ||
    ready.tier !== "ready" ||
    ready.passedCount !== 6 ||
    ready.criticalBlocked ||
    blocked.tier !== "blocked" ||
    !blocked.criticalBlocked ||
    fresh.tier !== "building" ||
    fresh.score !== 35 ||
    fresh.criticalBlocked ||
    breach.tier !== "blocked" ||
    !breach.criticalBlocked
  ) {
    throw new Error(`Unexpected GraduationUX result: ${JSON.stringify({ ready, blocked, fresh, breach })}`);
  }
  return `ready=${ready.score}%(${ready.passedCount}/6) killBlock=ok breachBlock=ok fresh=${fresh.score}%(${fresh.tier})`;
}

export async function runRiskSizeUXCheck(): Promise<string> {
  const base = computeNotionalFromRiskPct(100000, 1, 2);
  const cappedRail = computeNotionalFromRiskPct(100000, 1, 2, 25000);
  const cappedEq = computeNotionalFromRiskPct(100000, 2, 0.5);
  const badSl = computeNotionalFromRiskPct(100000, 1, 0);
  const badEq = computeNotionalFromRiskPct(Number.NaN, 1, 2);
  if (
    !base.valid || base.notionalUsd !== 50000 || base.cappedByGuardrail || base.cappedByEquity ||
    !cappedRail.valid || cappedRail.notionalUsd !== 25000 || !cappedRail.cappedByGuardrail ||
    !cappedEq.valid || cappedEq.notionalUsd !== 100000 || !cappedEq.cappedByEquity ||
    badSl.valid || badSl.notionalUsd !== 0 ||
    badEq.valid || badEq.notionalUsd !== 0
  ) {
    throw new Error(`Unexpected RiskSizeUX result: ${JSON.stringify({ base, cappedRail, cappedEq, badSl, badEq })}`);
  }
  return `1%@2%SL=$${base.notionalUsd} railCap=$${cappedRail.notionalUsd} eqCap=$${cappedEq.notionalUsd} guards=ok`;
}

export async function runRiskHistUXCheck(): Promise<string> {
  let list = upsertRiskHistory([], {
    id: "r1", at: "2026-12-26T00:00:00Z", mode: "static-initial",
    winRate: 0.55, avgWinR: 1.8, tradesPerDay: 3, riskPct: 1,
    passProb: 0.9, blownProb: 0.05, payoutProb: 0.95, evTotal: 10000,
  });
  for (let i = 2; i <= 7; i += 1) {
    list = upsertRiskHistory(list, {
      id: `r${i}`, at: "2026-12-26T00:00:00Z", mode: "trailing-realized-eod",
      winRate: 0.5 + i * 0.01, avgWinR: 1.8, tradesPerDay: 3, riskPct: 1,
      passProb: 0.8 + i * 0.01, blownProb: 0.5, payoutProb: 0.6, evTotal: 5000 + i * 1000,
    });
  }
  const deduped = upsertRiskHistory(list, {
    id: "r7b", at: "2026-12-26T00:05:00Z", mode: "trailing-realized-eod",
    winRate: 0.57, avgWinR: 1.8, tradesPerDay: 3, riskPct: 1,
    passProb: 0.92, blownProb: 0.4, payoutProb: 0.7, evTotal: 15000,
  });
  const delta = computeRiskDelta(deduped[0], deduped[1]);
  const afterDel = removeRiskHistory(deduped, "r7b");
  const corrupt = parseStoredRiskHistory("{bad json");
  if (
    list.length !== MAX_RISK_HISTORY ||
    deduped.length !== MAX_RISK_HISTORY ||
    deduped[0].id !== "r7b" ||
    Math.abs(delta.evTotalUsd - 4000) > 1e-6 ||
    afterDel.length !== MAX_RISK_HISTORY - 1 ||
    corrupt.length !== 0
  ) {
    throw new Error(`Unexpected RiskHistUX result: ${JSON.stringify({ len: list.length, dLen: deduped.length, delta, afterDel: afterDel.length, corrupt })}`);
  }
  return `cap=${MAX_RISK_HISTORY} dedupe=ok dEV=+$${delta.evTotalUsd} corrupt=0`;
}

export async function runRiskRuinUXCheck(): Promise<string> {
  const opt = computeRiskOfRuin({ winRate: 0.54, avgWinR: 1.8, avgLossR: 1, riskPerTradePct: 1, maxDrawdownPct: 10 });
  const exactCoin = computeRiskOfRuin({ winRate: 0.6, avgWinR: 1, avgLossR: 1, riskPerTradePct: 2, maxDrawdownPct: 10 }); // U=5, (0.4/0.6)^5 = 13.1687%
  const negEv = computeRiskOfRuin({ winRate: 0.3, avgWinR: 1.5, avgLossR: 1, riskPerTradePct: 1, maxDrawdownPct: 10 });
  const invalid = computeRiskOfRuin({ winRate: Number.NaN, avgWinR: 1.8, riskPerTradePct: 1, maxDrawdownPct: 10 });
  const aOk = evaluateDrawdownAlerts(25, 40);
  const aWarn = evaluateDrawdownAlerts(65, 20);
  const aCrit = evaluateDrawdownAlerts(15, 85);
  const expectedCoin = Math.pow(0.4 / 0.6, 5) * 100;
  if (
    !opt.valid ||
    opt.tier !== "optimal" ||
    opt.riskOfRuinPct >= 1 ||
    opt.halfKellyPct <= 10 ||
    Math.abs(exactCoin.riskOfRuinPct - expectedCoin) > 0.05 ||
    negEv.tier !== "negative_ev" ||
    negEv.riskOfRuinPct !== 100 ||
    negEv.fullKellyPct !== 0 ||
    invalid.valid ||
    aOk.level !== "ok" ||
    aWarn.level !== "warning" ||
    aCrit.level !== "critical"
  ) {
    throw new Error(`Unexpected RiskRuinUX result: ${JSON.stringify({ opt, exactCoin, negEv, invalid, aOk, aWarn, aCrit })}`);
  }
  return `optRoR=${opt.riskOfRuinPct.toFixed(2)}% halfKelly=${opt.halfKellyPct.toFixed(1)}% coinParity=${exactCoin.riskOfRuinPct.toFixed(2)}% ddAlerts=ok`;
}

export async function runExposureGuardUXCheck(): Promise<string> {
  const pos = [
    { symbol: "BTCUSDT", quantity: 0.9, marketValue: 45000, currentPrice: 50000 },
    { symbol: "FX:EURUSD", quantity: 10000, currentPrice: 1.07 },
  ];
  const addBlock = evaluateCombinedExposure({
    positions: pos,
    symbol: "BTCUSDT",
    side: "buy",
    draftNotionalUsd: 10000,
    notionalCapUsd: 50000,
    dailyHeadroomUsd: 5000,
  });
  const reduceOk = evaluateCombinedExposure({
    positions: pos,
    symbol: "BTCUSDT",
    side: "sell",
    draftNotionalUsd: 20000,
    notionalCapUsd: 50000,
    dailyHeadroomUsd: 100,
  });
  const warn = evaluateCombinedExposure({
    positions: pos,
    symbol: "EURUSD",
    side: "buy",
    draftNotionalUsd: 32000,
    notionalCapUsd: 50000,
  });
  if (
    addBlock.existingSymbolNotional !== 45000 ||
    addBlock.projectedSymbolNotional !== 55000 ||
    !addBlock.exceedsCap ||
    addBlock.severity !== "blocked" ||
    addBlock.remainingCapUsd !== 5000 ||
    !reduceOk.isReducing ||
    reduceOk.exceedsCap ||
    reduceOk.projectedSymbolNotional !== 25000 ||
    warn.existingSymbolNotional !== 10700 ||
    warn.severity !== "warning"
  ) {
    throw new Error(`Unexpected ExposureGuardUX result: ${JSON.stringify({ addBlock, reduceOk, warn })}`);
  }
  return `add=$45K+$10K->$55K(blocked) reduce=$25K(ok) fxMatch=85%(warn)`;
}

export async function runPayoutTrackUXCheck(): Promise<string> {
  const close = computePayoutTracker({ startingEquity: 100000, currentEquity: 107500, profitTargetPct: 10, maxHeadroomUsd: 10000 });
  const passed = computePayoutTracker({ startingEquity: 100000, currentEquity: 112000, profitTargetPct: 10, maxHeadroomUsd: 12000 });
  const under = computePayoutTracker({ startingEquity: 100000, currentEquity: 98000, profitTargetPct: 10, maxHeadroomUsd: 8000 });
  const nanSafe = computePayoutTracker({ startingEquity: Number.NaN, currentEquity: Number.NaN, profitTargetPct: -5, maxHeadroomUsd: -10 });
  if (
    close.tier !== "close" ||
    Math.abs(close.progressPct - 75) > 0.01 ||
    close.remainingToTargetUsd !== 2500 ||
    close.estimatedPayoutUsd !== 6000 ||
    close.bufferToTargetRatio !== 1 ||
    !passed.passed ||
    passed.tier !== "passed" ||
    under.tier !== "underwater" ||
    under.barPct !== 0 ||
    under.estimatedPayoutUsd !== 0 ||
    !Number.isFinite(nanSafe.targetUsd)
  ) {
    throw new Error(`Unexpected PayoutTrackUX result: ${JSON.stringify({ close, passed, under, nanSafe })}`);
  }
  return `close=75%(rem=$2500 est=$6000) passed=ok underwater=ok nanSafe=ok`;
}

export async function runRiskResetUXCheck(): Promise<string> {
  const safe = computeDailyResetBudget({
    nowMs: Date.parse("2026-12-26T18:30:15.000Z"),
    dailyHeadroomUsd: 5000,
    equity: 100000,
    maxRiskPerTradePct: 1,
    plannedTradesRemaining: 3,
  });
  const caution = computeDailyResetBudget({
    nowMs: Date.parse("2026-12-26T22:00:00.000Z"),
    dailyHeadroomUsd: 1800,
    equity: 100000,
    maxRiskPerTradePct: 1,
  });
  const locked = computeDailyResetBudget({
    nowMs: Date.parse("2026-12-26T23:59:00.000Z"),
    dailyHeadroomUsd: 0,
    equity: 95000,
    maxRiskPerTradePct: 1,
  });
  const nanSafe = computeDailyResetBudget({
    nowMs: Number.NaN,
    dailyHeadroomUsd: -50,
    equity: Number.NaN,
    maxRiskPerTradePct: -1,
  });
  if (
    safe.formattedCountdown !== "05:29:45" ||
    safe.oneRBudgetUsd !== 1000 ||
    safe.remainingTradesAt1R !== 5 ||
    Math.abs(safe.perTradeCapUsd - 5000 / 3) > 0.01 ||
    safe.tier !== "safe" ||
    caution.tier !== "caution" ||
    caution.remainingTradesAt1R !== 1 ||
    locked.tier !== "locked" ||
    locked.formattedCountdown !== "00:01:00" ||
    nanSafe.tier !== "locked"
  ) {
    throw new Error(`Unexpected RiskResetUX result: ${JSON.stringify({ safe, caution, locked, nanSafe })}`);
  }
  return `utc=05:29:45 1R=$1000 left=5(safe) caution=1 locked=00:01:00`;
}

export async function runRiskConsistUXCheck(): Promise<string> {
  const passGate = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 250 },
  ]);
  const breachGate = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 600 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 400 },
  ]);
  const lossGate = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 300 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: -500 },
  ]);
  if (
    passGate.status !== "pass" ||
    !passGate.payoutEligible ||
    passGate.extraProfitNeededUsd !== 0 ||
    breachGate.status !== "breach" ||
    breachGate.payoutEligible ||
    Math.abs(breachGate.extraProfitNeededUsd - 1000) > 1e-6 ||
    lossGate.status !== "no_profit" ||
    Math.abs(lossGate.extraProfitNeededUsd - 1200) > 1e-6
  ) {
    throw new Error(
      `Unexpected RiskConsistUX: pass=${JSON.stringify(passGate)} breach=${JSON.stringify(breachGate)} loss=${JSON.stringify(lossGate)}`,
    );
  }
  return `pass=25%(need=$0) breach=60%(need=+$1000) lossNet=-$200(need=+$1200)`;
}

export async function runRiskDaysUXCheck(): Promise<string> {
  const nowMs = Date.parse("2026-12-04T15:00:00Z");
  const trades = [
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 100 },
    { status: "closed", closedAt: "2026-12-01T18:00:00Z", netPnl: 50 }, // same UTC day deduped
    { status: "closed", closedAt: "2026-12-02T12:00:00Z", netPnl: 80 },
    { status: "open", openedAt: "2026-12-04T09:00:00Z" },
    { status: "closed", closedAt: "not-a-date", openedAt: "" },
  ];
  const inProg = evaluateChallengeTradingDays({
    trades,
    minTradingDays: 4,
    nowMs,
    profitTargetMet: true,
    consistencyPassed: true,
  });
  const ready = evaluateChallengeTradingDays({
    trades: [...trades, { status: "closed", closedAt: "2026-12-03T11:00:00Z", netPnl: 60 }],
    minTradingDays: 4,
    nowMs,
    profitTargetMet: true,
    consistencyPassed: true,
  });
  const empty = evaluateChallengeTradingDays({ trades: [], minTradingDays: -2, nowMs });
  if (
    inProg.completedDays !== 3 ||
    inProg.remainingDays !== 1 ||
    !inProg.todayActive ||
    inProg.status !== "in_progress" ||
    inProg.challengeReady ||
    ready.completedDays !== 4 ||
    !ready.daysMet ||
    !ready.challengeReady ||
    ready.status !== "ready" ||
    empty.minTradingDays !== 4 ||
    empty.status !== "not_started"
  ) {
    throw new Error(
      `Unexpected RiskDaysUX: inProg=${JSON.stringify(inProg)} ready=${JSON.stringify(ready)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `inProg=3/4(rem=1d,today=ok) ready=4/4(challengeReady=ok) badMinFallback=4`;
}

export async function runGuardTrendUXCheck(): Promise<string> {
  const mkRun = (id: string, hour: number, action: string, rule?: string, role: "execution" | "risk-officer" = "execution") => ({
    id,
    startedAt: `2026-12-26T${String(hour).padStart(2, "0")}:00:00Z`,
    symbol: "BTCUSDT",
    trigger: "auto",
    providerUsed: "gemini",
    modelUsed: "gemini-2.5-flash",
    finalAction: action,
    stages: rule
      ? [
          {
            role,
            title: role,
            status: "blocked",
            summary: rule,
            thoughts: [],
            toolCalls: [],
            data:
              role === "execution"
                ? { ok: false, signalRecord: { guardrailFailed: rule } }
                : { reasons: [`${rule}: limit reached`] },
          },
        ]
      : [],
  });
  const tightening = computeGuardrailTrend([
    mkRun("1", 1, "executed"),
    mkRun("2", 2, "executed"),
    mkRun("3", 3, "blocked", "duplicateSignal"),
    mkRun("4", 4, "blocked", "duplicateSignal"),
    mkRun("5", 5, "blocked", "daily-loss", "risk-officer"),
    mkRun("6", 6, "hold"),
  ]);
  const easing = computeGuardrailTrend([
    mkRun("1", 1, "blocked", "maxPositionSize"),
    mkRun("2", 2, "blocked", "maxPositionSize"),
    mkRun("3", 3, "executed"),
    mkRun("4", 4, "executed"),
  ]);
  const tiny = computeGuardrailTrend([mkRun("1", 1, "blocked", "killSwitch")]);
  if (
    tightening.direction !== "tightening" ||
    tightening.topRules[0]?.rule !== "duplicateSignal" ||
    tightening.topRules[0]?.count !== 2 ||
    tightening.topRules[1]?.rule !== "daily-loss" ||
    easing.direction !== "easing" ||
    tiny.direction !== "insufficient" ||
    tiny.blockedRuns !== 1
  ) {
    throw new Error(
      `Unexpected GuardTrendUX: tight=${JSON.stringify(tightening)} ease=${JSON.stringify(easing)} tiny=${JSON.stringify(tiny)}`,
    );
  }
  return `tight=${Math.round(tightening.earlierBlockRatePct ?? 0)}%->${Math.round(tightening.recentBlockRatePct ?? 0)}% top=duplicateSignal(2),daily-loss(1) ease=ok tiny=insufficient`;
}

export async function runRiskReadyUXCheck(): Promise<string> {
  const passPayout = computePayoutTracker({
    startingEquity: 100_000,
    currentEquity: 110_000,
    profitTargetPct: 10,
    maxHeadroomUsd: 10_000,
  });
  const pendingPayout = computePayoutTracker({
    startingEquity: 100_000,
    currentEquity: 105_000,
    profitTargetPct: 10,
    maxHeadroomUsd: 10_000,
  });
  const passConsist = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 2500 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 2500 },
    { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 2500 },
    { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 2500 },
  ]);
  const breachConsist = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 6000 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 4000 },
  ]);
  const metDays = evaluateChallengeTradingDays({
    trades: [
      { status: "closed", closedAt: "2026-12-01T10:00:00Z" },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z" },
      { status: "closed", closedAt: "2026-12-03T10:00:00Z" },
      { status: "closed", closedAt: "2026-12-04T10:00:00Z" },
    ],
    minTradingDays: 4,
  });
  const ready = buildRiskPayoutChecklist({ payout: passPayout, consistency: passConsist, tradingDays: metDays });
  const pending = buildRiskPayoutChecklist({ payout: pendingPayout, consistency: passConsist, tradingDays: metDays });
  const breachBlock = buildRiskPayoutChecklist({ payout: passPayout, consistency: breachConsist, tradingDays: metDays });
  const killBlock = buildRiskPayoutChecklist({ payout: passPayout, consistency: passConsist, tradingDays: metDays, killSwitchArmed: true });
  if (
    !ready.payoutReady ||
    ready.passedCount !== 3 ||
    pending.overallStatus !== "in_progress" ||
    pending.passedCount !== 2 ||
    breachBlock.overallStatus !== "blocked" ||
    breachBlock.blockerReason !== "consistency-breach" ||
    killBlock.overallStatus !== "blocked" ||
    killBlock.blockerReason !== "kill-switch"
  ) {
    throw new Error(
      `Unexpected RiskReadyUX: ready=${JSON.stringify(ready)} pending=${JSON.stringify(pending)} breach=${JSON.stringify(breachBlock)} kill=${JSON.stringify(killBlock)}`,
    );
  }
  return `ready=3/3 pending=2/3 breach=blocked kill=blocked`;
}

export async function runRiskGaugeUXCheck(): Promise<string> {
  const safe = evaluateRiskBreachGauge({
    currentEquity: 100_000,
    dailyFloor: 95_000,
    dailyHeadroom: 5_000,
    dailyLossLimit: 5_000,
    dailyLossPctUsed: 20,
    maxFloor: 90_000,
    maxHeadroom: 10_000,
    maxLossLimit: 10_000,
    maxLossPctUsed: 10,
    breached: null,
  });
  const crit = evaluateRiskBreachGauge({
    currentEquity: 96_000,
    dailyFloor: 95_000,
    dailyHeadroom: 1_000,
    dailyLossLimit: 5_000,
    dailyLossPctUsed: 80,
    maxFloor: 90_000,
    maxHeadroom: 6_000,
    maxLossLimit: 10_000,
    maxLossPctUsed: 40,
    breached: null,
  });
  const br = evaluateRiskBreachGauge({
    currentEquity: 94_500,
    dailyFloor: 95_000,
    dailyHeadroom: -500,
    dailyLossLimit: 5_000,
    dailyLossPctUsed: Number.NaN,
    maxFloor: 90_000,
    maxHeadroom: 4_500,
    maxLossLimit: 10_000,
    maxLossPctUsed: 55,
    breached: "daily-loss",
  });
  if (
    safe.tier !== "safe" ||
    safe.bindingConstraint !== "daily" ||
    Math.abs((safe.tightestDropPct ?? 0) - 5.0) > 1e-6 ||
    crit.tier !== "critical" ||
    crit.dailyTier !== "critical" ||
    crit.maxTier !== "safe" ||
    br.tier !== "breached" ||
    br.dailyBufferUsd !== 0 ||
    br.dailyPctUsed !== 100
  ) {
    throw new Error(`Unexpected RiskGaugeUX: safe=${JSON.stringify(safe)} crit=${JSON.stringify(crit)} br=${JSON.stringify(br)}`);
  }
  return `safe=5.00%(daily) crit=80%(daily) breach=clamped(100%,$0)`;
}

export async function runRiskBurnUXCheck(): Promise<string> {
  const mk = (day: number, netPnl: number, status = "closed") => ({
    status,
    netPnl,
    closedAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  });
  const crit = computeRiskBurnRate({
    trades: [
      mk(1, -1000),
      mk(2, -1000),
      mk(3, -2000), // worst recent
      mk(4, 500), // win ignored
      mk(5, -5000, "open"), // open ignored
    ],
    dailyHeadroomUsd: 2600,
  });
  // avg = (1000 + 1000 + 2000)/3 = 1333.33 -> floor(2600/1333.33)=1 (critical), worst=2000 -> floor=1
  const none = computeRiskBurnRate({ trades: [mk(1, 300), mk(2, 0)], dailyHeadroomUsd: 5000 });
  const br = computeRiskBurnRate({ trades: [mk(1, -200)], dailyHeadroomUsd: 5000, breached: "daily-loss" });
  if (
    crit.sampleCount !== 3 ||
    crit.lossesLeftAvg !== 1 ||
    crit.lossesLeftWorst !== 1 ||
    crit.tier !== "critical" ||
    none.tier !== "no_losses" ||
    none.lossesLeftAvg !== null ||
    br.tier !== "breached" ||
    br.lossesLeftAvg !== 0
  ) {
    throw new Error(`Unexpected RiskBurnUX: crit=${JSON.stringify(crit)} none=${JSON.stringify(none)} br=${JSON.stringify(br)}`);
  }
  return `crit=1left(avg=$1333,worst=$2000) noLoss=ok breach=0left`;
}
