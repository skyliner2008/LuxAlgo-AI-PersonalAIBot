/**
 * Correlation-Cluster & Sector-Concentration Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/SectorClusterGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite/invalid equity, notional, blank cluster, or threshold bounds fail closed
 *    (`INVALID_CLUSTER_INPUT`, `INVALID_CLUSTER_PARAMS`, `0x`).
 *  - Aggregates post-order gross exposure `%` of equity within `activeCluster` (case-insensitive,
 *    trimmed; other clusters ignored):
 *      - `> blockClusterPct` (default `60.0%`) -> `CLUSTER_CAP_BLOCKED` (`0x`).
 *      - `> taperClusterPct` (default `40.0%`) -> `CLUSTER_CAP_TAPER_HALF` (capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_CLUSTER_BALANCE` (`1.0x`).
 */

export const SECTOR_CLUSTER_DEFAULT_TAPER_PCT = 40.0;
export const SECTOR_CLUSTER_DEFAULT_BLOCK_PCT = 60.0;
export const SECTOR_CLUSTER_DEFAULT_TAPER_SCALE = 0.5;

export type SectorClusterBand =
  | "EXIT_EXEMPT"
  | "INVALID_CLUSTER_INPUT"
  | "CLUSTER_CAP_BLOCKED"
  | "CLUSTER_CAP_TAPER_HALF"
  | "CLEAR_CLUSTER_BALANCE";

export type SectorClusterReason =
  | "INVALID_CLUSTER_PARAMS"
  | "CLUSTER_CAP_BLOCKED"
  | "CLUSTER_CAP_TAPER";

export interface SectorClusterPosition {
  cluster: string;
  notionalUsd: number;
}

export interface SectorClusterInput {
  equity: number;
  activeCluster: string;
  existingPositions: readonly SectorClusterPosition[];
  candidateNotionalUsd: number;
  taperClusterPct?: number;
  blockClusterPct?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface SectorClusterResult {
  allowed: boolean;
  band: SectorClusterBand;
  reason: SectorClusterReason | null;
  currentClusterPct: number;
  postClusterPct: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

const CLUSTER_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

export function evaluateSectorClusterGuard(
  input: SectorClusterInput,
): SectorClusterResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : SECTOR_CLUSTER_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      currentClusterPct: 0,
      postClusterPct: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const invalid = (): SectorClusterResult => ({
    allowed: false,
    band: "INVALID_CLUSTER_INPUT",
    reason: "INVALID_CLUSTER_PARAMS",
    currentClusterPct: 0,
    postClusterPct: 0,
    scaleFactor: 0,
    riskMultiplier: 0,
    exemptedExit: false,
  });

  const active = (typeof input.activeCluster === "string" ? input.activeCluster : "")
    .replace(CLUSTER_HIDDEN_CHARS_RE, "")
    .trim()
    .toUpperCase();
  const taperPct = input.taperClusterPct ?? SECTOR_CLUSTER_DEFAULT_TAPER_PCT;
  const blockPct = input.blockClusterPct ?? SECTOR_CLUSTER_DEFAULT_BLOCK_PCT;

  if (
    active.length === 0 ||
    !Number.isFinite(input.equity) ||
    input.equity <= 0 ||
    !Number.isFinite(input.candidateNotionalUsd) ||
    input.candidateNotionalUsd < 0 ||
    !Number.isFinite(taperPct) ||
    !Number.isFinite(blockPct) ||
    taperPct < 0 ||
    blockPct <= 0 ||
    taperPct > blockPct
  ) {
    return invalid();
  }

  if (!Array.isArray(input.existingPositions)) return invalid();
  let currentGrossUsd = 0;
  for (const pos of input.existingPositions) {
    if (!pos || typeof pos !== "object") return invalid();
    const cluster = (typeof pos.cluster === "string" ? pos.cluster : "")
      .replace(CLUSTER_HIDDEN_CHARS_RE, "")
      .trim()
      .toUpperCase();
    if (cluster.length === 0 || !Number.isFinite(pos.notionalUsd) || pos.notionalUsd < 0) {
      return invalid();
    }
    if (cluster === active) {
      currentGrossUsd += pos.notionalUsd;
    }
  }

  const postGrossUsd = currentGrossUsd + input.candidateNotionalUsd;
  const currentClusterPct = (currentGrossUsd / input.equity) * 100.0;
  const postClusterPct = (postGrossUsd / input.equity) * 100.0;

  if (!Number.isFinite(currentClusterPct) || !Number.isFinite(postClusterPct)) {
    return invalid();
  }

  if (postClusterPct > blockPct) {
    return {
      allowed: false,
      band: "CLUSTER_CAP_BLOCKED",
      reason: "CLUSTER_CAP_BLOCKED",
      currentClusterPct,
      postClusterPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (postClusterPct > taperPct) {
    return {
      allowed: true,
      band: "CLUSTER_CAP_TAPER_HALF",
      reason: "CLUSTER_CAP_TAPER",
      currentClusterPct,
      postClusterPct,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_CLUSTER_BALANCE",
    reason: null,
    currentClusterPct,
    postClusterPct,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
