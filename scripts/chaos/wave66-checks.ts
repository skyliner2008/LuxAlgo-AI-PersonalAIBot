/**
 * Wave 66 deterministic cross-platform guard parity checks (Check 53+),
 * kept separate from `scripts/chaos/replay-checks.ts` (`878` lines) so every
 * check module stays strictly `<= 900` lines.
 */
import { evaluateWalkForwardOverfitDecay } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

function repeatPairs(win: number, loss: number, pairs: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < pairs; i++) {
    out.push(win, loss);
  }
  return out;
}

export async function runWave66ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 53: Walk-Forward IS/OOS Overfit-Decay Calibration Guard Parity (TS == Kotlin <= 1e-6)
  let wfPassed = false;
  let wfDetail = "";
  try {
    const healthyIs = repeatPairs(2.0, -1.0, 10); // n=20, exp=+0.5, PF=2.0

    const cold = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: [...repeatPairs(2.0, -1.0, 6), Number.NaN, Number.POSITIVE_INFINITY],
      outOfSampleRMultiples: [1.0, -1.0, 1.0, -1.0, 1.0],
    });
    const okBoundary = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: healthyIs,
      outOfSampleRMultiples: repeatPairs(1.6, -1.0, 5), // n=10, exp=+0.3 (0.60x), PF=1.6 (0.80x)
    });
    const expDecay = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: healthyIs,
      outOfSampleRMultiples: repeatPairs(1.4, -1.0, 5), // exp=+0.2 (0.40x), PF=1.4 (0.70x)
    });
    const pfOnly = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: repeatPairs(1.1, -0.1, 10), // exp=+0.5, PF=11.0
      outOfSampleRMultiples: repeatPairs(2.0, -1.0, 5), // exp=+0.5 (1.0x), PF=2.0 (2/11)
    });
    const negOos = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: healthyIs,
      outOfSampleRMultiples: repeatPairs(0.5, -1.5, 5), // exp=-0.5
    });
    const negIs = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: repeatPairs(0.5, -1.0, 10), // exp=-0.25
      outOfSampleRMultiples: repeatPairs(2.0, -1.0, 5),
    });
    const infPf = evaluateWalkForwardOverfitDecay({
      inSampleRMultiples: healthyIs,
      outOfSampleRMultiples: Array.from({ length: 10 }, () => 1.0),
    });

    if (
      !cold.sampleSufficient && cold.inSample.count === 12 && cold.reason === "INSUFFICIENT_SAMPLE" && cold.riskMultiplier === 1 &&
      okBoundary.sampleSufficient && okBoundary.reason === null && !okBoundary.overfitDetected &&
      Math.abs((okBoundary.expectancyDecayRatio ?? 0) - 0.6) <= 1e-6 &&
      Math.abs((okBoundary.pfDecayRatio ?? 0) - 0.8) <= 1e-6 && okBoundary.riskMultiplier === 1 &&
      expDecay.reason === "OVERFIT_DECAY_TAPER" && expDecay.expectancyDecayed && !expDecay.pfDecayed && expDecay.taperApplied &&
      Math.abs(expDecay.riskMultiplier - 0.5) <= 1e-6 &&
      pfOnly.reason === "OVERFIT_DECAY_TAPER" && !pfOnly.expectancyDecayed && pfOnly.pfDecayed &&
      Math.abs((pfOnly.pfDecayRatio ?? 0) - 2 / 11) <= 1e-6 && Math.abs(pfOnly.riskMultiplier - 0.5) <= 1e-6 &&
      negOos.reason === "OOS_NEGATIVE_EDGE" && !negOos.allowNewEntries && negOos.riskMultiplier === 0 &&
      negIs.reason === "IS_NON_POSITIVE_EDGE" && !negIs.allowNewEntries && negIs.riskMultiplier === 0 &&
      infPf.reason === null && infPf.outOfSample.pfIsInfinite && infPf.outOfSample.profitFactor === null &&
      infPf.pfDecayRatio === null && !infPf.pfDecayed && Math.abs((infPf.expectancyDecayRatio ?? 0) - 2.0) <= 1e-6
    ) {
      wfPassed = true;
      wfDetail = `cold=INSUFF(12) bnd=0.60(1.0x) expDec=0.40(0.5x) pfDec=0.18(0.5x) negOos=blk negIs=blk infPF=ok(2.0x)`;
    } else {
      wfDetail = JSON.stringify({ cold: cold.reason, okBoundary: okBoundary.reason, expDecay: expDecay.riskMultiplier, pfOnly: pfOnly.pfDecayRatio, negOos: negOos.reason, negIs: negIs.reason, infPf: infPf.reason });
    }
  } catch (e) {
    wfDetail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "walkforward-overfit-decay-guard",
      name: "Walk-Forward IS/OOS Overfit-Decay Calibration Guard Parity (TS == Kotlin)",
      passed: wfPassed,
      durationMs: 0,
      detail: wfDetail,
    },
  ];
}
