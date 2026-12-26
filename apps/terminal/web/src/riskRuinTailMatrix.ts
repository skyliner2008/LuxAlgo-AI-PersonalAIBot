import { computeRiskOfRuin } from "./riskOfRuin.js";

export type RuinTailCellTier = "safe" | "caution" | "danger";

export const DEFAULT_DD_TIERS: readonly number[] = [5, 8, 10];
export const DEFAULT_RISK_BANDS: readonly number[] = [0.5, 1.0, 1.5];

export interface RuinTailMatrixInput {
  winRate: number;
  avgWinR: number;
  avgLossR?: number;
  ddTiers?: readonly number[];
  riskBands?: readonly number[];
}

export interface RuinTailCell {
  ddPct: number;
  riskPct: number;
  riskOfRuinPct: number;
  survivalPct: number;
  unitsToRuin: number;
  /** Survival-adjusted expected account gain (%) per trade. */
  payoutEfficiencyPct: number;
  tier: RuinTailCellTier;
}

export interface RuinTailRow {
  ddPct: number;
  cells: RuinTailCell[];
}

export interface RuinTailMatrixResult {
  valid: boolean;
  expectancyR: number;
  ddTiers: number[];
  riskBands: number[];
  rows: RuinTailRow[];
  safeCellCount: number;
  totalCells: number;
  bestSafeCell: RuinTailCell | null;
}

function classifyCell(ruinPct: number): RuinTailCellTier {
  if (ruinPct < 5) return "safe";
  if (ruinPct < 20) return "caution";
  return "danger";
}

/**
 * Pure TS 3x3 tail-risk ruin & payout-efficiency matrix across drawdown tiers
 * (`5% / 8% / 10%`) and risk-per-trade bands (`0.5% / 1.0% / 1.5%`).
 * Reuses `computeRiskOfRuin` from `riskOfRuin.ts` with zero duplicate math.
 */
export function buildRuinTailMatrix(
  input: RuinTailMatrixInput,
): RuinTailMatrixResult {
  const ddTiers = (input.ddTiers ?? DEFAULT_DD_TIERS).filter(
    (v) => Number.isFinite(v) && v > 0,
  );
  const riskBands = (input.riskBands ?? DEFAULT_RISK_BANDS).filter(
    (v) => Number.isFinite(v) && v > 0,
  );

  if (ddTiers.length === 0 || riskBands.length === 0) {
    return {
      valid: false,
      expectancyR: 0,
      ddTiers: [],
      riskBands: [],
      rows: [],
      safeCellCount: 0,
      totalCells: 0,
      bestSafeCell: null,
    };
  }

  let expectancyR = 0;
  let valid = false;
  let safeCellCount = 0;
  let totalCells = 0;
  let bestSafeCell: RuinTailCell | null = null;
  const rows: RuinTailRow[] = [];

  for (const ddPct of ddTiers) {
    const cells: RuinTailCell[] = [];
    for (const riskPct of riskBands) {
      const ror = computeRiskOfRuin({
        winRate: input.winRate,
        avgWinR: input.avgWinR,
        avgLossR: input.avgLossR ?? 1,
        riskPerTradePct: riskPct,
        maxDrawdownPct: ddPct,
      });
      if (!ror.valid) {
        return {
          valid: false,
          expectancyR: 0,
          ddTiers: [],
          riskBands: [],
          rows: [],
          safeCellCount: 0,
          totalCells: 0,
          bestSafeCell: null,
        };
      }
      valid = true;
      expectancyR = ror.expectancyR;
      const survivalPct = Math.max(0, Math.min(100, 100 - ror.riskOfRuinPct));
      const payoutEfficiencyPct =
        ror.expectancyR > 0 ? (survivalPct / 100) * ror.expectancyR * riskPct : 0;
      const tier = classifyCell(ror.riskOfRuinPct);
      const cell: RuinTailCell = {
        ddPct,
        riskPct,
        riskOfRuinPct: ror.riskOfRuinPct,
        survivalPct,
        unitsToRuin: ror.unitsToRuin,
        payoutEfficiencyPct,
        tier,
      };
      cells.push(cell);
      totalCells += 1;
      if (tier === "safe") {
        safeCellCount += 1;
        if (
          !bestSafeCell ||
          cell.payoutEfficiencyPct > bestSafeCell.payoutEfficiencyPct
        ) {
          bestSafeCell = cell;
        }
      }
    }
    rows.push({ ddPct, cells });
  }

  return {
    valid,
    expectancyR,
    ddTiers,
    riskBands,
    rows,
    safeCellCount,
    totalCells,
    bestSafeCell,
  };
}
