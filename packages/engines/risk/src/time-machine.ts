/**
 * Trade Time Machine — 10,000-Path Seeded Bootstrap Replay + Historical Setup Audit.
 * Inspired by Jakeschincariol/day-trader-skill (`trader-timemachine`), generalized for
 * Crypto, Gold (XAUUSD), Forex, and Equities on any timeframe (1m–1d).
 */

export interface TimeMachineBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface TimeMachineInput {
  symbol: string;
  timeframe?: string;
  side: "LONG" | "SHORT";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  bars: TimeMachineBar[];
  paths?: number;
  horizonBars?: number;
  seed?: number;
}

export type TimeMachineVerdict = "FAVORABLE_EDGE" | "COIN_FLIP" | "NEGATIVE_EDGE" | "LOW_SAMPLE";

export interface TimeMachineResult {
  symbol: string;
  timeframe: string;
  side: "LONG" | "SHORT";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  riskPerUnit: number;
  rewardPerUnit: number;
  rewardRisk: number;
  breakevenWinRatePct: number;
  paths: number;
  horizonBars: number;
  seed: number;
  sourceBars: number;
  targetFirstPct: number;
  stopFirstPct: number;
  openAtClosePct: number;
  avgR: number;
  medianR: number;
  p10R: number;
  p90R: number;
  avgClosePrice: number;
  historicalSetups: number;
  historicalTargetFirst: number;
  historicalStopFirst: number;
  historicalOpen: number;
  historicalWinRatePct: number;
  historicalAvgR: number;
  verdict: TimeMachineVerdict;
  summary: string;
}

interface RelativeStep {
  highRet: number;
  lowRet: number;
  closeRet: number;
  hourBucket: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function round4(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 10_000) / 10_000 : 0;
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1))));
  return sorted[idx] ?? 0;
}

