/**
 * Execution-quality, carry, hysteresis, precision & margin guard parity checks (Checks 21-29)
 * extracted from `scripts/run-chaos-tests.ts` (Wave 74, Cycle 432).
 */
import { join } from "node:path";
import {
  DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS,
  DEFAULT_MAX_HOLD_15M_MS,
  DEFAULT_MAX_HOLD_1D_MS,
  DEFAULT_MAX_HOLD_1H_MS,
  DEFAULT_MAX_HOLD_1M_MS,
  DEFAULT_MAX_HOLD_4H_MS,
  DEFAULT_OPEN_GAP_WINDOW_MINUTES,
  DEFAULT_REGIME_CONFIRM_BARS,
  INTRADAY_THROTTLE_RISK_MULTIPLIER,
  INTRADAY_THROTTLE_TRIGGER_RATIO,
  MARKET_VIEW_HALF_LIFE_DAYS,
  MAX_OPEN_GAP_BPS_CRYPTO,
  MAX_OPEN_GAP_BPS_EQUITY,
  MAX_OPEN_GAP_BPS_FX,
  MAX_OPEN_GAP_BPS_METALS,
  MAX_SPREAD_BPS_CRYPTO,
  MAX_SPREAD_BPS_EQUITY,
  MAX_SPREAD_BPS_FX,
  MAX_SPREAD_BPS_METALS,
  MS_PER_UTC_DAY,
  STALE_QUOTE_MAX_AGE_15M_MS,
  STALE_QUOTE_MAX_AGE_1H_MS,
  STALE_QUOTE_MAX_AGE_1M_MS,
  computeBidAskSpreadBps,
  computeOpenGapBps,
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
  resolveMaxOpenGapBps,
  resolveMaxQuoteAgeMs,
  resolveMaxSpreadBps,
  resolveRegimeSequenceWithHysteresis,
  stepRegimeHysteresis,
} from "../../packages/llm-router/src/index.js";
import {
  computeCarryCostUsd,
  countCryptoFundingEvents,
  countOvernightRolloverUnits,
  createPersistentSimulator,
  normalizeOrderPrecision,
  resolveCarryAssetClass,
  roundPriceToTick,
} from "../../packages/engines/execution/src/persistent-simulator.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runGuardParityChecks(tempRoot: string): Promise<ChaosCheckEntry[]> {
  // Extra Check 21: Market-Open Gap & Low-Liquidity Spread-Cap Guard Parity (TS == Kotlin)
  let spreadGapPassed = false;
  let spreadGapDetail = "";
  try {
    const approx = (a: number | null, b: number, tol = 1e-6) => a !== null && Math.abs(a - b) <= tol;
    const btcWide = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", bid: 49_900, ask: 50_050 });
    const btcExact = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", spreadBps: 25.0 });
    const fxWide = evaluateSpreadAndGapGuard({ symbol: "EURUSD", bid: 1.08, ask: 1.0818 });
    const xauWide = evaluateSpreadAndGapGuard({ symbol: "OANDA:XAUUSD", bid: 2_600, ask: 2_604.2 });
    const crossed = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", bid: 50_100, ask: 50_000 });
    const negSpread = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", spreadBps: -1 });
    const aaplGap = evaluateSpreadAndGapGuard({
      symbol: "AAPL",
      bid: 223.4,
      ask: 223.6,
      prevClose: 220.0,
      openPrice: 223.5,
      minutesSinceOpen: 5,
    });
    const aaplSettled = evaluateSpreadAndGapGuard({
      symbol: "AAPL",
      bid: 223.4,
      ask: 223.6,
      prevClose: 220.0,
      openPrice: 223.5,
      minutesSinceOpen: 20,
    });
    const expectedBtcSpread = (150 / 49_975) * 10_000;
    const expectedFxSpread = (0.0018 / 1.0809) * 10_000;
    const expectedXauSpread = (4.2 / 2_602.1) * 10_000;
    const expectedAaplGap = (3.5 / 220.0) * 10_000;
    if (
      resolveMaxSpreadBps("BTCUSDT") !== MAX_SPREAD_BPS_CRYPTO ||
      resolveMaxSpreadBps("EURUSD") !== MAX_SPREAD_BPS_FX ||
      resolveMaxSpreadBps("OANDA:XAUUSD") !== MAX_SPREAD_BPS_METALS ||
      resolveMaxSpreadBps("AAPL") !== MAX_SPREAD_BPS_EQUITY ||
      resolveMaxOpenGapBps("BTCUSDT") !== MAX_OPEN_GAP_BPS_CRYPTO ||
      resolveMaxOpenGapBps("EURUSD") !== MAX_OPEN_GAP_BPS_FX ||
      resolveMaxOpenGapBps("OANDA:XAUUSD") !== MAX_OPEN_GAP_BPS_METALS ||
      resolveMaxOpenGapBps("AAPL") !== MAX_OPEN_GAP_BPS_EQUITY ||
      DEFAULT_OPEN_GAP_WINDOW_MINUTES !== 15 ||
      computeBidAskSpreadBps(50_100, 50_000) !== null ||
      !approx(computeOpenGapBps(220.0, 223.5), expectedAaplGap) ||
      btcWide.allowed || btcWide.reason !== "EXCESSIVE_SPREAD_CAP" || !approx(btcWide.spreadBps, expectedBtcSpread) ||
      !btcExact.allowed || btcExact.reason !== null ||
      fxWide.allowed || fxWide.reason !== "EXCESSIVE_SPREAD_CAP" || !approx(fxWide.spreadBps, expectedFxSpread) ||
      xauWide.allowed || xauWide.reason !== "EXCESSIVE_SPREAD_CAP" || !approx(xauWide.spreadBps, expectedXauSpread) ||
      crossed.allowed || crossed.reason !== "INVALID_QUOTE_SPREAD" ||
      negSpread.allowed || negSpread.reason !== "INVALID_QUOTE_SPREAD" ||
      aaplGap.allowed || aaplGap.reason !== "MARKET_OPEN_GAP_WIDENING" || !approx(aaplGap.openGapBps, expectedAaplGap) ||
      !aaplSettled.allowed || aaplSettled.inOpenGapWindow
    ) {
      throw new Error(`Spread/gap guard mismatch: ${JSON.stringify({ btcWide, fxWide, xauWide, crossed, aaplGap, aaplSettled })}`);
    }
    spreadGapPassed = true;
    spreadGapDetail = `caps=25/15/15/20bp btc=${expectedBtcSpread.toFixed(2)}bp->cap fx=${expectedFxSpread.toFixed(2)}bp->cap xau=${expectedXauSpread.toFixed(2)}bp->cap aaplGap=${expectedAaplGap.toFixed(2)}bp(5m->blk,20m->ok) crossed=blk.`;
  } catch (e) {
    spreadGapDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 22: Intraday HWM Drawdown Throttling & Daily Recovery Guard Parity (TS == Kotlin)
  let hwmThrottlePassed = false;
  let hwmThrottleDetail = "";
  try {
    const approx = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
    const day0Start = Date.UTC(2026, 11, 27, 0, 0, 0);
    const day0Mid = day0Start + 6 * 3_600_000;
    const day1Open = day0Start + MS_PER_UTC_DAY;
    const rally = evaluateIntradayHwmThrottle({
      equity: 102_000,
      intradayHighWaterMark: 100_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: day0Start,
      nowMs: day0Mid,
    });
    const below50 = evaluateIntradayHwmThrottle({
      equity: 99_600,
      intradayHighWaterMark: 102_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: day0Start,
      nowMs: day0Mid,
    });
    const at50 = evaluateIntradayHwmThrottle({
      equity: 99_500,
      intradayHighWaterMark: 102_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: day0Start,
      nowMs: day0Mid,
    });
    const at100 = evaluateIntradayHwmThrottle({
      equity: 97_000,
      intradayHighWaterMark: 102_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: day0Start,
      nowMs: day0Mid,
    });
    const nextUtc = evaluateIntradayHwmThrottle({
      equity: 99_500,
      intradayHighWaterMark: 102_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: day0Start,
      nowMs: day1Open,
    });
    if (
      INTRADAY_THROTTLE_TRIGGER_RATIO !== 0.5 ||
      INTRADAY_THROTTLE_RISK_MULTIPLIER !== 0.5 ||
      rally.mode !== "normal" || !approx(rally.effectiveIntradayHwm, 102_000) || !approx(rally.riskMultiplier, 1.0) ||
      below50.mode !== "normal" || !approx(below50.drawdownPctOfDailyLimit, 48.0) || !approx(below50.effectiveRiskPerTradePct, 1.0) ||
      at50.mode !== "throttled" || !at50.throttled || at50.locked || !approx(at50.intradayDrawdownUsd, 2_500) || !approx(at50.riskMultiplier, 0.5) || !approx(at50.effectiveRiskPerTradePct, 0.5) ||
      at100.mode !== "locked" || !at100.locked || !approx(at100.riskMultiplier, 0.0) || !approx(at100.effectiveRiskPerTradePct, 0.0) ||
      !nextUtc.sessionReset || nextUtc.mode !== "normal" || !approx(nextUtc.effectiveIntradayHwm, 99_500) || !approx(nextUtc.intradayDrawdownUsd, 0) || !approx(nextUtc.riskMultiplier, 1.0)
    ) {
      throw new Error(`HWM throttle mismatch: ${JSON.stringify({ rally, below50, at50, at100, nextUtc })}`);
    }
    hwmThrottlePassed = true;
    hwmThrottleDetail = `hwm=102k 48%->1.0x 50%->0.5x(0.5%) 100%->0.0x(locked) nextUTC->reset(99.5k,1.0x).`;
  } catch (e) {
    hwmThrottleDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 23: Cross-Platform Stale-Quote Freshness Reject Guard Parity (TS == Kotlin)
  let quoteFreshPassed = false;
  let quoteFreshDetail = "";
  try {
    const now = 1_798_329_600_000;
    const ok1m = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: now - 90_000, nowMs: now });
    const stale1m = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: now - 90_001, nowMs: now });
    const ok15m = evaluateQuoteFreshnessGuard({ timeframe: "15m", quoteTimestampMs: now - 300_000, nowMs: now });
    const stale15m = evaluateQuoteFreshnessGuard({ timeframe: "15m", quoteTimestampMs: now - 300_001, nowMs: now });
    const ok1h = evaluateQuoteFreshnessGuard({ timeframe: "1h", quoteTimestampMs: now - 900_000, nowMs: now });
    const stale1h = evaluateQuoteFreshnessGuard({ timeframe: "1h", quoteTimestampMs: now - 900_001, nowMs: now });
    const missingTs = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: null, nowMs: now });
    const futureSkew = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: now + 35_000, nowMs: now });
    if (
      resolveMaxQuoteAgeMs("1m") !== STALE_QUOTE_MAX_AGE_1M_MS ||
      resolveMaxQuoteAgeMs("15m") !== STALE_QUOTE_MAX_AGE_15M_MS ||
      resolveMaxQuoteAgeMs("1h") !== STALE_QUOTE_MAX_AGE_1H_MS ||
      DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS !== 30_000 ||
      !ok1m.allowed || stale1m.allowed || stale1m.reason !== "STALE_QUOTE_REJECTED" ||
      !ok15m.allowed || stale15m.allowed || stale15m.reason !== "STALE_QUOTE_REJECTED" ||
      !ok1h.allowed || stale1h.allowed || stale1h.reason !== "STALE_QUOTE_REJECTED" ||
      missingTs.allowed || missingTs.reason !== "MISSING_QUOTE_TIMESTAMP" ||
      futureSkew.allowed || futureSkew.reason !== "FUTURE_QUOTE_CLOCK_SKEW"
    ) {
      throw new Error(`Quote freshness mismatch: ${JSON.stringify({ ok1m, stale1m, ok15m, stale15m, ok1h, stale1h, missingTs, futureSkew })}`);
    }
    quoteFreshPassed = true;
    quoteFreshDetail = `bounds=1m:90s/15m:5m/1h:15m exact=ok +1ms=STALE missing=blk future35s=SKEW.`;
  } catch (e) {
    quoteFreshDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 24: Cross-Platform Max-Hold-Time / Time-Stop Auto-Exit Parity (TS == Kotlin)
  let timeStopPassed = false;
  let timeStopDetail = "";
  try {
    const opened = 1_798_329_600_000;
    const maxHold = DEFAULT_MAX_HOLD_15M_MS;
    const disabled = evaluateTimeStopExit({ openedAtMs: opened, nowMs: opened + maxHold + 1000, maxHoldMs: null });
    const before = evaluateTimeStopExit({ openedAtMs: opened, nowMs: opened + maxHold - 1, maxHoldMs: maxHold });
    const exact = evaluateTimeStopExit({ openedAtMs: opened, nowMs: opened + maxHold, maxHoldMs: maxHold });
    const exempt = evaluateTimeStopExit({
      openedAtMs: opened,
      nowMs: opened + maxHold + 60_000,
      maxHoldMs: maxHold,
      unrealizedR: 0.5,
      minProgressR: 0.5,
    });
    const stagnant = evaluateTimeStopExit({
      openedAtMs: opened,
      nowMs: opened + maxHold + 60_000,
      maxHoldMs: maxHold,
      unrealizedR: 0.2,
      minProgressR: 0.5,
    });
    if (
      resolveDefaultMaxHoldMs("1m") !== DEFAULT_MAX_HOLD_1M_MS ||
      resolveDefaultMaxHoldMs("15m") !== DEFAULT_MAX_HOLD_15M_MS ||
      resolveDefaultMaxHoldMs("1h") !== DEFAULT_MAX_HOLD_1H_MS ||
      resolveDefaultMaxHoldMs("4h") !== DEFAULT_MAX_HOLD_4H_MS ||
      resolveDefaultMaxHoldMs("1d") !== DEFAULT_MAX_HOLD_1D_MS ||
      disabled.shouldExit || disabled.reason !== null ||
      before.shouldExit || before.remainingMs !== 1 ||
      !exact.shouldExit || exact.reason !== "TIME_STOP_EXPIRED" || exact.remainingMs !== 0 ||
      exempt.shouldExit || !exempt.progressExempt || exempt.reason !== null ||
      !stagnant.shouldExit || stagnant.reason !== "TIME_STOP_EXPIRED"
    ) {
      throw new Error(`Time-stop parity mismatch: ${JSON.stringify({ disabled, before, exact, exempt, stagnant })}`);
    }
    timeStopPassed = true;
    timeStopDetail = `bounds=1m:30m/15m:4h/1h:24h/4h:96h/1d:14d -1ms=hold exact=TIME_STOP 0.5R=exempt 0.2R=exit.`;
  } catch (e) {
    timeStopDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 25: Cross-Platform Funding-Rate & Overnight-Swap Carry Cost Parity (TS == Kotlin)
  let carryPassed = false;
  let carryDetail = "";
  try {
    const fFrom = Date.UTC(2026, 11, 22, 23, 59, 0);
    const fTo = Date.UTC(2026, 11, 23, 16, 0, 0);
    const btcLong = computeCarryCostUsd({ symbol: "BTCUSDT", side: "buy", notionalUsd: 100_000, fromMs: fFrom, toMs: fTo });
    const btcShort = computeCarryCostUsd({ symbol: "BTCUSDT", side: "sell", notionalUsd: 100_000, fromMs: fFrom, toMs: fTo });
    const tueFrom = Date.UTC(2026, 11, 22, 21, 59, 0);
    const tueTo = Date.UTC(2026, 11, 22, 22, 0, 0);
    const wedFrom = Date.UTC(2026, 11, 23, 21, 59, 0);
    const wedTo = Date.UTC(2026, 11, 23, 22, 0, 0);
    const fxTue = computeCarryCostUsd({ symbol: "EURUSD", side: "buy", notionalUsd: 100_000, fromMs: tueFrom, toMs: tueTo });
    const fxWed = computeCarryCostUsd({ symbol: "EURUSD", side: "buy", notionalUsd: 100_000, fromMs: wedFrom, toMs: wedTo });
    const xauWed = computeCarryCostUsd({ symbol: "OANDA:XAUUSD", side: "buy", notionalUsd: 100_000, fromMs: wedFrom, toMs: wedTo });
    const aapl = computeCarryCostUsd({ symbol: "AAPL", side: "buy", notionalUsd: 100_000, fromMs: fFrom, toMs: wedTo });
    const weekUnits = countOvernightRolloverUnits(tueFrom, tueFrom + 7 * 86_400_000);
    if (
      resolveCarryAssetClass("BTCUSDT") !== "crypto" ||
      resolveCarryAssetClass("OANDA:XAUUSD") !== "metals" ||
      resolveCarryAssetClass("EURUSD") !== "fx" ||
      resolveCarryAssetClass("AAPL") !== "equity" ||
      countCryptoFundingEvents(fFrom, fTo) !== 3 ||
      Math.abs(btcLong.signedCashDeltaUsd - -30.0) > 1e-6 ||
      Math.abs(btcShort.signedCashDeltaUsd - 30.0) > 1e-6 ||
      fxTue.carryUnits !== 1 || Math.abs(fxTue.carryCostUsd - 6.0) > 1e-6 ||
      fxWed.carryUnits !== 3 || Math.abs(fxWed.carryCostUsd - 18.0) > 1e-6 ||
      xauWed.carryUnits !== 3 || Math.abs(xauWed.carryCostUsd - 24.0) > 1e-6 ||
      Math.abs(aapl.carryCostUsd) > 1e-6 ||
      weekUnits !== 9
    ) {
      throw new Error(`Carry math mismatch: ${JSON.stringify({ btcLong, btcShort, fxTue, fxWed, xauWed, aapl, weekUnits })}`);
    }
    const carryDb = join(tempRoot, "carry-sim.db");
    const simA = createPersistentSimulator({ id: "carry", dbPath: carryDb, startingEquity: 100_000, defaultFillPrice: 50_000, currency: "USD", enableCarryCosts: true });
    simA.updatePrice("BTCUSDT", 50_000);
    await simA.placeOrder({ symbol: "BTCUSDT", side: "buy", quantity: 2, type: "market", clientOrderId: "carry-buy-1", referencePrice: 50_000 });
    const delta = simA.applyCarryCosts(fTo, fFrom);
    const eqA = await simA.getEquity();
    simA.closeDb();

    const simB = createPersistentSimulator({ id: "carry", dbPath: carryDb, startingEquity: 100_000, defaultFillPrice: 50_000, currency: "USD", enableCarryCosts: true });
    const idemDelta = simB.applyCarryCosts(fTo, fFrom);
    const eqB = await simB.getEquity();
    const accruedB = simB.getCarryAccruedUsd();
    simB.closeDb();
    if (
      Math.abs(delta - -30.0) > 1e-6 ||
      Math.abs(idemDelta) > 1e-6 ||
      Math.abs(accruedB - 30.0) > 1e-6 ||
      Math.abs(eqA.equity - 99_970.0) > 1e-2 ||
      Math.abs(eqB.equity - 99_970.0) > 1e-2
    ) {
      throw new Error(`Carry persistence mismatch: delta=${delta} idem=${idemDelta} accrued=${accruedB} eqA=${eqA.equity} eqB=${eqB.equity}`);
    }
    carryPassed = true;
    carryDetail = `btc3x8h=L:-$30/S:+$30 fxTue=$6 fxWed3x=$18 xauWed3x=$24 wk=9u eq=$${eqB.equity.toFixed(2)}(reloadIdem=ok).`;
  } catch (e) {
    carryDetail = e instanceof Error ? e.message : String(e);
  }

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
    const s1Start = 1_797_976_740_000; // 2026-12-22T21:59:00Z (Tue)
    const s1After = 1_797_983_940_000; // 2026-12-22T23:59:00Z
    const s2Start = 1_798_041_600_000; // 2026-12-23T16:00:00Z (Wed)
    const s2Mid = 1_798_063_200_000;   // 2026-12-23T22:00:00Z (Wed rollover)
    const s3NextDay = 1_798_128_000_000; // 2026-12-24T16:00:00Z (Thu reset)
    const dayMs = 86_400_000;

    // Session 1: stale-quote + spread + hysteresis + precision + margin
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

    // Session 2: carry + time-stop + intraday HWM throttle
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

    // Session 3: UTC reset + 5-layer memory recency/supersede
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
      id: "spread-cap-open-gap-guard",
      name: "Market-Open Gap & Low-Liquidity Spread-Cap Guard Parity (TS == Kotlin)",
      passed: spreadGapPassed,
      durationMs: 0,
      detail: spreadGapDetail,
    },
    {
      id: "intraday-hwm-throttle-guard",
      name: "Intraday HWM Drawdown Throttling & Daily Recovery Parity (TS == Kotlin)",
      passed: hwmThrottlePassed,
      durationMs: 0,
      detail: hwmThrottleDetail,
    },
    {
      id: "stale-quote-freshness-guard",
      name: "Stale-Quote Freshness Reject Guard Parity (TS == Kotlin)",
      passed: quoteFreshPassed,
      durationMs: 0,
      detail: quoteFreshDetail,
    },
    {
      id: "time-stop-exit-guard",
      name: "Max-Hold-Time / Time-Stop Auto-Exit Parity (TS == Kotlin)",
      passed: timeStopPassed,
      durationMs: 0,
      detail: timeStopDetail,
    },
    {
      id: "funding-swap-carry-model",
      name: "Funding-Rate & Overnight-Swap Carry Cost Parity (TS == Kotlin)",
      passed: carryPassed,
      durationMs: 0,
      detail: carryDetail,
    },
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
