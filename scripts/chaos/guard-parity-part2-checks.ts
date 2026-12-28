/**
 * Hysteresis, precision, margin & 3-session replay guard parity checks (Checks 26-29)
 * split from `scripts/chaos/guard-parity-checks.ts` (Wave 78, Cycle 453).
 */
import { join } from "node:path";
import {
  DEFAULT_REGIME_CONFIRM_BARS,
  MARKET_VIEW_HALF_LIFE_DAYS,
  computeRecencyWeight,
  evaluateIntradayHwmThrottle,
  evaluateMarginLiquidationGuard,
  evaluateQuoteFreshnessGuard,
  evaluateSpreadAndGapGuard,
  evaluateTimeStopExit,
  findSupersededMemoryIds,
  rankAgentMemories,
  resolveDefaultMaxHoldMs,
  resolveMaxLeverage,
  resolveRegimeSequenceWithHysteresis,
  stepRegimeHysteresis,
} from "../../packages/llm-router/src/index.js";
import {
  computeCarryCostUsd,
  createPersistentSimulator,
  normalizeOrderPrecision,
  roundPriceToTick,
} from "../../packages/engines/execution/src/persistent-simulator.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runGuardParityPart2Checks(tempRoot: string): Promise<ChaosCheckEntry[]> {
  // Extra Check 26: Cross-Platform Regime-Transition Hysteresis & Anti-Whipsaw Confirmation (TS == Kotlin)
  let hysteresisPassed = false;
  let hysteresisDetail = "";
  try {
    const seq = [
      "trending",
      "choppy_range",
      "trending",
      "choppy_range",
      "choppy_range",
      "trending",
      "choppy_range",
      "trending",
      "volatility_spike",
      "trending",
      "trending",
    ] as const;
    const res = resolveRegimeSequenceWithHysteresis(seq, DEFAULT_REGIME_CONFIRM_BARS);
    const expected = [
      "trending",
      "trending",
      "trending",
      "trending",
      "choppy_range",
      "choppy_range",
      "choppy_range",
      "choppy_range",
      "volatility_spike",
      "volatility_spike",
      "trending",
    ];
    const oneBar = stepRegimeHysteresis({
      confirmedRegime: "trending",
      candidateRegime: "trending",
      candidateStreak: 0,
      observedRegime: "choppy_range",
      confirmBars: 2,
    });
    if (
      DEFAULT_REGIME_CONFIRM_BARS !== 2 ||
      res.transitionsCount !== 3 ||
      res.whipsawSuppressedCount !== 5 ||
      res.finalRegime !== "trending" ||
      JSON.stringify(res.regimes) !== JSON.stringify(expected) ||
      oneBar.transitioned ||
      !oneBar.whipsawSuppressed ||
      oneBar.candidateStreak !== 1
    ) {
      throw new Error(`Hysteresis mismatch: ${JSON.stringify({ res, oneBar })}`);
    }
    hysteresisPassed = true;
    hysteresisDetail = `confirm=2bars transitions=3 suppressed=5 spikeImmediate=ok aftershockGuard=ok final=trending.`;
  } catch (e) {
    hysteresisDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 27: Cross-Platform Asset-Class Tick-Size, Lot-Step & Min-Notional Precision Guard (TS == Kotlin)
  let precisionPassed = false;
  let precisionDetail = "";
  try {
    const btc = normalizeOrderPrecision("BTCUSDT", 0.12349, 50_000.126);
    const btcMin = normalizeOrderPrecision("BTCUSDT", 0.00015, 50_000.0);
    const btcZero = normalizeOrderPrecision("BTCUSDT", 0.00009, 50_000.0);
    const btcExact = normalizeOrderPrecision("BTCUSDT", 0.0003, 50_000.0);
    const fxHalfUp = roundPriceToTick("EURUSD", 1.098765);
    const fx = normalizeOrderPrecision("EURUSD", 259.9, 1.098764);
    const fxZero = normalizeOrderPrecision("EURUSD", 99.0, 1.1);
    const xau = normalizeOrderPrecision("OANDA:XAUUSD", 1.999, 2_543.785);
    const aapl = normalizeOrderPrecision("AAPL", 4.75, 190.124);
    const aaplZero = normalizeOrderPrecision("AAPL", 0.9, 190.0);
    const aaplMin = normalizeOrderPrecision("AAPL", 1.0, 9.99);
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
    if (
      !btc.allowed ||
      !near(btc.roundedPrice, 50_000.13) ||
      !near(btc.roundedQuantity, 0.1234) ||
      !near(btc.notionalUsd, 6_170.016042) ||
      btcMin.allowed || btcMin.reason !== "MIN_NOTIONAL_VIOLATION" || !near(btcMin.notionalUsd, 5.0) ||
      btcZero.allowed || btcZero.reason !== "LOT_STEP_BELOW_MIN" ||
      !btcExact.allowed || !near(btcExact.roundedQuantity, 0.0003) ||
      !near(fxHalfUp, 1.09877) ||
      !fx.allowed || !near(fx.roundedQuantity, 200) || !near(fx.roundedPrice, 1.09876) || !near(fx.notionalUsd, 219.752) ||
      fxZero.allowed || fxZero.reason !== "LOT_STEP_BELOW_MIN" ||
      !xau.allowed || !near(xau.roundedQuantity, 1.99) || !near(xau.roundedPrice, 2_543.79) || !near(xau.notionalUsd, 5_062.1421) ||
      !aapl.allowed || !near(aapl.roundedQuantity, 4) || !near(aapl.roundedPrice, 190.12) || !near(aapl.notionalUsd, 760.48) ||
      aaplZero.allowed || aaplZero.reason !== "LOT_STEP_BELOW_MIN" ||
      aaplMin.allowed || aaplMin.reason !== "MIN_NOTIONAL_VIOLATION"
    ) {
      throw new Error(`Precision vector mismatch: ${JSON.stringify({ btc, btcMin, btcExact, fxHalfUp, fx, xau, aapl })}`);
    }
    const precDb = join(tempRoot, "precision-sim.db");
    const precSim = createPersistentSimulator({
      id: "prec-sim",
      dbPath: precDb,
      startingEquity: 100_000,
      defaultFillPrice: 100,
      currency: "USD",
      enableInstrumentPrecision: true,
    });
    try {
      let lotRejected = false;
      let minRejected = false;
      try {
        await precSim.placeOrder({
          clientOrderId: "prec-lot",
          symbol: "AAPL",
          side: "buy",
          type: "market",
          quantity: 0.9,
          referencePrice: 190,
          timeInForce: "gtc",
        });
      } catch (err) {
        lotRejected = err instanceof Error && err.message.includes("LOT_STEP_BELOW_MIN");
      }
      try {
        await precSim.placeOrder({
          clientOrderId: "prec-min",
          symbol: "BTCUSDT",
          side: "buy",
          type: "market",
          quantity: 0.0001,
          referencePrice: 50_000,
          timeInForce: "gtc",
        });
      } catch (err) {
        minRejected = err instanceof Error && err.message.includes("MIN_NOTIONAL_VIOLATION");
      }
      const xauOrd = await precSim.placeOrder({
        clientOrderId: "prec-xau",
        symbol: "OANDA:XAUUSD",
        side: "buy",
        type: "market",
        quantity: 1.999,
        referencePrice: 2_543.785,
        timeInForce: "gtc",
      });
      if (!lotRejected || !minRejected || !near(xauOrd.filledQuantity, 1.99) || !near(xauOrd.filledAvgPrice ?? 0, 2_543.79)) {
        throw new Error(`Simulator precision guard mismatch: ${JSON.stringify({ lotRejected, minRejected, xauOrd })}`);
      }
    } finally {
      precSim.closeDb();
    }
    precisionPassed = true;
    precisionDetail = `btc=0.1234@50000.13 fx=200@1.09876 xau=1.99@2543.79 aapl=4@190.12 halfUp=1.09877 rejects=ok(min/lot).`;
  } catch (e) {
    precisionDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 28: Cross-Platform Margin-Call & Liquidation-Buffer Pre-Trade Guard (TS == Kotlin)
  let marginPassed = false;
  let marginDetail = "";
  try {
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
    const openBook = [
      { symbol: "BTCUSDT", notionalUsd: 30_000 },
      { symbol: "OANDA:XAUUSD", notionalUsd: 25_000 },
    ];
    const ok = evaluateMarginLiquidationGuard({
      equity: 25_000,
      symbol: "EURUSD",
      proposedNotionalUsd: 50_000,
      positions: openBook,
    });
    const noFree = evaluateMarginLiquidationGuard({
      equity: 18_000,
      symbol: "AAPL",
      proposedNotionalUsd: 10_000,
      positions: openBook,
    });
    const marginCall = evaluateMarginLiquidationGuard({
      equity: 7_500,
      symbol: "EURUSD",
      proposedNotionalUsd: 1_000,
      positions: openBook,
    });
    const levCap = evaluateMarginLiquidationGuard({
      equity: 50_000,
      symbol: "BTCUSDT",
      proposedNotionalUsd: 10_000,
      positions: [],
      requestedLeverage: 5,
    });
    const exactFit = evaluateMarginLiquidationGuard({
      equity: 20_000,
      symbol: "AAPL",
      proposedNotionalUsd: 40_000,
      positions: [],
    });
    if (
      !near(resolveMaxLeverage("BTCUSDT"), 3) ||
      !near(resolveMaxLeverage("OANDA:XAUUSD"), 5) ||
      !near(resolveMaxLeverage("EURUSD"), 10) ||
      !near(resolveMaxLeverage("AAPL"), 2) ||
      !ok.allowed ||
      !near(ok.usedInitialMarginUsd, 15_000) ||
      !near(ok.requiredInitialMarginUsd, 5_000) ||
      !near(ok.projectedInitialMarginUsd, 20_000) ||
      !near(ok.projectedMaintenanceMarginUsd, 10_000) ||
      !near(ok.freeMarginUsd, 10_000) ||
      !near(ok.projectedFreeMarginUsd, 5_000) ||
      !near(ok.liquidationBufferPct, 60) ||
      !near(ok.projectedMarginLevelPct ?? 0, 125) ||
      noFree.allowed || noFree.reason !== "INSUFFICIENT_FREE_MARGIN" || !near(noFree.projectedFreeMarginUsd, -2_000) ||
      marginCall.allowed || marginCall.reason !== "MARGIN_CALL_ACTIVE" ||
      levCap.allowed || levCap.reason !== "LEVERAGE_CAP_EXCEEDED" ||
      !exactFit.allowed || !near(exactFit.projectedFreeMarginUsd, 0) || !near(exactFit.liquidationBufferPct, 50)
    ) {
      throw new Error(`Margin guard mismatch: ${JSON.stringify({ ok, noFree, marginCall, levCap, exactFit })}`);
    }
    marginPassed = true;
    marginDetail = `caps=3/5/10/2x maint=50% free=$5K buf=60% lvl=125% rejects=ok(free/call/lev).`;
  } catch (e) {
    marginDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 29: End-to-End 3-Session Decision Pipeline & 5-Layer Memory Replay Audit (TS == Kotlin)
  let e2eReplayPassed = false;
  let e2eReplayDetail = "";
  try {
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
    const s1Start = 1_797_976_740_000;
    const s1After = 1_797_983_940_000;
    const s2Start = 1_798_041_600_000;
    const s2Mid = 1_798_063_200_000;
    const s3NextDay = 1_798_128_000_000;
    const dayMs = 86_400_000;

    const stale = evaluateQuoteFreshnessGuard({
      timeframe: "15m",
      quoteTimestampMs: s1Start - 301_000,
      nowMs: s1Start,
    });
    const spread = evaluateSpreadAndGapGuard({
      symbol: "BTCUSDT",
      bid: 49_900,
      ask: 50_050,
    });
    const hyst = resolveRegimeSequenceWithHysteresis(
      ["trending", "choppy_range", "trending", "volatility_spike", "trending", "trending"],
      2,
    );
    const prec = normalizeOrderPrecision("BTCUSDT", 0.20009, 50_000.126);
    const margin = evaluateMarginLiquidationGuard({
      equity: 100_000,
      symbol: "BTCUSDT",
      proposedNotionalUsd: prec.notionalUsd,
      positions: [],
    });

    const btcCarry = computeCarryCostUsd({
      symbol: "BTCUSDT",
      side: "buy",
      notionalUsd: 10_000,
      fromMs: s1After,
      toMs: s2Start,
    });
    const xauCarry = computeCarryCostUsd({
      symbol: "OANDA:XAUUSD",
      side: "buy",
      notionalUsd: 10_000,
      fromMs: s1Start,
      toMs: s2Mid,
    });
    const tsExit = evaluateTimeStopExit({
      openedAtMs: s1Start,
      nowMs: s1Start + 18_000_000,
      maxHoldMs: resolveDefaultMaxHoldMs("15m"),
      unrealizedR: 0.2,
      minProgressR: 0.5,
    });
    const tsRunner = evaluateTimeStopExit({
      openedAtMs: s1Start,
      nowMs: s1Start + 18_000_000,
      maxHoldMs: resolveDefaultMaxHoldMs("15m"),
      unrealizedR: 1.2,
      minProgressR: 0.5,
    });
    const hwmThrottled = evaluateIntradayHwmThrottle({
      equity: 97_400,
      intradayHighWaterMark: 100_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: s2Start,
      nowMs: s2Start + 3_600_000,
    });

    const hwmReset = evaluateIntradayHwmThrottle({
      equity: 97_400,
      intradayHighWaterMark: 100_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: s2Start,
      nowMs: s3NextDay,
    });
    const wFresh = computeRecencyWeight(s3NextDay - 3_600_000, s3NextDay, MARKET_VIEW_HALF_LIFE_DAYS, false);
    const wOld = computeRecencyWeight(s3NextDay - 14 * dayMs, s3NextDay, MARKET_VIEW_HALF_LIFE_DAYS, false);
    const wCore = computeRecencyWeight(s3NextDay - 30 * dayMs, s3NextDay, MARKET_VIEW_HALF_LIFE_DAYS, true);
    const memNotes = [
      { id: "m-core", createdAt: new Date(s3NextDay - 30 * dayMs).toISOString(), category: "playbook" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT rule stays protected", source: "coach" as const },
      { id: "m-old", createdAt: new Date(s3NextDay - 14 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT bias under EMA200", source: "coach" as const },
      { id: "m-fresh", createdAt: new Date(s3NextDay - 3_600_000).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m LONG fresh breakout", source: "coach" as const },
      { id: "m-4h", createdAt: new Date(s3NextDay - 2 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 4h SHORT macro bias", source: "coach" as const },
    ];
    const superseded = findSupersededMemoryIds(
      { category: "regime", symbol: "BINANCE:BTCUSDT", content: "BINANCE:BTCUSDT 15m LONG momentum flipped" },
      memNotes,
    );
    const ranked = rankAgentMemories(memNotes, { symbol: "BTCUSDT", nowMs: s3NextDay, limit: 4 });

    if (
      stale.allowed || stale.reason !== "STALE_QUOTE_REJECTED" ||
      spread.allowed || spread.reason !== "EXCESSIVE_SPREAD_CAP" ||
      hyst.transitionsCount !== 2 || hyst.whipsawSuppressedCount !== 2 || hyst.finalRegime !== "trending" ||
      !prec.allowed || !near(prec.roundedQuantity, 0.2) || !near(prec.roundedPrice, 50_000.13) ||
      !margin.allowed || !near(margin.projectedFreeMarginUsd, 96_666.658) ||
      !near(btcCarry.signedCashDeltaUsd + xauCarry.signedCashDeltaUsd, -6.2) ||
      !tsExit.shouldExit || tsExit.reason !== "TIME_STOP_EXPIRED" ||
      tsRunner.shouldExit || !tsRunner.progressExempt ||
      hwmThrottled.mode !== "throttled" || !near(hwmThrottled.riskMultiplier, 0.5) ||
      !hwmReset.sessionReset || hwmReset.mode !== "normal" || !near(hwmReset.riskMultiplier, 1.0) ||
      !near(wFresh, 0.9958826) || !near(wOld, 0.25) || !near(wCore, 1.0) ||
      JSON.stringify(superseded) !== JSON.stringify(["m-old"]) ||
      ranked[0]?.note.id !== "m-core" || ranked[1]?.note.id !== "m-fresh"
    ) {
      throw new Error(`E2E replay mismatch: ${JSON.stringify({ stale, spread, hyst, prec, margin, btcCarry, xauCarry, tsExit, tsRunner, hwmThrottled, hwmReset, wFresh, superseded, top2: ranked.slice(0, 2).map((r) => r.note.id) })}`);
    }
    e2eReplayPassed = true;
    e2eReplayDetail = `3-session parity<=1e-6: stale+spread=rej hyst=2/2 carry=-$6.20 timeStop=ok/exempt hwm=0.5x->1.0x mem=core>fresh(sup=[m-old]).`;
  } catch (e) {
    e2eReplayDetail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "regime-transition-hysteresis",
      name: "Regime-Transition 2-Bar Hysteresis & Anti-Whipsaw Parity (TS == Kotlin)",
      passed: hysteresisPassed,
      durationMs: 0,
      detail: hysteresisDetail,
    },
    {
      id: "instrument-precision-guard",
      name: "Asset-Class Tick-Size, Lot-Step & Min-Notional Precision Guard (TS == Kotlin)",
      passed: precisionPassed,
      durationMs: 0,
      detail: precisionDetail,
    },
    {
      id: "margin-liquidation-guard",
      name: "Margin-Call & Liquidation-Buffer Pre-Trade Guard (TS == Kotlin)",
      passed: marginPassed,
      durationMs: 0,
      detail: marginDetail,
    },
    {
      id: "e2e-decision-memory-replay",
      name: "End-to-End 3-Session Decision Pipeline & 5-Layer Memory Replay (TS == Kotlin)",
      passed: e2eReplayPassed,
      durationMs: 0,
      detail: e2eReplayDetail,
    },
  ];
}