export function runTradeTimeMachine(input: TimeMachineInput): TimeMachineResult {
  const symbol = (input.symbol || "UNKNOWN").trim().toUpperCase();
  const timeframe = (input.timeframe || "15m").trim();
  const side: "LONG" | "SHORT" = input.side === "SHORT" ? "SHORT" : "LONG";
  const paths = Math.max(250, Math.min(25_000, Math.trunc(Number.isFinite(input.paths) ? (input.paths ?? 10_000) : 10_000)));
  const horizonBars = Math.max(4, Math.min(120, Math.trunc(Number.isFinite(input.horizonBars) ? (input.horizonBars ?? 24) : 24)));
  const seed = Math.trunc(Number.isFinite(input.seed) ? (input.seed ?? 19) : 19);

  const cleanBars = (Array.isArray(input.bars) ? input.bars : []).filter(
    (b) =>
      b &&
      Number.isFinite(b.open) &&
      Number.isFinite(b.high) &&
      Number.isFinite(b.low) &&
      Number.isFinite(b.close) &&
      b.open > 0 &&
      b.high > 0 &&
      b.low > 0 &&
      b.close > 0,
  );

  const lastClose = cleanBars[cleanBars.length - 1]?.close ?? 100;
  const entry = Number.isFinite(input.entry) && input.entry > 0 ? input.entry : lastClose;
  const defaultRisk = Math.max(entry * 0.006, 1e-6);
  const rawSl = Number.isFinite(input.stopLoss) && input.stopLoss > 0 ? input.stopLoss : side === "LONG" ? entry - defaultRisk : entry + defaultRisk;
  const rawTp = Number.isFinite(input.takeProfit) && input.takeProfit > 0 ? input.takeProfit : side === "LONG" ? entry + defaultRisk * 2 : entry - defaultRisk * 2;

  const stopLoss = side === "LONG" ? Math.min(rawSl, entry - 1e-6) : Math.max(rawSl, entry + 1e-6);
  const takeProfit = side === "LONG" ? Math.max(rawTp, entry + 1e-6) : Math.min(rawTp, entry - 1e-6);

  const riskPerUnit = Math.max(Math.abs(entry - stopLoss), 1e-9);
  const rewardPerUnit = Math.max(Math.abs(takeProfit - entry), 1e-9);
  const rewardRisk = rewardPerUnit / riskPerUnit;
  const breakevenWinRatePct = (1 / (1 + rewardRisk)) * 100;

  const steps: RelativeStep[] = [];
  const buckets = new Map<number, RelativeStep[]>();
  for (const b of cleanBars) {
    const base = b.open;
    const highRet = Math.max(0, (Math.max(b.high, base) - base) / base);
    const lowRet = Math.min(0, (Math.min(b.low, base) - base) / base);
    const closeRet = (b.close - base) / base;
    if (!Number.isFinite(highRet) || !Number.isFinite(lowRet) || !Number.isFinite(closeRet)) continue;
    const tsMs = b.time < 1e12 ? b.time * 1000 : b.time;
    const hourBucket = Number.isFinite(tsMs) ? Math.floor(new Date(tsMs).getUTCHours() / 4) : 0;
    const step: RelativeStep = { highRet, lowRet, closeRet, hourBucket };
    steps.push(step);
    const list = buckets.get(hourBucket) ?? [];
    list.push(step);
    buckets.set(hourBucket, list);
  }

  if (steps.length < 10) {
    return {
      symbol,
      timeframe,
      side,
      entry: round4(entry),
      stopLoss: round4(stopLoss),
      takeProfit: round4(takeProfit),
      riskPerUnit: round4(riskPerUnit),
      rewardPerUnit: round4(rewardPerUnit),
      rewardRisk: round2(rewardRisk),
      breakevenWinRatePct: round2(breakevenWinRatePct),
      paths,
      horizonBars,
      seed,
      sourceBars: cleanBars.length,
      targetFirstPct: 0,
      stopFirstPct: 0,
      openAtClosePct: 100,
      avgR: 0,
      medianR: 0,
      p10R: 0,
      p90R: 0,
      avgClosePrice: round4(entry),
      historicalSetups: 0,
      historicalTargetFirst: 0,
      historicalStopFirst: 0,
      historicalOpen: 0,
      historicalWinRatePct: 0,
      historicalAvgR: 0,
      verdict: "LOW_SAMPLE",
      summary: `Insufficient clean bars (${cleanBars.length}) to run Time Machine bootstrap replay.`,
    };
  }

  const rng = mulberry32(seed);
  const startBucket = steps[steps.length - 1]?.hourBucket ?? 0;
  let targetHits = 0;
  let stopHits = 0;
  let openHits = 0;
  let sumR = 0;
  let sumClose = 0;
  const rSamples = new Array<number>(paths);

  for (let p = 0; p < paths; p++) {
    let price = entry;
    let outcomeR = 0;
    let resolved = false;
    for (let k = 0; k < horizonBars; k++) {
      const targetBucket = (startBucket + Math.floor(k / 4)) % 6;
      const pool = (buckets.get(targetBucket)?.length ?? 0) >= 8 ? buckets.get(targetBucket)! : steps;
      const step = pool[Math.floor(rng() * pool.length)]!;
      const barHigh = price * (1 + step.highRet);
      const barLow = Math.max(1e-9, price * (1 + step.lowRet));
      const barClose = Math.max(1e-9, price * (1 + step.closeRet));

      if (side === "LONG") {
        const hitSl = barLow <= stopLoss;
        const hitTp = barHigh >= takeProfit;
        // Conservative tie-break when both SL and TP occur in the same bar: assume SL first
        if (hitSl) {
          stopHits++;
          outcomeR = -1;
          price = stopLoss;
          resolved = true;
          break;
        }
        if (hitTp) {
          targetHits++;
          outcomeR = rewardRisk;
          price = takeProfit;
          resolved = true;
          break;
        }
      } else {
        const hitSl = barHigh >= stopLoss;
        const hitTp = barLow <= takeProfit;
        if (hitSl) {
          stopHits++;
          outcomeR = -1;
          price = stopLoss;
          resolved = true;
          break;
        }
        if (hitTp) {
          targetHits++;
          outcomeR = rewardRisk;
          price = takeProfit;
          resolved = true;
          break;
        }
      }
      price = barClose;
    }

    if (!resolved) {
      openHits++;
      outcomeR = side === "LONG" ? (price - entry) / riskPerUnit : (entry - price) / riskPerUnit;
    }
    rSamples[p] = outcomeR;
    sumR += outcomeR;
    sumClose += price;
  }

  rSamples.sort((a, b) => a - b);
  const avgR = sumR / paths;
  const medianR = percentileSorted(rSamples, 0.5);
  const p10R = percentileSorted(rSamples, 0.1);
  const p90R = percentileSorted(rSamples, 0.9);
  const targetFirstPct = (targetHits / paths) * 100;
  const stopFirstPct = (stopHits / paths) * 100;
  const openAtClosePct = (openHits / paths) * 100;

  // Historical non-overlapping window replay using exact relative SL/TP percentages
  const slPct = riskPerUnit / entry;
  const tpPct = rewardPerUnit / entry;
  const stepStride = Math.max(1, Math.floor(horizonBars / 3));
  let histSetups = 0;
  let histTp = 0;
  let histSl = 0;
  let histOpen = 0;
  let histSumR = 0;

  for (let i = 0; i + horizonBars < cleanBars.length; i += stepStride) {
    const startBar = cleanBars[i]!;
    const hEntry = startBar.close;
    const hSl = side === "LONG" ? hEntry * (1 - slPct) : hEntry * (1 + slPct);
    const hTp = side === "LONG" ? hEntry * (1 + tpPct) : hEntry * (1 - tpPct);
    const hRisk = Math.max(Math.abs(hEntry - hSl), 1e-9);
    histSetups++;
    let done = false;
    for (let j = i + 1; j <= i + horizonBars && j < cleanBars.length; j++) {
      const b = cleanBars[j]!;
      if (side === "LONG") {
        if (b.low <= hSl) {
          histSl++;
          histSumR -= 1;
          done = true;
          break;
        }
        if (b.high >= hTp) {
          histTp++;
          histSumR += rewardRisk;
          done = true;
          break;
        }
      } else {
        if (b.high >= hSl) {
          histSl++;
          histSumR -= 1;
          done = true;
          break;
        }
        if (b.low <= hTp) {
          histTp++;
          histSumR += rewardRisk;
          done = true;
          break;
        }
      }
    }
    if (!done) {
      histOpen++;
      const endClose = cleanBars[Math.min(cleanBars.length - 1, i + horizonBars)]!.close;
      histSumR += side === "LONG" ? (endClose - hEntry) / hRisk : (hEntry - endClose) / hRisk;
    }
  }

  const historicalAvgR = histSetups > 0 ? histSumR / histSetups : 0;
  const decidedHist = histTp + histSl;
  const historicalWinRatePct = decidedHist > 0 ? (histTp / decidedHist) * 100 : 0;

  let verdict: TimeMachineVerdict;
  if (cleanBars.length < 30) {
    verdict = "LOW_SAMPLE";
  } else if (avgR >= 0.12 && targetFirstPct > breakevenWinRatePct * 0.85) {
    verdict = "FAVORABLE_EDGE";
  } else if (avgR <= -0.10) {
    verdict = "NEGATIVE_EDGE";
  } else {
    verdict = "COIN_FLIP";
  }

  const summary =
    `${symbol} ${side} (${round2(rewardRisk)}R): ${round2(targetFirstPct)}% TP first vs ${round2(stopFirstPct)}% SL first ` +
    `(${round2(openAtClosePct)}% open), Avg ${avgR >= 0 ? "+" : ""}${round2(avgR)}R across ${paths.toLocaleString()} replays — ${verdict}.`;

  return {
    symbol,
    timeframe,
    side,
    entry: round4(entry),
    stopLoss: round4(stopLoss),
    takeProfit: round4(takeProfit),
    riskPerUnit: round4(riskPerUnit),
    rewardPerUnit: round4(rewardPerUnit),
    rewardRisk: round2(rewardRisk),
    breakevenWinRatePct: round2(breakevenWinRatePct),
    paths,
    horizonBars,
    seed,
    sourceBars: cleanBars.length,
    targetFirstPct: round2(targetFirstPct),
    stopFirstPct: round2(stopFirstPct),
    openAtClosePct: round2(openAtClosePct),
    avgR: round2(avgR),
    medianR: round2(medianR),
    p10R: round2(p10R),
    p90R: round2(p90R),
    avgClosePrice: round4(sumClose / paths),
    historicalSetups: histSetups,
    historicalTargetFirst: histTp,
    historicalStopFirst: histSl,
    historicalOpen: histOpen,
    historicalWinRatePct: round2(historicalWinRatePct),
    historicalAvgR: round2(historicalAvgR),
    verdict,
    summary,
  };
}
