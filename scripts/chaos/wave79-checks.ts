/**
 * Wave 79 deterministic cross-platform risk-sizing parity checks (Checks 79+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { evaluateWeekendGapGuard } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave79ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 79: Weekend-Gap & Pre-Close Illiquidity Guard Parity (TS == Kotlin <= 1e-6)
  let wk79Passed = false;
  let wk79Detail = "";
  try {
    const min = 60_000;
    const fri1930 = 1_784_316_600_000; // 2026-07-17T19:30:00Z (Fri)
    const sun2215 = 1_784_499_300_000; // 2026-07-19T22:15:00Z (Sun)
    const fri1929 = fri1930 - min;
    const fri2000 = fri1930 + 30 * min;
    const fri2030 = fri1930 + 60 * min;
    const sat1200 = fri2030 + 15 * 60 * min + 30 * min; // 2026-07-18T12:00:00Z (Sat)
    const sun2214 = sun2215 - min;

    const fxOpen = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: fri1929, baseRiskMultiplier: 0.8 });
    const fxTapStart = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: fri1930 });
    const xauTapMid = evaluateWeekendGapGuard({ symbol: "OANDA:XAUUSD", nowMs: fri2000, baseRiskMultiplier: 0.8 });
    const fxBlkStart = evaluateWeekendGapGuard({ symbol: "EURUSD", nowMs: fri2030 });
    const eqSat = evaluateWeekendGapGuard({ symbol: "NASDAQ:AAPL", nowMs: sat1200 });
    const fxSunPre = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: sun2214 });
    const fxReopen = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: sun2215 });
    const btcSat = evaluateWeekendGapGuard({ symbol: "BINANCE:BTCUSDT", nowMs: sat1200, baseRiskMultiplier: 0.8 });
    const capNoUp = evaluateWeekendGapGuard({ symbol: "OANDA:XAUUSD", nowMs: fri2000, taperScale: 1.8 });
    const invNan = evaluateWeekendGapGuard({ symbol: "BINANCE:BTCUSDT", nowMs: Number.NaN });
    const invNeg = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: -1_000 });
    const reduceEx = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: Number.NaN, isReduceOnly: true });
    const stopEx = evaluateWeekendGapGuard({ symbol: "OANDA:XAUUSD", nowMs: sat1200, isStopExit: true });

    if (
      fxOpen.allowed && fxOpen.band === "CLEAR_FULL" && fxOpen.assetClass === "fx" && Math.abs(fxOpen.riskMultiplier - 0.8) <= 1e-6 &&
      fxTapStart.allowed && fxTapStart.band === "PRE_CLOSE_TAPER_HALF" && fxTapStart.reason === "WEEKEND_PRE_CLOSE_TAPER" &&
      Math.abs(fxTapStart.minutesUntilTransition - 60) <= 1e-6 && fxTapStart.scaleFactor === 0.5 &&
      xauTapMid.allowed && xauTapMid.band === "PRE_CLOSE_TAPER_HALF" && xauTapMid.assetClass === "metals" &&
      Math.abs(xauTapMid.minutesUntilTransition - 30) <= 1e-6 && Math.abs(xauTapMid.riskMultiplier - 0.4) <= 1e-6 &&
      !fxBlkStart.allowed && fxBlkStart.band === "WEEKEND_BLOCKED" && fxBlkStart.reason === "WEEKEND_MARKET_CLOSED" &&
      fxBlkStart.reopensAtMs === sun2215 && Math.abs(fxBlkStart.minutesUntilTransition - 2_985) <= 1e-6 &&
      !eqSat.allowed && eqSat.band === "WEEKEND_BLOCKED" && eqSat.assetClass === "equity" &&
      eqSat.reopensAtMs === sun2215 && Math.abs(eqSat.minutesUntilTransition - 2_055) <= 1e-6 &&
      !fxSunPre.allowed && fxSunPre.band === "WEEKEND_BLOCKED" && Math.abs(fxSunPre.minutesUntilTransition - 1) <= 1e-6 &&
      fxReopen.allowed && fxReopen.band === "CLEAR_FULL" && fxReopen.utcDayOfWeek === 0 &&
      btcSat.allowed && btcSat.band === "CRYPTO_24_7_CLEAR" && btcSat.assetClass === "crypto" && Math.abs(btcSat.riskMultiplier - 0.8) <= 1e-6 &&
      capNoUp.allowed && capNoUp.band === "PRE_CLOSE_TAPER_HALF" && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_WEEKEND_INPUT" && invNan.reason === "INVALID_WEEKEND_TIMESTAMP" &&
      !invNeg.allowed && invNeg.band === "INVALID_WEEKEND_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      wk79Passed = true;
      wk79Detail = `fri1929=1.0x fri1930/2000=0.5x(60/30m,0.4x) fri2030/sat/sun2214=blk(2985/2055/1m) sun2215=1.0x btcSat=24/7 cap1.8->1.0x inv=blk exit=1.0x`;
    } else {
      wk79Detail = JSON.stringify({
        fxTapStart: [fxTapStart.band, fxTapStart.minutesUntilTransition],
        fxBlkStart: [fxBlkStart.band, fxBlkStart.reopensAtMs, fxBlkStart.minutesUntilTransition],
        eqSat: [eqSat.band, eqSat.utcDayOfWeek, eqSat.minutesUntilTransition],
        fxReopen: [fxReopen.band, fxReopen.utcDayOfWeek],
      });
    }
  } catch (e) {
    wk79Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "weekend-gap-preclose-guard-parity",
      name: "Weekend-Gap & Pre-Close Illiquidity Guard Parity (TS == Kotlin)",
      passed: wk79Passed,
      durationMs: 0,
      detail: wk79Detail,
    },
  ];
}
