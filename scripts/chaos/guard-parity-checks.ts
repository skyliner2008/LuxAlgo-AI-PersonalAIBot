/**
 * Execution-quality, carry, hysteresis, precision & margin guard parity checks (Checks 21-29; 26-29 in part2)
 * extracted from `scripts/run-chaos-tests.ts` (Wave 74, Cycle 432; split Wave 78, Cycle 453).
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
  INTRADAY_THROTTLE_RISK_MULTIPLIER,
  INTRADAY_THROTTLE_TRIGGER_RATIO,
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
  evaluateIntradayHwmThrottle,
  evaluateQuoteFreshnessGuard,
  evaluateSpreadAndGapGuard,
  evaluateTimeStopExit,
  resolveDefaultMaxHoldMs,
  resolveMaxOpenGapBps,
  resolveMaxQuoteAgeMs,
  resolveMaxSpreadBps,
} from "../../packages/llm-router/src/index.js";
import {
  computeCarryCostUsd,
  countCryptoFundingEvents,
  countOvernightRolloverUnits,
  createPersistentSimulator,
  resolveCarryAssetClass,
} from "../../packages/engines/execution/src/persistent-simulator.js";
import { runGuardParityPart2Checks } from "./guard-parity-part2-checks.js";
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

  const part2Checks = await runGuardParityPart2Checks(tempRoot);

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
    ...part2Checks,
  ];
}
