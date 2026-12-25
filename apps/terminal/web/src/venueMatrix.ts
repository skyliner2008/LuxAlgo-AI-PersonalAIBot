export interface VenueLike {
  id: string;
  label: string;
  environment: string;
  active: boolean;
  configured: boolean;
  capabilities: {
    orderTypes: ReadonlyArray<string>;
    brackets: boolean;
    trailing: boolean;
    notionalMarket: boolean;
    fractional: boolean;
  };
  requiresLiveAcknowledgement: boolean;
  lastError?: string | null;
}

export interface VenueMatrixRow {
  id: string;
  label: string;
  environment: string;
  active: boolean;
  configured: boolean;
  brackets: boolean;
  trailing: boolean;
  notionalMarket: boolean;
  fractional: boolean;
  liveAckRequired: boolean;
  orderTypeCount: number;
  hasError: boolean;
  capabilityScore: number; // 0..4
  capabilityPct: number; // 0..100
}

export interface VenueMatrixSummary {
  rows: VenueMatrixRow[];
  totalVenues: number;
  configuredCount: number;
  liveVenuesCount: number;
  errorCount: number;
  activeVenueId: string | null;
  topCapabilityVenueId: string | null;
}

export function buildVenueCapabilityMatrix(venues: ReadonlyArray<VenueLike>): VenueMatrixSummary {
  const rows: VenueMatrixRow[] = [];
  let configuredCount = 0;
  let liveVenuesCount = 0;
  let errorCount = 0;
  let activeVenueId: string | null = null;
  let topRow: VenueMatrixRow | null = null;

  for (const v of venues) {
    const caps = v.capabilities ?? {
      orderTypes: [],
      brackets: false,
      trailing: false,
      notionalMarket: false,
      fractional: false,
    };
    const brackets = Boolean(caps.brackets);
    const trailing = Boolean(caps.trailing);
    const notionalMarket = Boolean(caps.notionalMarket);
    const fractional = Boolean(caps.fractional);
    const score = (brackets ? 1 : 0) + (trailing ? 1 : 0) + (notionalMarket ? 1 : 0) + (fractional ? 1 : 0);
    const hasError = typeof v.lastError === "string" && v.lastError.trim().length > 0;
    const orderTypeCount = Array.isArray(caps.orderTypes) ? caps.orderTypes.length : 0;

    if (v.configured) configuredCount++;
    if (v.environment.trim().toLowerCase() === "live") liveVenuesCount++;
    if (hasError) errorCount++;
    if (v.active && activeVenueId === null) activeVenueId = v.id;

    const row: VenueMatrixRow = {
      id: v.id,
      label: v.label,
      environment: v.environment,
      active: Boolean(v.active),
      configured: Boolean(v.configured),
      brackets,
      trailing,
      notionalMarket,
      fractional,
      liveAckRequired: Boolean(v.requiresLiveAcknowledgement),
      orderTypeCount,
      hasError,
      capabilityScore: score,
      capabilityPct: (score / 4) * 100,
    };
    rows.push(row);

    if (
      topRow === null ||
      row.capabilityScore > topRow.capabilityScore ||
      (row.capabilityScore === topRow.capabilityScore && row.active && !topRow.active)
    ) {
      topRow = row;
    }
  }

  return {
    rows,
    totalVenues: rows.length,
    configuredCount,
    liveVenuesCount,
    errorCount,
    activeVenueId,
    topCapabilityVenueId: topRow?.id ?? null,
  };
}
