export type InstPillarSignal = "bull" | "bear" | "neutral" | "none";

export type InstConvictionTier =
  | "empty"
  | "strong_bull"
  | "lean_bull"
  | "mixed"
  | "lean_bear"
  | "strong_bear";

export interface InstPillarItem {
  id: "whale" | "insider" | "congress" | "contracts";
  signal: InstPillarSignal;
  weight: number;
}

export interface InstConvictionInput {
  whale: {
    grossTotal?: number | null;
    regime?: string | null;
  };
  insider: {
    totalFilings?: number | null;
    convictionTier?: string | null;
  };
  congress: {
    total?: number | null;
    bias?: string | null;
    isBipartisanBuy?: boolean | null;
  };
  contracts: {
    pricedContracts?: number | null;
    megaAwardCount?: number | null;
    totalAwardUsd?: number | null;
  };
}

export interface InstConvictionMatrix {
  pillars: InstPillarItem[];
  activeCount: number;
  bullCount: number;
  bearCount: number;
  neutralCount: number;
  score: number;
  tier: InstConvictionTier;
}

export const CONTRACT_TAILWIND_USD = 100_000_000;

function signalWeight(s: InstPillarSignal): number {
  if (s === "bull") return 1;
  if (s === "bear") return -1;
  return 0;
}

/**
 * Pure TS 4-pillar institutional conviction matrix synthesizing Whale Net Flow,
 * SEC Form 4 Insider Role Mix, Congress Skew, and Gov-Contract award momentum
 * into a bounded `-100..+100` score. Guards `strong_bull` / `strong_bear` to
 * require at least 2 agreeing pillars so a single source cannot dominate.
 */
export function evaluateInstConviction(
  input: InstConvictionInput,
): InstConvictionMatrix {
  const whaleGross = input.whale.grossTotal ?? 0;
  const whaleRegime = (input.whale.regime ?? "").trim().toLowerCase();
  const whaleSignal: InstPillarSignal =
    whaleGross <= 0
      ? "none"
      : whaleRegime === "call_heavy" || whaleRegime === "extreme_call"
        ? "bull"
        : whaleRegime === "put_heavy" || whaleRegime === "extreme_put"
          ? "bear"
          : "neutral";

  const insiderCount = input.insider.totalFilings ?? 0;
  const insiderTier = (input.insider.convictionTier ?? "").trim().toLowerCase();
  const insiderSignal: InstPillarSignal =
    insiderCount <= 0 || insiderTier === "empty"
      ? "none"
      : insiderTier === "c_suite_buy"
        ? "bull"
        : insiderTier === "c_suite_sell"
          ? "bear"
          : "neutral";

  const congTotal = input.congress.total ?? 0;
  const congBias = (input.congress.bias ?? "").trim().toLowerCase();
  const congressSignal: InstPillarSignal =
    congTotal <= 0 || congBias === "none"
      ? "none"
      : congBias === "buy"
        ? "bull"
        : congBias === "sell"
          ? "bear"
          : "neutral";

  const priced = input.contracts.pricedContracts ?? 0;
  const mega = input.contracts.megaAwardCount ?? 0;
  const totalUsd = input.contracts.totalAwardUsd ?? 0;
  const contractsSignal: InstPillarSignal =
    priced <= 0
      ? "none"
      : mega > 0 || totalUsd >= CONTRACT_TAILWIND_USD
        ? "bull"
        : "neutral";

  const pillars: InstPillarItem[] = [
    { id: "whale", signal: whaleSignal, weight: signalWeight(whaleSignal) },
    { id: "insider", signal: insiderSignal, weight: signalWeight(insiderSignal) },
    { id: "congress", signal: congressSignal, weight: signalWeight(congressSignal) },
    { id: "contracts", signal: contractsSignal, weight: signalWeight(contractsSignal) },
  ];

  let activeCount = 0;
  let bullCount = 0;
  let bearCount = 0;
  let neutralCount = 0;
  let rawSum = 0;

  for (const p of pillars) {
    if (p.signal === "none") continue;
    activeCount += 1;
    rawSum += p.weight;
    if (p.signal === "bull") bullCount += 1;
    else if (p.signal === "bear") bearCount += 1;
    else neutralCount += 1;
  }

  if (activeCount === 0) {
    return {
      pillars,
      activeCount: 0,
      bullCount: 0,
      bearCount: 0,
      neutralCount: 0,
      score: 0,
      tier: "empty",
    };
  }

  const score = (rawSum / activeCount) * 100;
  let tier: InstConvictionTier;
  if (bullCount >= 2 && score >= 50) {
    tier = "strong_bull";
  } else if (bearCount >= 2 && score <= -50) {
    tier = "strong_bear";
  } else if (score > 0) {
    tier = "lean_bull";
  } else if (score < 0) {
    tier = "lean_bear";
  } else {
    tier = "mixed";
  }

  return {
    pillars,
    activeCount,
    bullCount,
    bearCount,
    neutralCount,
    score,
    tier,
  };
}
