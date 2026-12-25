export const BACKUP_SCHEMA_VERSION = "luxalgo-ai-backup-v1" as const;

export interface BackupInspectionSummary {
  ok: boolean;
  error?: string;
  schema: string | null;
  exportedAt: string | null;
  appVersion: string | null;
  autonomyMode: string | null;
  secretsRedactedFlag: boolean;
  secretFindings: string[];
  strategiesCount: number;
  executionsCount: number;
  annotationsCount: number;
  memoryCount: number;
  alertsCount: number;
  hasGuardrails: boolean;
  hasRiskConfig: boolean;
  hasAgentSettings: boolean;
  bundle: Record<string, unknown> | null;
}

const SECRET_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "Google API key (AIza*)", pattern: /AIza[0-9A-Za-z_-]{20,}/ },
  { label: "Google auth token (AQ.A*)", pattern: /AQ\.A[0-9A-Za-z._-]{16,}/ },
  { label: "OpenAI-style key (sk-*)", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  {
    label: "Unredacted secret/key field",
    pattern: /"(?:gemini|openai|alpaca|binance|broker|api)[_-]?(?:api[_-]?)?(?:key|secret|token)"\s*:\s*"(?![*•xX]{3,}|redacted|REDACTED|<)[A-Za-z0-9._-]{16,}"/i,
  },
];

export function detectSecretLeak(serializedJson: string): string[] {
  const hits: string[] = [];
  for (const rule of SECRET_RULES) {
    if (rule.pattern.test(serializedJson)) {
      hits.push(rule.label);
    }
  }
  return hits;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * Unwraps API `{ ok, backup }` envelopes, checks schema & zero-secret invariants,
 * and returns deterministic counts for preview before hitting POST /api/system/restore.
 */
export function parseAndInspectBackup(rawInput: unknown): BackupInspectionSummary {
  const empty: BackupInspectionSummary = {
    ok: false,
    schema: null,
    exportedAt: null,
    appVersion: null,
    autonomyMode: null,
    secretsRedactedFlag: false,
    secretFindings: [],
    strategiesCount: 0,
    executionsCount: 0,
    annotationsCount: 0,
    memoryCount: 0,
    alertsCount: 0,
    hasGuardrails: false,
    hasRiskConfig: false,
    hasAgentSettings: false,
    bundle: null,
  };

  let parsed: unknown = rawInput;
  if (typeof rawInput === "string") {
    try {
      parsed = JSON.parse(rawInput);
    } catch (err) {
      return {
        ...empty,
        error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const root = asRecord(parsed);
  if (!root) {
    return { ...empty, error: "Backup payload must be a JSON object" };
  }

  const wrapped = asRecord(root.backup);
  const candidate = wrapped ?? root;
  const serialized = JSON.stringify(candidate);
  const secretFindings = detectSecretLeak(serialized);

  const schema = typeof candidate.schema === "string" ? candidate.schema : null;
  const exportedAt = typeof candidate.exportedAt === "string" ? candidate.exportedAt : null;
  const appVersion = typeof candidate.appVersion === "string" ? candidate.appVersion : null;
  const autonomyMode = typeof candidate.autonomyMode === "string" ? candidate.autonomyMode : null;
  const secretsRedactedFlag = candidate.secretsRedacted === true;
  const journal = asRecord(candidate.journal);

  const base: BackupInspectionSummary = {
    ok: false,
    schema,
    exportedAt,
    appVersion,
    autonomyMode,
    secretsRedactedFlag,
    secretFindings,
    strategiesCount: asArrayLength(candidate.strategies),
    executionsCount: asArrayLength(journal?.executions),
    annotationsCount: asArrayLength(journal?.annotations),
    memoryCount: asArrayLength(candidate.agentMemory),
    alertsCount: asArrayLength(candidate.alerts),
    hasGuardrails: Boolean(asRecord(candidate.guardrails)),
    hasRiskConfig: Boolean(asRecord(candidate.riskConfig)),
    hasAgentSettings: Boolean(asRecord(candidate.agentSettings)),
    bundle: candidate,
  };

  if (secretFindings.length > 0) {
    return { ...base, error: `Secret leak detected: ${secretFindings.join(", ")}` };
  }
  if (schema !== BACKUP_SCHEMA_VERSION) {
    return { ...base, error: `Unsupported schema: expected ${BACKUP_SCHEMA_VERSION}` };
  }
  if (!secretsRedactedFlag) {
    return { ...base, error: "Missing secretsRedacted=true attestation" };
  }
  if (!exportedAt || Number.isNaN(Date.parse(exportedAt))) {
    return { ...base, error: "Invalid or missing exportedAt timestamp" };
  }

  return { ...base, ok: true };
}

export function buildBackupFilename(exportedAt?: string | null): string {
  const datePart =
    exportedAt && !Number.isNaN(Date.parse(exportedAt))
      ? new Date(exportedAt).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  return `luxalgo-ai-backup-${datePart}.json`;
}
