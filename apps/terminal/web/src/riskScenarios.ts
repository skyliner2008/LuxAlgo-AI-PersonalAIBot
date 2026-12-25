export type PropMaxLossMode =
  | "trailing-realized-eod"
  | "trailing-intraday-unrealized"
  | "trailing-locks-at-initial"
  | "static-initial";

export interface PropScenarioPreset {
  id: "ftmo-100k" | "apex-50k-trailing" | "fundednext-100k" | "conservative-static";
  label: string;
  accountSize: number;
  dailyLossPct: number;
  maxLossPct: number;
  maxRiskPerTradePct: number;
  maxLossMode: PropMaxLossMode;
  payoutBufferUsd: number;
}

export type SurvivalTier = "safe" | "moderate" | "fragile";

export interface DrawdownStressResult {
  accountSize: number;
  dailyLossUsd: number;
  maxLossUsd: number;
  maxFloorUsd: number;
  riskPerTradeUsd: number;
  consecutiveLossesToDaily: number;
  consecutiveLossesToMax: number;
  bufferRatioPct: number;
  survivalTier: SurvivalTier;
  steps: Array<{ losses: number; equity: number; breached: boolean }>;
}

export const PROP_SCENARIO_PRESETS: readonly PropScenarioPreset[] = [
  {
    id: "ftmo-100k",
    label: "FTMO 100K",
    accountSize: 100_000,
    dailyLossPct: 5,
    maxLossPct: 10,
    maxRiskPerTradePct: 1.0,
    maxLossMode: "static-initial",
    payoutBufferUsd: 2_500,
  },
  {
    id: "apex-50k-trailing",
    label: "Apex 50K Trailing",
    accountSize: 50_000,
    dailyLossPct: 3,
    maxLossPct: 5,
    maxRiskPerTradePct: 0.5,
    maxLossMode: "trailing-intraday-unrealized",
    payoutBufferUsd: 2_000,
  },
  {
    id: "fundednext-100k",
    label: "FundedNext 100K",
    accountSize: 100_000,
    dailyLossPct: 5,
    maxLossPct: 10,
    maxRiskPerTradePct: 0.75,
    maxLossMode: "trailing-locks-at-initial",
    payoutBufferUsd: 3_000,
  },
  {
    id: "conservative-static",
    label: "Conservative Static",
    accountSize: 100_000,
    dailyLossPct: 2.5,
    maxLossPct: 6,
    maxRiskPerTradePct: 0.5,
    maxLossMode: "static-initial",
    payoutBufferUsd: 4_000,
  },
];

export function validateRiskConfigDraft(input: {
  dailyLossPct: number;
  maxLossPct: number;
  maxRiskPerTradePct: number;
}): boolean {
  const { dailyLossPct, maxLossPct, maxRiskPerTradePct } = input;
  if (
    !Number.isFinite(dailyLossPct) ||
    !Number.isFinite(maxLossPct) ||
    !Number.isFinite(maxRiskPerTradePct)
  ) {
    return false;
  }
  if (dailyLossPct < 0.5 || dailyLossPct > 20) return false;
  if (maxLossPct < 1 || maxLossPct > 50) return false;
  if (maxRiskPerTradePct < 0.1 || maxRiskPerTradePct > 5) return false;
  if (dailyLossPct > maxLossPct) return false;
  if (maxRiskPerTradePct > dailyLossPct) return false;
  return true;
}

export function computeDrawdownStress(input: {
  accountSize: number;
  dailyLossPct: number;
  maxLossPct: number;
  riskPerTradePct: number;
  payoutBufferUsd: number;
}): DrawdownStressResult {
  const accountSize =
    Number.isFinite(input.accountSize) && input.accountSize > 0
      ? Math.max(1_000, input.accountSize)
      : 100_000;
  const dailyLossPct =
    Number.isFinite(input.dailyLossPct) && input.dailyLossPct > 0
      ? Math.min(50, input.dailyLossPct)
      : 5;
  const maxLossPct =
    Number.isFinite(input.maxLossPct) && input.maxLossPct > 0
      ? Math.min(80, input.maxLossPct)
      : 10;
  const riskPerTradePct =
    Number.isFinite(input.riskPerTradePct) && input.riskPerTradePct > 0
      ? Math.min(25, input.riskPerTradePct)
      : 1;
  const payoutBufferUsd =
    Number.isFinite(input.payoutBufferUsd) && input.payoutBufferUsd >= 0
      ? input.payoutBufferUsd
      : 0;

  const dailyLossUsd = accountSize * (dailyLossPct / 100);
  const maxLossUsd = accountSize * (maxLossPct / 100);
  const maxFloorUsd = accountSize - maxLossUsd;
  const riskPerTradeUsd = accountSize * (riskPerTradePct / 100);

  const consecutiveLossesToDaily = Math.max(0, Math.floor((dailyLossPct + 1e-9) / riskPerTradePct));
  const consecutiveLossesToMax = Math.max(0, Math.floor((maxLossPct + 1e-9) / riskPerTradePct));
  const bufferRatioPct = maxLossUsd > 0 ? Math.min(200, (payoutBufferUsd / maxLossUsd) * 100) : 0;

  const survivalTier: SurvivalTier =
    consecutiveLossesToMax >= 10
      ? "safe"
      : consecutiveLossesToMax >= 6
        ? "moderate"
        : "fragile";

  const r = riskPerTradePct / 100;
  const steps = [3, 5, 8, 10].map((losses) => {
    const equity = accountSize * Math.pow(1 - r, losses);
    return {
      losses,
      equity,
      breached: equity <= maxFloorUsd + 1e-6,
    };
  });

  return {
    accountSize,
    dailyLossUsd,
    maxLossUsd,
    maxFloorUsd,
    riskPerTradeUsd,
    consecutiveLossesToDaily,
    consecutiveLossesToMax,
    bufferRatioPct,
    survivalTier,
    steps,
  };
}
