import type { InsiderFilingLike } from "./insiderCluster.js";

export type InsiderRoleBucket = "c_suite" | "director" | "owner_10pct" | "other";

export type InsiderConvictionTier =
  | "c_suite_buy"
  | "c_suite_sell"
  | "mixed"
  | "non_exec"
  | "empty";

export interface InsiderRoleBucketRow {
  role: InsiderRoleBucket;
  buyCount: number;
  sellCount: number;
  totalCount: number;
  buyUsd: number;
  sellUsd: number;
  netUsd: number;
}

export interface InsiderRoleMixSummary {
  rows: InsiderRoleBucketRow[];
  totalFilings: number;
  totalBuys: number;
  totalSells: number;
  cSuiteBuyCount: number;
  cSuiteSellCount: number;
  cSuiteNetUsd: number;
  dominantRole: InsiderRoleBucket | null;
  convictionTier: InsiderConvictionTier;
}

const ROLE_ORDER: readonly InsiderRoleBucket[] = [
  "c_suite",
  "director",
  "owner_10pct",
  "other",
];

const C_SUITE_ABBR_RE = /\b(?:ceo|cfo|coo|cto|cio|cmo|cso|clo|cpo|cro|cao)\b/;
const C_SUITE_FULL_RE = /\bchief\s+\w+\s+officer\b/;
const OWNER_10PCT_RE =
  /10\s*%|ten[\s-]+percent|10pct|beneficial\s+owner|principal\s+stockholder|major\s+shareholder/;
const DIRECTOR_RE = /\b(?:director|chair(?:man|woman|person)?|board\s+member|trustee)\b/;

function computeNotionalUsd(
  shares: number | null | undefined,
  price: number | null | undefined,
): number {
  if (typeof shares !== "number" || typeof price !== "number") return 0;
  if (!Number.isFinite(shares) || !Number.isFinite(price) || shares <= 0 || price <= 0) return 0;
  return shares * price;
}

/**
 * Classifies SEC Form 4 insider titles into `c_suite / director / owner_10pct / other`.
 * Distinguishes active executives (`President`, `CEO`, `CFO`, `Chief ... Officer`) from
 * `Vice President` / `SVP` / `EVP` unless an explicit C-suite role is also present.
 */
export function classifyInsiderRole(title: string | null | undefined): InsiderRoleBucket {
  if (typeof title !== "string") return "other";
  const norm = title.trim().toLowerCase().replace(/\s+/g, " ");
  if (norm.length === 0) return "other";

  const withoutVp = norm.replace(/\b(?:executive|senior|assistant)?\s*vice\s+president\b/g, "");
  if (C_SUITE_ABBR_RE.test(norm) || C_SUITE_FULL_RE.test(norm) || /\bpresident\b/.test(withoutVp)) {
    return "c_suite";
  }
  if (OWNER_10PCT_RE.test(norm)) {
    return "owner_10pct";
  }
  if (DIRECTOR_RE.test(norm)) {
    return "director";
  }
  return "other";
}

/**
 * Computes open-market (`code === "P" | "S"`) Form 4 buy/sell skew segmented by insider role,
 * surfacing whether conviction is led by C-suite executives vs non-executive holders.
 */
export function computeInsiderRoleMix(
  filings: ReadonlyArray<InsiderFilingLike>,
): InsiderRoleMixSummary {
  const map = new Map<InsiderRoleBucket, InsiderRoleBucketRow>();
  for (const role of ROLE_ORDER) {
    map.set(role, {
      role,
      buyCount: 0,
      sellCount: 0,
      totalCount: 0,
      buyUsd: 0,
      sellUsd: 0,
      netUsd: 0,
    });
  }

  let totalFilings = 0;
  let totalBuys = 0;
  let totalSells = 0;

  for (const row of filings) {
    const code = (row?.code ?? "").trim().toUpperCase();
    const isBuy = code === "P";
    const isSell = code === "S";
    if (!isBuy && !isSell) continue;

    const role = classifyInsiderRole(row?.insider?.title);
    const bucket = map.get(role)!;
    const notional = computeNotionalUsd(row?.shares, row?.pricePerShare);

    totalFilings += 1;
    bucket.totalCount += 1;
    if (isBuy) {
      totalBuys += 1;
      bucket.buyCount += 1;
      bucket.buyUsd += notional;
    } else {
      totalSells += 1;
      bucket.sellCount += 1;
      bucket.sellUsd += notional;
    }
    bucket.netUsd = bucket.buyUsd - bucket.sellUsd;
  }

  const rows = ROLE_ORDER.map((r) => map.get(r)!);
  const cSuite = map.get("c_suite")!;

  let dominantRole: InsiderRoleBucket | null = null;
  let dominantCount = 0;
  for (const r of rows) {
    if (r.totalCount > dominantCount) {
      dominantCount = r.totalCount;
      dominantRole = r.role;
    }
  }

  const convictionTier: InsiderConvictionTier =
    totalFilings === 0
      ? "empty"
      : cSuite.buyCount === 0 && cSuite.sellCount === 0
        ? "non_exec"
        : cSuite.buyCount > 0 && cSuite.sellCount === 0
          ? "c_suite_buy"
          : cSuite.sellCount > 0 && cSuite.buyCount === 0
            ? "c_suite_sell"
            : "mixed";

  return {
    rows,
    totalFilings,
    totalBuys,
    totalSells,
    cSuiteBuyCount: cSuite.buyCount,
    cSuiteSellCount: cSuite.sellCount,
    cSuiteNetUsd: cSuite.netUsd,
    dominantRole,
    convictionTier,
  };
}
