export type PineDiagHealthTier = "clean" | "warn" | "heavy";

export const PINE_WARN_COUNT_THRESHOLD = 1;
export const PINE_HEAVY_WARN_THRESHOLD = 5;
export const PINE_DRAW_WARN_BUDGET = 120;
export const PINE_DRAW_HEAVY_BUDGET = 300;
export const PINE_ALERT_DENSITY_WARN_PCT = 10;
export const PINE_MIN_NOISY_ALERTS = 5;

export interface PineDiagResultLike {
  barsEvaluated?: number;
  boxes?: readonly unknown[];
  lines?: readonly unknown[];
  labels?: readonly unknown[];
  tables?: readonly unknown[];
  alerts?: readonly unknown[];
  warnings?: readonly unknown[];
}

export interface PineDiagHealthSummary {
  boxes: number;
  lines: number;
  labels: number;
  tables: number;
  totalDrawObjects: number;
  alertCount: number;
  warningCount: number;
  barsEvaluated: number;
  alertsPer100Bars: number;
  drawBudgetPct: number;
  isNoisyAlerts: boolean;
  tier: PineDiagHealthTier;
}

/**
 * Pure TS PineTS execution diagnostic health audit: aggregates alert density
 * (alerts per 100 bars), warning count, and drawing object budget
 * (`boxes + lines + labels + tables`) into `clean / warn / heavy`.
 */
export function evaluatePineDiagHealth(
  result: PineDiagResultLike | null | undefined,
): PineDiagHealthSummary {
  if (!result) {
    return {
      boxes: 0,
      lines: 0,
      labels: 0,
      tables: 0,
      totalDrawObjects: 0,
      alertCount: 0,
      warningCount: 0,
      barsEvaluated: 0,
      alertsPer100Bars: 0,
      drawBudgetPct: 0,
      isNoisyAlerts: false,
      tier: "clean",
    };
  }

  const boxes = result.boxes?.length ?? 0;
  const lines = result.lines?.length ?? 0;
  const labels = result.labels?.length ?? 0;
  const tables = result.tables?.length ?? 0;
  const totalDrawObjects = boxes + lines + labels + tables;
  const alertCount = result.alerts?.length ?? 0;
  const warningCount = result.warnings?.length ?? 0;
  const barsEvaluated =
    typeof result.barsEvaluated === "number" &&
    Number.isFinite(result.barsEvaluated) &&
    result.barsEvaluated > 0
      ? Math.floor(result.barsEvaluated)
      : 0;

  const alertsPer100Bars =
    barsEvaluated > 0 ? (alertCount / barsEvaluated) * 100 : 0;
  const drawBudgetPct = (totalDrawObjects / PINE_DRAW_HEAVY_BUDGET) * 100;
  const isNoisyAlerts =
    alertCount >= PINE_MIN_NOISY_ALERTS &&
    alertsPer100Bars >= PINE_ALERT_DENSITY_WARN_PCT;

  const tier: PineDiagHealthTier =
    warningCount >= PINE_HEAVY_WARN_THRESHOLD ||
    totalDrawObjects >= PINE_DRAW_HEAVY_BUDGET
      ? "heavy"
      : warningCount >= PINE_WARN_COUNT_THRESHOLD ||
          totalDrawObjects >= PINE_DRAW_WARN_BUDGET ||
          isNoisyAlerts
        ? "warn"
        : "clean";

  return {
    boxes,
    lines,
    labels,
    tables,
    totalDrawObjects,
    alertCount,
    warningCount,
    barsEvaluated,
    alertsPer100Bars,
    drawBudgetPct,
    isNoisyAlerts,
    tier,
  };
}
