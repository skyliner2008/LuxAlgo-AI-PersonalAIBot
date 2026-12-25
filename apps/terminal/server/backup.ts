import { z } from "zod";
import type { AutonomyMode } from "@luxalgo-ai/shared";
import type { LuxAlgoKernel } from "./kernel.js";

export const BACKUP_SCHEMA_VERSION = "luxalgo-ai-backup-v1" as const;

const backupSchema = z.object({
  schema: z.literal(BACKUP_SCHEMA_VERSION),
  exportedAt: z.string(),
  appVersion: z.string().optional(),
  secretsRedacted: z.literal(true),
  autonomyMode: z.enum(["full-auto", "co-pilot", "paused"]).optional(),
  strategies: z
    .array(
      z.object({
        id: z.string().min(1),
        source: z.string().min(1),
        enabledForLiveScan: z.boolean().optional(),
      }),
    )
    .default([]),
  guardrails: z
    .object({
      allowAnySymbol: z.boolean().optional(),
      symbolAllowlist: z.array(z.string()).optional(),
      maxOrdersPerDay: z.number().optional(),
      maxDailyLoss: z.number().optional(),
      noDailyLossLimit: z.boolean().optional(),
      maxPositionSize: z
        .object({
          notional: z.number().optional(),
          quantity: z.number().optional(),
        })
        .optional(),
      unlimitedPositionSize: z.boolean().optional(),
      dedupeWindowSec: z.number().optional(),
      cooldownSec: z.number().optional(),
    })
    .optional(),
  riskConfig: z
    .object({
      ruleName: z.string().optional(),
      accountSize: z.number().positive().optional(),
      dailyLossPct: z.number().positive().optional(),
      maxLossPct: z.number().positive().optional(),
      profitTargetPct: z.number().positive().optional(),
      maxLossMode: z
        .enum(["static-initial", "trailing-realized-eod", "trailing-intraday-unrealized", "trailing-locks-at-initial"])
        .optional(),
      maxRiskPerTradePct: z.number().positive().optional(),
    })
    .optional(),
  journal: z
    .object({
      initialBalance: z.number().positive().optional(),
      executions: z
        .array(
          z.object({
            id: z.string(),
            accountId: z.string(),
            symbol: z.string(),
            side: z.enum(["buy", "sell"]),
            quantity: z.number(),
            price: z.number(),
            fee: z.number().optional(),
            executedAt: z.string(),
            assetClass: z.string().nullable().optional(),
            source: z.enum(["sync", "import", "manual"]).optional(),
          }),
        )
        .default([]),
      annotations: z
        .array(
          z.object({
            tradeKey: z.string(),
            note: z.string().nullable().optional(),
            tags: z.array(z.string()).nullable().optional(),
            mistakes: z.array(z.string()).nullable().optional(),
            playbook: z.string().nullable().optional(),
            rating: z.number().nullable().optional(),
            stopLoss: z.number().nullable().optional(),
            profitTarget: z.number().nullable().optional(),
            reviewed: z.boolean().optional(),
          }),
        )
        .default([]),
    })
    .optional(),
  agentMemory: z
    .array(
      z.object({
        category: z.enum(["playbook", "mistake", "regime", "reflection"]),
        symbol: z.string().optional(),
        content: z.string().min(1),
      }),
    )
    .default([]),
  alerts: z
    .array(
      z.object({
        symbol: z.string().min(1).max(40),
        targetPrice: z.number().finite().positive(),
        condition: z.enum(["above", "below"]),
        note: z.string().max(200).optional(),
        active: z.boolean().optional(),
      }),
    )
    .default([]),
  agentSettings: z
    .object({
      provider: z.enum(["gemini-live", "gemini", "openai-compatible", "local-quant"]).optional(),
      geminiModel: z.string().optional(),
      liveModel: z.string().optional(),
      liveTransport: z.enum(["live-interactions", "bidi-ws"]).optional(),
      liveVoice: z.string().optional(),
      liveThinkingLevel: z.enum(["minimal", "low", "medium", "high"]).optional(),
      liveOutputMode: z.enum(["text+audio", "text"]).optional(),
      liveTpmLimit: z.number().optional(),
      realtimePulseEnabled: z.boolean().optional(),
      realtimePulseIntervalSec: z.number().optional(),
      openaiBaseUrl: z.string().optional(),
      openaiModel: z.string().optional(),
      temperature: z.number().optional(),
      maxToolRounds: z.number().optional(),
      minConfidenceToTrade: z.number().optional(),
      autoReflectOnClose: z.boolean().optional(),
    })
    .optional(),
});

