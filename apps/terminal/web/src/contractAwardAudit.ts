export interface ContractAwardLike {
  agency?: string | null;
  amountUsd?: number | null;
  actionDate?: string | null;
  recipient?: { name?: string | null; tickers?: ReadonlyArray<string> } | null;
}

export interface ContractAgencyShare {
  agency: string;
  count: number;
  amountUsd: number;
  sharePct: number;
}

export interface ContractLargestAward {
  agency: string;
  label: string;
  amountUsd: number;
  actionDate: string | null;
}

export interface ContractAwardAuditSummary {
  totalContracts: number;
  pricedContracts: number;
  skippedUnpriced: number;
  totalAwardUsd: number;
  megaAwardCount: number;
  topAgency: ContractAgencyShare | null;
  agencies: ContractAgencyShare[];
  isConcentrated: boolean;
  largestAward: ContractLargestAward | null;
}

export const MEGA_AWARD_THRESHOLD_USD = 100_000_000;
export const AGENCY_CONCENTRATION_WARN_PCT = 60;

/**
 * Pure TS audit aggregating federal contract awards by agency, computing total award `$`,
 * top agency share `%`, >=60% concentration flag (suppressed on single-award sets),
 * and >=$100M mega-award badge count.
 */
export function auditContractAwards(
  contracts: readonly ContractAwardLike[],
  megaThresholdUsd = MEGA_AWARD_THRESHOLD_USD,
): ContractAwardAuditSummary {
  const safeMega =
    Number.isFinite(megaThresholdUsd) && megaThresholdUsd > 0
      ? megaThresholdUsd
      : MEGA_AWARD_THRESHOLD_USD;

  const agencyAcc = new Map<string, { count: number; amountUsd: number }>();
  let totalContracts = 0;
  let pricedContracts = 0;
  let skippedUnpriced = 0;
  let totalAwardUsd = 0;
  let megaAwardCount = 0;
  let largestAward: ContractLargestAward | null = null;

  for (const ct of contracts) {
    if (!ct) continue;
    totalContracts += 1;
    const agency = (ct.agency ?? "").trim() || "Unknown Agency";
    const amt =
      typeof ct.amountUsd === "number" && Number.isFinite(ct.amountUsd) && ct.amountUsd > 0
        ? ct.amountUsd
        : null;

    let entry = agencyAcc.get(agency);
    if (!entry) {
      entry = { count: 0, amountUsd: 0 };
      agencyAcc.set(agency, entry);
    }
    entry.count += 1;

    if (amt === null) {
      skippedUnpriced += 1;
      continue;
    }

    pricedContracts += 1;
    totalAwardUsd += amt;
    entry.amountUsd += amt;
    if (amt >= safeMega) megaAwardCount += 1;

    if (largestAward === null || amt > largestAward.amountUsd) {
      const ticker = ct.recipient?.tickers?.[0]?.trim();
      const label = ticker || (ct.recipient?.name ?? "").trim() || agency;
      largestAward = {
        agency,
        label,
        amountUsd: amt,
        actionDate: typeof ct.actionDate === "string" && ct.actionDate.trim() ? ct.actionDate.trim() : null,
      };
    }
  }

  const agencies: ContractAgencyShare[] = Array.from(agencyAcc.entries())
    .map(([agency, acc]) => ({
      agency,
      count: acc.count,
      amountUsd: acc.amountUsd,
      sharePct: totalAwardUsd > 0 ? (acc.amountUsd / totalAwardUsd) * 100 : 0,
    }))
    .sort((a, b) => (b.amountUsd - a.amountUsd) || (b.count - a.count) || a.agency.localeCompare(b.agency));

  const topAgency = agencies[0] ?? null;
  const isConcentrated =
    topAgency !== null &&
    pricedContracts >= 2 &&
    totalAwardUsd > 0 &&
    topAgency.sharePct >= AGENCY_CONCENTRATION_WARN_PCT;

  return {
    totalContracts,
    pricedContracts,
    skippedUnpriced,
    totalAwardUsd,
    megaAwardCount,
    topAgency,
    agencies,
    isConcentrated,
    largestAward,
  };
}
