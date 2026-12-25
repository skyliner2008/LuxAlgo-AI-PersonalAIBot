import { symbolsMatchChart } from "./positionLines.js";

export interface ExposurePositionLike {
  symbol: string;
  quantity: number;
  marketValue?: number;
  currentPrice?: number;
  averageEntryPrice?: number;
}

export type ExposureSeverity = "ok" | "warning" | "blocked";

export interface CombinedExposureInput {
  positions: ReadonlyArray<ExposurePositionLike>;
  symbol: string;
  side: "buy" | "sell";
  draftNotionalUsd: number;
  draftRiskUsd?: number;
  notionalCapUsd?: number | null;
  dailyHeadroomUsd?: number | null;
}

export interface CombinedExposureResult {
  existingSymbolNotional: number;
  existingSignedNotional: number;
  draftNotional: number;
  projectedSymbolNotional: number;
  totalPortfolioNotional: number;
  projectedPortfolioNotional: number;
  isReducing: boolean;
  capUtilizationPct: number | null;
  remainingCapUsd: number | null;
  exceedsCap: boolean;
  headroomUtilizationPct: number | null;
  exceedsHeadroom: boolean;
  severity: ExposureSeverity;
}

function posSignedNotional(p: ExposurePositionLike): number {
  const qty = typeof p.quantity === "number" && Number.isFinite(p.quantity) ? p.quantity : 0;
  if (qty === 0) return 0;
  const mv = typeof p.marketValue === "number" && Number.isFinite(p.marketValue) ? p.marketValue : NaN;
  if (Number.isFinite(mv) && Math.abs(mv) > 0) {
    return qty >= 0 ? Math.abs(mv) : -Math.abs(mv);
  }
  const px =
    typeof p.currentPrice === "number" && Number.isFinite(p.currentPrice) && p.currentPrice > 0
      ? p.currentPrice
      : typeof p.averageEntryPrice === "number" && Number.isFinite(p.averageEntryPrice) && p.averageEntryPrice > 0
        ? p.averageEntryPrice
        : 0;
  return qty * px;
}

export function evaluateCombinedExposure(input: CombinedExposureInput): CombinedExposureResult {
  let existingSignedNotional = 0;
  let totalPortfolioNotional = 0;

  for (const p of input.positions) {
    const signed = posSignedNotional(p);
    const abs = Math.abs(signed);
    if (abs <= 0) continue;
    totalPortfolioNotional += abs;
    if (symbolsMatchChart(p.symbol, input.symbol)) {
      existingSignedNotional += signed;
    }
  }

  const existingSymbolNotional = Math.abs(existingSignedNotional);
  const draftNotional =
    typeof input.draftNotionalUsd === "number" && Number.isFinite(input.draftNotionalUsd) && input.draftNotionalUsd > 0
      ? input.draftNotionalUsd
      : 0;
  const draftSigned = input.side === "buy" ? draftNotional : -draftNotional;
  const projectedSigned = existingSignedNotional + draftSigned;
  const projectedSymbolNotional = Math.abs(projectedSigned);
  const isReducing = draftNotional > 0 && existingSymbolNotional > 0 && projectedSymbolNotional < existingSymbolNotional;
  const projectedPortfolioNotional = Math.max(0, totalPortfolioNotional - existingSymbolNotional + projectedSymbolNotional);

  const cap =
    typeof input.notionalCapUsd === "number" && Number.isFinite(input.notionalCapUsd) && input.notionalCapUsd > 0
      ? input.notionalCapUsd
      : null;
  const capUtilizationPct = cap !== null ? (projectedSymbolNotional / cap) * 100 : null;
  const remainingCapUsd = cap !== null ? Math.max(0, cap - existingSymbolNotional) : null;
  const exceedsCap = cap !== null && !isReducing && projectedSymbolNotional > cap + 1e-6;

  const riskUsd =
    typeof input.draftRiskUsd === "number" && Number.isFinite(input.draftRiskUsd) && input.draftRiskUsd > 0
      ? input.draftRiskUsd
      : 0;
  const headroom =
    typeof input.dailyHeadroomUsd === "number" && Number.isFinite(input.dailyHeadroomUsd)
      ? input.dailyHeadroomUsd
      : null;
  const headroomUtilizationPct =
    headroom === null || riskUsd <= 0
      ? null
      : headroom > 0
        ? (riskUsd / headroom) * 100
        : 999;
  const exceedsHeadroom =
    headroom !== null && riskUsd > 0 && !isReducing && (headroom <= 0 || riskUsd > headroom + 1e-6);

  const severity: ExposureSeverity =
    exceedsCap || exceedsHeadroom
      ? "blocked"
      : (capUtilizationPct !== null && !isReducing && capUtilizationPct >= 80) ||
          (headroomUtilizationPct !== null && !isReducing && headroomUtilizationPct >= 75)
        ? "warning"
        : "ok";

  return {
    existingSymbolNotional,
    existingSignedNotional,
    draftNotional,
    projectedSymbolNotional,
    totalPortfolioNotional,
    projectedPortfolioNotional,
    isReducing,
    capUtilizationPct,
    remainingCapUsd,
    exceedsCap,
    headroomUtilizationPct,
    exceedsHeadroom,
    severity,
  };
}
