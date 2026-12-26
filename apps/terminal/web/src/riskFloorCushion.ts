export type FloorCushionTier = "safe" | "watch" | "danger" | "breached";

export const FLOOR_SAFE_MIN_R = 5;
export const FLOOR_WATCH_MIN_R = 2;

export interface RiskFloorCushionInput {
  equityUsd: number;
  floorUsd: number;
  startingEquityUsd: number;
  riskPerTradePct: number;
  breached?: string | null;
}

export interface RiskFloorCushionResult {
  equityUsd: number;
  floorUsd: number;
  cushionUsd: number;
  profitBufferUsd: number;
  oneRiskUsd: number;
  cushionR: number | null;
  tier: FloorCushionTier;
}

function safeFinite(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Pure TS cushion audit measuring current equity headroom above the trailing/max
 * drawdown floor in `$` and `R` multiples (`SAFE >=5R / WATCH >=2R / DANGER <2R`),
 * alongside realized/unrealized profit buffer above starting equity.
 */
export function computeRiskFloorCushion(
  input: RiskFloorCushionInput,
): RiskFloorCushionResult {
  const equityUsd = Math.max(0, safeFinite(input.equityUsd));
  const floorUsd = Math.max(0, safeFinite(input.floorUsd));
  const startingEquityUsd = Math.max(0, safeFinite(input.startingEquityUsd));
  const riskPct = Math.max(0, safeFinite(input.riskPerTradePct));

  const baseForR = startingEquityUsd > 0 ? startingEquityUsd : equityUsd;
  const oneRiskUsd = riskPct > 0 && baseForR > 0 ? baseForR * (riskPct / 100) : 0;
  const cushionUsd = Math.max(0, equityUsd - floorUsd);
  const profitBufferUsd =
    startingEquityUsd > 0 ? Math.max(0, equityUsd - startingEquityUsd) : 0;
  const cushionR = oneRiskUsd > 1e-9 ? cushionUsd / oneRiskUsd : null;

  const isBreached =
    (typeof input.breached === "string" && input.breached.trim().length > 0) ||
    equityUsd <= floorUsd + 1e-6;

  let tier: FloorCushionTier;
  if (isBreached) {
    tier = "breached";
  } else if (cushionR !== null && cushionR >= FLOOR_SAFE_MIN_R) {
    tier = "safe";
  } else if (cushionR !== null && cushionR >= FLOOR_WATCH_MIN_R) {
    tier = "watch";
  } else {
    tier = "danger";
  }

  return {
    equityUsd,
    floorUsd,
    cushionUsd,
    profitBufferUsd,
    oneRiskUsd,
    cushionR,
    tier,
  };
}
