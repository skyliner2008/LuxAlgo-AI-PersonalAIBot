import type { SystemDiagnosticsView } from "./types";

export type EngineKey =
  | "velaMarket"
  | "pineTs"
  | "edgeStats"
  | "whaleOptions"
  | "marketTrackers"
  | "propRiskGate"
  | "executionRelay"
  | "tradeJournal"
  | "geminiLive";

export interface EngineHealthItem {
  key: EngineKey;
  status: "ok" | "warn";
  detail: string;
}

export interface DiagnosticsSummary {
  engines: EngineHealthItem[];
  healthyCount: number;
  totalCount: number;
  allHealthy: boolean;
  tpmUsed: number;
  tpmLimit: number;
  tpmPct: number;
  tpmLevel: "ok" | "warn" | "crit";
  geminiConnected: boolean;
  geminiModel: string;
  geminiTransport: string;
  mcpToolsCount: number;
}

export function formatUptime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function summarizeEngineHealth(diag: SystemDiagnosticsView): DiagnosticsSummary {
  const e = diag.engines;
  const tpmUsed = Math.max(0, Number.isFinite(e.geminiLive.tpmUsed) ? e.geminiLive.tpmUsed : 0);
  const tpmLimit = Math.max(1, Number.isFinite(e.geminiLive.tpmLimit) ? e.geminiLive.tpmLimit : 65_000);
  const rawPct = Number.isFinite(e.geminiLive.tpmUtilizationPct)
    ? e.geminiLive.tpmUtilizationPct
    : (tpmUsed / tpmLimit) * 100;
  const tpmPct = Math.min(100, Math.max(0, rawPct));
  const tpmLevel: "ok" | "warn" | "crit" = tpmPct >= 85 ? "crit" : tpmPct >= 60 ? "warn" : "ok";

  const edgeOk = Boolean(e.edgeStats.ready) && !e.edgeStats.error;
  const relayOk = Boolean(e.executionRelay.ok) && !e.executionRelay.killSwitchOn;
  const geminiOk = Boolean(e.geminiLive.ok) && tpmPct < 95;

  const engines: EngineHealthItem[] = [
    {
      key: "velaMarket",
      status: e.velaMarket.ok ? "ok" : "warn",
      detail: `${e.velaMarket.activeSymbol || "—"} · ${e.velaMarket.timeframe} · ${e.velaMarket.source}`,
    },
    {
      key: "pineTs",
      status: e.pineTs.ok ? "ok" : "warn",
      detail: `${e.pineTs.strategiesCount} scripts · ${e.pineTs.liveScannerEnabled ? "Scanner ON" : "Scanner OFF"}`,
    },
    {
      key: "edgeStats",
      status: edgeOk ? "ok" : "warn",
      detail: e.edgeStats.error
        ? e.edgeStats.error
        : `${e.edgeStats.presetCount} presets · ${e.edgeStats.symbols.length} symbols`,
    },
    {
      key: "whaleOptions",
      status: e.whaleOptions.ok ? "ok" : "warn",
      detail: `${e.whaleOptions.eventsCount} events`,
    },
    {
      key: "marketTrackers",
      status: e.marketTrackers.ok ? "ok" : "warn",
      detail: e.marketTrackers.ok ? "ready" : "degraded",
    },
    {
      key: "propRiskGate",
      status: e.propRiskGate.ok ? "ok" : "warn",
      detail: `Daily $${e.propRiskGate.dailyHeadroom.toLocaleString()} · Max $${e.propRiskGate.maxHeadroom.toLocaleString()}`,
    },
    {
      key: "executionRelay",
      status: relayOk ? "ok" : "warn",
      detail: `${e.executionRelay.venue.toUpperCase()} · $${e.executionRelay.equity.toLocaleString()}${e.executionRelay.killSwitchOn ? " · KILL" : ""}`,
    },
    {
      key: "tradeJournal",
      status: e.tradeJournal.ok ? "ok" : "warn",
      detail: `${e.tradeJournal.totalTrades} trades · Edge ${e.tradeJournal.edgeScore !== null ? e.tradeJournal.edgeScore.toFixed(1) : "—"}`,
    },
    {
      key: "geminiLive",
      status: geminiOk ? "ok" : "warn",
      detail: `${e.geminiLive.model} · ${e.geminiLive.connected ? "LIVE" : "Standby"} · ${tpmPct.toFixed(0)}% TPM`,
    },
  ];

  const healthyCount = engines.filter((item) => item.status === "ok").length;
  return {
    engines,
    healthyCount,
    totalCount: engines.length,
    allHealthy: healthyCount === engines.length,
    tpmUsed,
    tpmLimit,
    tpmPct,
    tpmLevel,
    geminiConnected: Boolean(e.geminiLive.connected),
    geminiModel: e.geminiLive.model,
    geminiTransport: e.geminiLive.transport,
    mcpToolsCount: diag.mcpToolsCount,
  };
}
