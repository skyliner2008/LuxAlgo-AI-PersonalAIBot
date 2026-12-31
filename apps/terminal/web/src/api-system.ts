export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok && !("ok" in (data as Record<string, unknown>))) {
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return data;
}

/**
 * Broker graduation, watch-only hub, backup/restore, diagnostics, TradingView,
 * and persistent price-alert endpoints extracted from `api.ts` (Wave 124, Cycle 686).
 */
export const systemApi = {
  // ── Milestone 4: Broker Graduation, Watch-Only Hub, Backup/Restore & Chaos Suite
  configureExecutionVenue: (payload: {
    venueId: "alpaca" | "binance-testnet" | "tradier-sandbox";
    credentials: Record<string, string>;
    acknowledgeLiveTrading?: string;
    activate?: boolean;
  }) =>
    requestJson<{ ok: boolean; error?: string; activeVenueId?: string; venues?: import("./types").ExecutionVenueView[] }>(
      "/api/execution/venues/configure",
      { method: "POST", body: JSON.stringify(payload) },
    ),

  setActiveExecutionVenue: (venueId: import("./types").ExecutionVenueId) =>
    requestJson<{ ok: boolean; error?: string; activeVenueId?: string }>(
      "/api/execution/venues/active",
      { method: "POST", body: JSON.stringify({ venueId }) },
    ),

  testExecutionVenue: (venueId: import("./types").ExecutionVenueId) =>
    requestJson<{
      ok: boolean;
      venueId: string;
      environment?: string;
      equity?: { equity: number; cash?: number; currency: string };
      openOrdersCount?: number;
      latencyMs: number;
      error?: string;
    }>(`/api/execution/venues/${encodeURIComponent(venueId)}/test`, { method: "POST" }),

  removeExecutionVenue: (venueId: "alpaca" | "binance-testnet" | "tradier-sandbox") =>
    requestJson<{ ok: boolean }>(`/api/execution/venues/${encodeURIComponent(venueId)}`, { method: "DELETE" }),

  validateWatchBroker: (broker: string, credentials: Record<string, string>) =>
    requestJson<{ ok: boolean; error?: string; accountCount?: number; totalEquity?: number }>(
      "/api/execution/watch/validate",
      { method: "POST", body: JSON.stringify({ broker, credentials }) },
    ),

  addWatchAccount: (payload: {
    broker: string;
    label?: string;
    credentials: Record<string, string>;
    skipValidation?: boolean;
  }) =>
    requestJson<{ ok: boolean; error?: string; account?: import("./types").WatchAccountView }>(
      "/api/execution/watch",
      { method: "POST", body: JSON.stringify(payload) },
    ),

  syncWatchAccount: (id: string) =>
    requestJson<{ ok: boolean; error?: string; account?: import("./types").WatchAccountView }>(
      `/api/execution/watch/${encodeURIComponent(id)}/sync`,
      { method: "POST" },
    ),

  syncAllWatchAccounts: () =>
    requestJson<{ ok: boolean; synced: number; failures: Array<{ id: string; broker: string; error: string }> }>(
      "/api/execution/watch/sync-all",
      { method: "POST" },
    ),

  importWatchFillsToJournal: (id: string) =>
    requestJson<{ ok: boolean; totalFills: number; inserted: number }>(
      `/api/execution/watch/${encodeURIComponent(id)}/import-journal`,
      { method: "POST" },
    ),

  removeWatchAccount: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/execution/watch/${encodeURIComponent(id)}`, { method: "DELETE" }),

  exportWorkspaceBackup: () =>
    requestJson<{ ok: boolean; backup: Record<string, unknown> }>("/api/system/backup"),

  restoreWorkspaceBackup: (backup: unknown, replaceJournal = false) =>
    requestJson<{
      ok: boolean;
      error?: string;
      summary?: {
        restoredStrategies: number;
        restoredExecutions: number;
        restoredAnnotations: number;
        restoredMemory: number;
        restoredAlerts?: number;
        guardrailsRestored?: boolean;
        riskConfigRestored?: boolean;
      };
    }>("/api/system/restore", { method: "POST", body: JSON.stringify({ backup, replaceJournal }) }),

  runChaosTests: () =>
    requestJson<import("./types").ChaosSuiteReportView>("/api/system/chaos-test", { method: "POST" }),

  getSystemDiagnostics: () =>
    requestJson<import("./types").SystemDiagnosticsView>("/api/system/diagnostics"),

  // ── TradingView Live Search, Technical Analysis, Screener & Alert Webhook
  searchTradingView: (q: string, market: string = "all", limit = 15) =>
    requestJson<{ ok: boolean; results: import("./types").TradingViewQuoteView[] }>(
      `/api/market/tradingview/search?q=${encodeURIComponent(q)}&market=${encodeURIComponent(market)}&limit=${limit}`,
    ),

  getTradingViewTa: (symbol?: string) =>
    requestJson<{ ok: boolean; symbol: string; quote: import("./types").TradingViewQuoteView | null }>(
      `/api/market/tradingview/ta${symbol ? `?symbol=${encodeURIComponent(symbol)}` : ""}`,
    ),

  getTradingViewScreener: (market: string = "america") =>
    requestJson<{ ok: boolean; market: string; results: import("./types").TradingViewQuoteView[] }>(
      `/api/market/tradingview/screener?market=${encodeURIComponent(market)}`,
    ),

  sendTradingViewWebhook: (rawBody: string) =>
    requestJson<{ ok: boolean; signalRecord?: import("./types").SignalView; error?: string }>(
      "/api/webhooks/tradingview",
      {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: rawBody,
      },
    ),

  // ── Persistent Price Alerts
  listAlerts: (symbol?: string) =>
    requestJson<{ ok: boolean; alerts: import("@luxalgo-ai/shared").PriceAlert[] }>(
      `/api/alerts${symbol ? `?symbol=${encodeURIComponent(symbol)}` : ""}`,
    ),

  createAlert: (payload: {
    symbol: string;
    targetPrice: number;
    condition: import("@luxalgo-ai/shared").PriceAlertCondition;
    note?: string;
  }) =>
    requestJson<{ ok: boolean; error?: string; alert?: import("@luxalgo-ai/shared").PriceAlert }>("/api/alerts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateAlert: (
    id: string,
    patch: {
      active?: boolean;
      targetPrice?: number;
      condition?: import("@luxalgo-ai/shared").PriceAlertCondition;
      note?: string;
      reset?: boolean;
    },
  ) =>
    requestJson<{ ok: boolean; error?: string; alert?: import("@luxalgo-ai/shared").PriceAlert }>(
      `/api/alerts/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
    ),

  deleteAlert: (id: string) =>
    requestJson<{ ok: boolean; error?: string }>(`/api/alerts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};
