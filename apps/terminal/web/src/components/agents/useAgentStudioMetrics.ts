import { useMemo } from "react";
import { summarizeAgentMetrics } from "../../agentMetrics";
import { aggregateToolCallAudit, filterToolAuditRows } from "../../toolCallAudit";
import { evaluateToolReliability } from "../../agentToolReliability";
import { buildAgentHealthMatrix } from "../../agentHealthMatrix";
import { computeGuardrailTrend } from "../../guardrailTrend";
import { computeAgentProviderAudit } from "../../agentProviderAudit";
import { evaluateLatencyQuality } from "../../agentLatencyQuality";
import { computeConversionFunnel } from "../../agentConversionFunnel";
import { auditAgentConsensus } from "../../agentConsensusAudit";
import { computeAgentTriggerYield } from "../../agentTriggerYield";
import { computeAgentSymbolFocus } from "../../agentSymbolFocus";
import { computeAgentOutcomeAudit } from "../../agentOutcomeAudit";
import { computeAgentStageLatency } from "../../agentStageLatency";
import { computeAgentTokenEfficiency } from "../../agentTokenEfficiency";
import { computePulseCalibration } from "../../agentPulseCalibration";
import { evaluatePulseCadence } from "../../agentPulseCadence";
import { auditAgentMemory } from "../../agentMemoryAudit";
import type { AgentStudioData } from "./agentTypes";

export interface UseAgentStudioMetricsParams {
  studio: AgentStudioData | null;
  liveInsights: AgentStudioData["liveInsights"];
  liveStatus: AgentStudioData["liveStatus"] | null;
  pulseIntervalSec: string;
  toolAuditQuery: string;
  toolAuditErrorsOnly: boolean;
}

/**
 * Memoized analytics & audit selectors extracted from `AgentsTab.tsx`
 * (Wave 101, Cycle 571) — strict acyclic DAG, zero UI/API drift.
 */
export function useAgentStudioMetrics({
  studio,
  liveInsights,
  liveStatus,
  pulseIntervalSec,
  toolAuditQuery,
  toolAuditErrorsOnly,
}: UseAgentStudioMetricsParams) {
  const tpm = liveStatus?.tpm;
  const tpmPct = tpm?.utilizationPct ?? 0;

  const agentMetrics = useMemo(
    () => summarizeAgentMetrics(studio?.runs ?? [], liveInsights, tpmPct, 12),
    [studio?.runs, liveInsights, tpmPct],
  );
  const symbolHealth = useMemo(
    () => buildAgentHealthMatrix(studio?.runs ?? [], 8),
    [studio?.runs],
  );
  const guardrailTrend = useMemo(
    () => computeGuardrailTrend(studio?.runs ?? [], 4),
    [studio?.runs],
  );
  const providerAudit = useMemo(
    () => computeAgentProviderAudit(studio?.runs ?? [], 5),
    [studio?.runs],
  );
  const latencyQuality = useMemo(
    () => evaluateLatencyQuality(studio?.runs ?? []),
    [studio?.runs],
  );
  const conversionFunnel = useMemo(
    () => computeConversionFunnel(studio?.runs ?? []),
    [studio?.runs],
  );
  const consensusAudit = useMemo(
    () => auditAgentConsensus(studio?.runs ?? []),
    [studio?.runs],
  );
  const triggerYield = useMemo(
    () => computeAgentTriggerYield(studio?.runs ?? []),
    [studio?.runs],
  );
  const symbolFocus = useMemo(
    () => computeAgentSymbolFocus(studio?.runs ?? []),
    [studio?.runs],
  );
  const outcomeAudit = useMemo(
    () => computeAgentOutcomeAudit(studio?.runs ?? []),
    [studio?.runs],
  );
  const stageLatency = useMemo(
    () => computeAgentStageLatency(studio?.runs ?? []),
    [studio?.runs],
  );
  const tokenEff = useMemo(
    () => computeAgentTokenEfficiency(studio?.runs ?? [], liveInsights, tpm),
    [studio?.runs, liveInsights, tpm],
  );
  const pulseCal = useMemo(
    () => computePulseCalibration(liveInsights, studio?.runs ?? []),
    [liveInsights, studio?.runs],
  );
  const pulseCadence = useMemo(
    () =>
      evaluatePulseCadence(
        liveInsights,
        liveStatus?.realtimePulse.intervalSec ?? (Number(pulseIntervalSec) || 15),
        liveStatus?.realtimePulse.enabled ?? false,
      ),
    [liveInsights, liveStatus?.realtimePulse.intervalSec, liveStatus?.realtimePulse.enabled, pulseIntervalSec],
  );
  const memoryAudit = useMemo(
    () => auditAgentMemory(studio?.memory ?? []),
    [studio?.memory],
  );
  const toolAudit = useMemo(
    () => aggregateToolCallAudit(studio?.runs ?? [], liveInsights),
    [studio?.runs, liveInsights],
  );
  const toolReliability = useMemo(
    () => evaluateToolReliability(toolAudit, studio?.runs ?? []),
    [toolAudit, studio?.runs],
  );
  const filteredToolRows = useMemo(
    () => filterToolAuditRows(toolAudit.rows, toolAuditQuery, toolAuditErrorsOnly),
    [toolAudit.rows, toolAuditQuery, toolAuditErrorsOnly],
  );

  return {
    tpm,
    tpmPct,
    agentMetrics,
    symbolHealth,
    guardrailTrend,
    providerAudit,
    latencyQuality,
    conversionFunnel,
    consensusAudit,
    triggerYield,
    symbolFocus,
    outcomeAudit,
    stageLatency,
    tokenEff,
    pulseCal,
    pulseCadence,
    memoryAudit,
    toolAudit,
    toolReliability,
    filteredToolRows,
  };
}
