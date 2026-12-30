/**
 * Checks 99–100 (SectorClusterGuard) extracted from `scripts/chaos/wave88-checks.ts`
 * (Wave 111, Cycle 621) — strict acyclic DAG, zero test drift.
 */
import {
  evaluatePreTradeAdmission,
  evaluateSectorClusterGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export function runWave88SectorChecks(fx: {
  baseInput: Parameters<typeof evaluatePreTradeAdmission>[0];
  full26: Parameters<typeof evaluatePreTradeAdmission>[0];
  reduceBase: Parameters<typeof evaluatePreTradeAdmission>[0];
  atrTaper: Parameters<typeof evaluatePreTradeAdmission>[0]["atrShock"];
  atrInvalid: Parameters<typeof evaluatePreTradeAdmission>[0]["atrShock"];
  dbTaper: Parameters<typeof evaluatePreTradeAdmission>[0]["directionalBeta"];
  dbInvalid: Parameters<typeof evaluatePreTradeAdmission>[0]["directionalBeta"];
  vpTaper: Parameters<typeof evaluatePreTradeAdmission>[0]["volumeParticipation"];
  vpInvalid: Parameters<typeof evaluatePreTradeAdmission>[0]["volumeParticipation"];
  expectedSStar: number;
  expectedMult29: number;
}): ChaosCheckEntry[] {
  // Check 99: Correlation-Cluster & Sector-Concentration Guard Parity (TS == Kotlin)
  let sc99Passed = false;
  let sc99Detail = "";
  try {
    const clear40 = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "crypto_major",
      existingPositions: [
        { cluster: "CRYPTO_MAJOR", notionalUsd: 20_000 },
        { cluster: "FX_G10", notionalUsd: 50_000 },
      ],
      candidateNotionalUsd: 20_000,
      baseRiskMultiplier: 0.8,
    });
    const taper50 = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "METALS",
      existingPositions: [{ cluster: "metals", notionalUsd: 30_000 }],
      candidateNotionalUsd: 20_000,
      baseRiskMultiplier: 0.8,
    });
    const block65 = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "US_EQUITY",
      existingPositions: [{ cluster: "US_EQUITY", notionalUsd: 45_000 }],
      candidateNotionalUsd: 20_000,
      baseRiskMultiplier: 0.8,
    });
    const capped = evaluateSectorClusterGuard({
      equity: 100_000,
      activeCluster: "FX_G10",
      existingPositions: [{ cluster: "FX_G10", notionalUsd: 30_000 }],
      candidateNotionalUsd: 20_000,
      taperScale: 1.8,
    });
    const invCluster = evaluateSectorClusterGuard({ equity: 100_000, activeCluster: "   ", existingPositions: [], candidateNotionalUsd: 10_000 });
    const invEq = evaluateSectorClusterGuard({ equity: 0, activeCluster: "CRYPTO_MAJOR", existingPositions: [], candidateNotionalUsd: 10_000 });
    const invBounds = evaluateSectorClusterGuard({ equity: 100_000, activeCluster: "CRYPTO_MAJOR", existingPositions: [], candidateNotionalUsd: 10_000, taperClusterPct: 70, blockClusterPct: 60 });
    const reduceEx = evaluateSectorClusterGuard({ equity: Number.NaN, activeCluster: "", existingPositions: [], candidateNotionalUsd: -1, isReduceOnly: true });
    const stopEx = evaluateSectorClusterGuard({ equity: 100_000, activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 90_000 }], candidateNotionalUsd: 10_000, isStopExit: true });
    if (
      clear40.allowed && clear40.band === "CLEAR_CLUSTER_BALANCE" && clear40.reason === null && Math.abs(clear40.postClusterPct - 40) <= 1e-6 && Math.abs(clear40.riskMultiplier - 0.8) <= 1e-6 &&
      taper50.allowed && taper50.band === "CLUSTER_CAP_TAPER_HALF" && taper50.reason === "CLUSTER_CAP_TAPER" && Math.abs(taper50.postClusterPct - 50) <= 1e-6 && Math.abs(taper50.riskMultiplier - 0.4) <= 1e-6 &&
      !block65.allowed && block65.band === "CLUSTER_CAP_BLOCKED" && block65.reason === "CLUSTER_CAP_BLOCKED" && Math.abs(block65.postClusterPct - 65) <= 1e-6 && block65.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invCluster.allowed && invCluster.band === "INVALID_CLUSTER_INPUT" &&
      !invEq.allowed && invEq.band === "INVALID_CLUSTER_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_CLUSTER_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      sc99Passed = true;
      sc99Detail = "clear40%=0.8x taper50%=0.4x blk65%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      sc99Detail = JSON.stringify({ clear40, taper50, block65 });
    }
  } catch (e) {
    sc99Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 100: HISTORIC SectorClusterGuard 30-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe100Passed = false;
  let pipe100Detail = "";
  try {
    const scTaper = { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 30_000 }] }; // 30k+20k=50% -> TAPER
    const scBlock = { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 45_000 }] }; // 45k+20k=65% -> BLOCK
    const scInvalid = { activeCluster: "   ", existingPositions: [] };
    const full29 = { ...fx.full26, atrShock: fx.atrTaper, directionalBeta: fx.dbTaper, volumeParticipation: fx.vpTaper };
    const expectedMult30 = fx.expectedMult29 * 0.5;
    const combo30 = evaluatePreTradeAdmission({ ...full29, sectorCluster: scTaper });
    const combo29NoSc = evaluatePreTradeAdmission(full29);
    const scOnly = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scTaper });
    const scBlk = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scBlock });
    const scInvBlk = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...fx.baseInput, sectorCluster: scInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({ ...fx.reduceBase, atrShock: fx.atrInvalid, directionalBeta: fx.dbInvalid, volumeParticipation: fx.vpInvalid, sectorCluster: scInvalid });
    const legacy9 = evaluatePreTradeAdmission(fx.baseInput);
    if (
      combo30.allowed && combo30.evaluatedStages.length === 30 && combo30.sectorClusterBand === "CLUSTER_CAP_TAPER_HALF" &&
      Math.abs(combo30.finalOrderNotionalUsd - 20_000 * fx.expectedSStar) <= 1e-6 &&
      Math.abs(combo30.effectiveRiskMultiplier - expectedMult30) <= 1e-6 &&
      Math.abs(combo30.effectiveRiskPerTradePct - 2.0 * expectedMult30) <= 1e-6 &&
      combo29NoSc.allowed && combo29NoSc.evaluatedStages.length === 29 && combo29NoSc.sectorClusterBand === null &&
      Math.abs(combo29NoSc.effectiveRiskMultiplier - fx.expectedMult29) <= 1e-6 &&
      scOnly.allowed && scOnly.evaluatedStages.length === 10 && scOnly.sectorClusterBand === "CLUSTER_CAP_TAPER_HALF" && Math.abs(scOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !scBlk.allowed && scBlk.rejectedStage === "SECTOR_CLUSTER" && scBlk.reason === "CLUSTER_CAP_BLOCKED" && scBlk.evaluatedStages.length === 2 && scBlk.finalOrderNotionalUsd === 0 &&
      !scInvBlk.allowed && scInvBlk.rejectedStage === "SECTOR_CLUSTER" && scInvBlk.reason === "INVALID_CLUSTER_PARAMS" && scInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.sectorClusterBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.sectorClusterBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 21 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.sectorClusterBand === null
    ) {
      pipe100Passed = true;
      pipe100Detail = `combo30=${expectedMult30.toFixed(6)}x($${(20_000 * fx.expectedSStar).toFixed(2)}) scOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@21 compat=9/29`;
    } else {
      pipe100Detail = JSON.stringify({ combo30: combo30.evaluatedStages.length, scBlk: scBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe100Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    { id: "sector-cluster-guard-parity", name: "Correlation-Cluster & Sector-Concentration Guard Parity (TS == Kotlin)", passed: sc99Passed, durationMs: 0, detail: sc99Detail },
    { id: "sector-cluster-30-stage-admission-replay", name: "SectorClusterGuard 30-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe100Passed, durationMs: 0, detail: pipe100Detail },
  ];
}