export type WorkspaceBackupBundle = z.infer<typeof backupSchema>;

/**
 * Exports a portable, secret-free workspace backup covering all user work:
 * Pine scripts, trade-relay 9 guardrails, prop-firm risk profile, Journal
 * fills + annotations, and Multi-Agent Playbook Memory.
 *
 * Security invariant: API keys & broker credentials are NEVER exported.
 */
export function exportWorkspaceBackup(kernel: LuxAlgoKernel): WorkspaceBackupBundle {
  const settings = kernel.agents.getSettings(true);
  const guardrails = kernel.execution.getGuardrails();

  return {
    schema: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: "1.0.0",
    secretsRedacted: true,
    autonomyMode: kernel.getAutonomyMode(),
    strategies: kernel.pine.listStrategies().map((s) => ({
      id: s.id,
      source: s.source,
      enabledForLiveScan: s.enabledForLiveScan,
    })),
    guardrails: {
      allowAnySymbol: guardrails.allowAnySymbol,
      symbolAllowlist: guardrails.symbolAllowlist,
      maxOrdersPerDay: guardrails.maxOrdersPerDay,
      maxDailyLoss: guardrails.maxDailyLoss,
      noDailyLossLimit: guardrails.noDailyLossLimit,
      maxPositionSize: guardrails.maxPositionSize,
      unlimitedPositionSize: guardrails.unlimitedPositionSize,
      dedupeWindowSec: guardrails.dedupeWindowSec,
      cooldownSec: guardrails.cooldownSec,
    },
    riskConfig: kernel.risk.getConfig(),
    journal: kernel.journal.exportBackupData(),
    agentMemory: kernel.agents.listMemory().map((m) => ({
      category: m.category,
      ...(m.symbol ? { symbol: m.symbol } : {}),
      content: m.content,
    })),
    alerts: kernel.listAlerts().map((a) => ({
      symbol: a.symbol,
      targetPrice: a.targetPrice,
      condition: a.condition,
      note: a.note,
      active: a.active,
    })),
    agentSettings: {
      provider: settings.provider,
      geminiModel: settings.geminiModel,
      liveModel: settings.liveModel,
      liveTransport: settings.liveTransport,
      liveVoice: settings.liveVoice,
      liveThinkingLevel: settings.liveThinkingLevel,
      liveOutputMode: settings.liveOutputMode,
      liveTpmLimit: settings.liveTpmLimit,
      realtimePulseEnabled: settings.realtimePulseEnabled,
      realtimePulseIntervalSec: settings.realtimePulseIntervalSec,
      openaiBaseUrl: settings.openaiBaseUrl,
      openaiModel: settings.openaiModel,
      temperature: settings.temperature,
      maxToolRounds: settings.maxToolRounds,
      minConfidenceToTrade: settings.minConfidenceToTrade,
      autoReflectOnClose: settings.autoReflectOnClose,
    },
  };
}

const SECRET_LEAK_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "Google API key (AIza*)", pattern: /AIza[0-9A-Za-z_-]{20,}/ },
  { label: "Google auth token (AQ.A*)", pattern: /AQ\.A[0-9A-Za-z._-]{16,}/ },
  { label: "OpenAI-style key (sk-*)", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  {
    label: "Unredacted secret/key field",
    pattern: /"(?:gemini|openai|alpaca|binance|broker|api)[_-]?(?:api[_-]?)?(?:key|secret|token)"\s*:\s*"(?![*•xX]{3,}|redacted|REDACTED|<)[A-Za-z0-9._-]{16,}"/i,
  },
];

function findSecretLeaks(serialized: string): string[] {
  return SECRET_LEAK_PATTERNS.filter((r) => r.pattern.test(serialized)).map((r) => r.label);
}

