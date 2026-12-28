/**
 * Wave 77 deterministic cross-platform risk-sizing parity checks (Checks 75+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { evaluateAdaptiveKellyDecay } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave77ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 75: Drawdown-Adaptive Kelly Fractional Decay Guard Parity (TS == Kotlin <= 1e-6)
  let kelly75Passed = false;
  let kelly75Detail = "";
  try {
    const strongPeak = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 25, drawdownPct: 0.0 });
    const midEdgePeak = evaluateAdaptiveKellyDecay({ winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 0.0 });
    const ddDecay = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 20, drawdownPct: 5.0, baseRiskMultiplier: 0.8 });
    const comboDecay = evaluateAdaptiveKellyDecay({ winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 });
    const floorClamp = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 20, drawdownPct: 9.0 });
    const floorSat = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 20, drawdownPct: 15.0 });
    const negBlk = evaluateAdaptiveKellyDecay({ winRate: 0.30, payoffRatio: 1.5, closedTrades: 15, drawdownPct: 0.0 });
    const negFloor = evaluateAdaptiveKellyDecay({ winRate: 0.30, payoffRatio: 1.5, closedTrades: 15, drawdownPct: 0.0, blockOnNegativeExpectancy: false });
    const warmup = evaluateAdaptiveKellyDecay({ winRate: 0.30, payoffRatio: 1.0, closedTrades: 9, drawdownPct: 2.0 });
    const capNoUp = evaluateAdaptiveKellyDecay({ winRate: 0.80, payoffRatio: 4.0, closedTrades: 30, drawdownPct: 0.0, maxScale: 2.5 });
    const invWr = evaluateAdaptiveKellyDecay({ winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 });
    const invDd = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 15, drawdownPct: -1.0 });
    const reduceEx = evaluateAdaptiveKellyDecay({ winRate: -1.0, payoffRatio: 0, closedTrades: 20, drawdownPct: 15.0, isReduceOnly: true });
    const stopEx = evaluateAdaptiveKellyDecay({ winRate: 0.2, payoffRatio: 1.0, closedTrades: 20, drawdownPct: 15.0, isStopExit: true });

    if (
      strongPeak.allowed && strongPeak.band === "CLEAR_FULL" && Math.abs(strongPeak.fullKelly - 0.4) <= 1e-6 && strongPeak.scaleFactor === 1.0 &&
      midEdgePeak.allowed && midEdgePeak.band === "KELLY_DECAY_SCALED" && Math.abs(midEdgePeak.scaleFactor - 0.75) <= 1e-6 &&
      ddDecay.allowed && ddDecay.band === "KELLY_DECAY_SCALED" && ddDecay.reason === "KELLY_DRAWDOWN_DECAYED" &&
      Math.abs(ddDecay.drawdownDecay - 0.75) <= 1e-6 && Math.abs(ddDecay.riskMultiplier - 0.6) <= 1e-6 &&
      comboDecay.allowed && comboDecay.band === "KELLY_DECAY_SCALED" && Math.abs(comboDecay.scaleFactor - 0.5625) <= 1e-6 &&
      floorClamp.allowed && floorClamp.band === "KELLY_FLOOR_CLAMPED" && floorClamp.reason === "KELLY_FLOOR_CLAMPED" &&
      Math.abs(floorClamp.drawdownDecay - 0.19) <= 1e-6 && floorClamp.scaleFactor === 0.25 &&
      floorSat.allowed && floorSat.band === "KELLY_FLOOR_CLAMPED" && floorSat.drawdownDecay === 0.0 && floorSat.scaleFactor === 0.25 &&
      !negBlk.allowed && negBlk.band === "NEGATIVE_EXPECTANCY_BLOCK" && negBlk.reason === "NEGATIVE_KELLY_EXPECTANCY" && negBlk.riskMultiplier === 0.0 &&
      negFloor.allowed && negFloor.band === "KELLY_FLOOR_CLAMPED" && negFloor.scaleFactor === 0.25 &&
      warmup.allowed && warmup.band === "WARMUP_DEFAULT" && warmup.scaleFactor === 1.0 &&
      capNoUp.allowed && capNoUp.band === "CLEAR_FULL" && capNoUp.scaleFactor === 1.0 &&
      !invWr.allowed && invWr.band === "INVALID_KELLY_INPUT" && invWr.reason === "INVALID_KELLY_PARAMS" &&
      !invDd.allowed && invDd.band === "INVALID_KELLY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      kelly75Passed = true;
      kelly75Detail = `peak=1.0x mid=0.75x dd5%=0.75x(0.6x) combo=0.5625x dd9%/15%=0.25x(floor) neg=blk/0.25x warm=ok max2.5->1.0x inv=blk exit=1.0x`;
    } else {
      kelly75Detail = JSON.stringify({
        midEdgePeak: [midEdgePeak.band, midEdgePeak.scaleFactor],
        ddDecay: [ddDecay.band, ddDecay.drawdownDecay, ddDecay.riskMultiplier],
        comboDecay: [comboDecay.band, comboDecay.scaleFactor],
        negBlk: [negBlk.band, negBlk.allowed],
      });
    }
  } catch (e) {
    kelly75Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "adaptive-kelly-drawdown-decay-parity",
      name: "Drawdown-Adaptive Kelly Fractional Decay Guard Parity (TS == Kotlin)",
      passed: kelly75Passed,
      durationMs: 0,
      detail: kelly75Detail,
    },
  ];
}