export function restoreWorkspaceBackup(
  kernel: LuxAlgoKernel,
  rawPayload: unknown,
  options?: { replaceJournal?: boolean },
): {
  restoredStrategies: number;
  restoredExecutions: number;
  restoredAnnotations: number;
  restoredMemory: number;
  restoredAlerts: number;
  guardrailsRestored: boolean;
  riskConfigRestored: boolean;
} {
  const leaks = findSecretLeaks(JSON.stringify(rawPayload ?? null));
  if (leaks.length > 0) {
    throw new Error(`Backup rejected by zero-secret guard: ${leaks.join(", ")}`);
  }
  const parsed = backupSchema.parse(rawPayload);

  let restoredStrategies = 0;
  for (const s of parsed.strategies) {
    kernel.pine.saveStrategy(s.id, s.source, s.enabledForLiveScan);
    restoredStrategies += 1;
  }

  let guardrailsRestored = false;
  if (parsed.guardrails) {
    kernel.execution.updateGuardrails({
      allowAnySymbol: parsed.guardrails.allowAnySymbol,
      symbolAllowlist: parsed.guardrails.symbolAllowlist,
      maxOrdersPerDay: parsed.guardrails.maxOrdersPerDay,
      maxDailyLoss: parsed.guardrails.maxDailyLoss,
      noDailyLossLimit: parsed.guardrails.noDailyLossLimit,
      maxPositionNotional: parsed.guardrails.maxPositionSize?.notional,
      maxPositionQuantity: parsed.guardrails.maxPositionSize?.quantity,
      unlimitedPositionSize: parsed.guardrails.unlimitedPositionSize,
      dedupeWindowSec: parsed.guardrails.dedupeWindowSec,
      cooldownSec: parsed.guardrails.cooldownSec,
    });
    guardrailsRestored = true;
  }

  let riskConfigRestored = false;
  if (parsed.riskConfig) {
    kernel.risk.updateConfig(parsed.riskConfig);
    riskConfigRestored = true;
  }

  let restoredExecutions = 0;
  let restoredAnnotations = 0;
  if (parsed.journal) {
    const jr = kernel.journal.restoreBackupData(parsed.journal, {
      replaceExisting: options?.replaceJournal ?? false,
    });
    restoredExecutions = jr.restoredExecutions;
    restoredAnnotations = jr.restoredAnnotations;
  }

  let restoredMemory = 0;
  const existingMem = new Set(kernel.agents.listMemory().map((m) => `${m.category}|${m.symbol ?? ""}|${m.content}`));
  for (const m of parsed.agentMemory) {
    const key = `${m.category}|${m.symbol ?? ""}|${m.content}`;
    if (!existingMem.has(key)) {
      kernel.agents.addMemory({ category: m.category, symbol: m.symbol, content: m.content, source: "user" });
      existingMem.add(key);
      restoredMemory += 1;
    }
  }

  let restoredAlerts = 0;
  const existingAlerts = new Set(
    kernel.listAlerts().map((a) => `${a.symbol.toUpperCase()}|${a.condition}|${a.targetPrice}|${a.note}`),
  );
  for (const a of parsed.alerts) {
    const normSymbol = a.symbol.trim().toUpperCase();
    const normNote = (a.note ?? "").trim().slice(0, 200);
    const key = `${normSymbol}|${a.condition}|${a.targetPrice}|${normNote}`;
    if (!existingAlerts.has(key)) {
      const created = kernel.createAlert({
        symbol: normSymbol,
        targetPrice: a.targetPrice,
        condition: a.condition,
        note: normNote,
      });
      if (a.active === false) {
        kernel.updateAlert(created.id, { active: false });
      }
      existingAlerts.add(key);
      restoredAlerts += 1;
    }
  }

  if (parsed.agentSettings) {
    kernel.agents.updateSettings(parsed.agentSettings);
  }

  if (parsed.autonomyMode) {
    kernel.setAutonomyMode(parsed.autonomyMode as AutonomyMode);
  }

  return {
    restoredStrategies,
    restoredExecutions,
    restoredAnnotations,
    restoredMemory,
    restoredAlerts,
    guardrailsRestored,
    riskConfigRestored,
  };
}
