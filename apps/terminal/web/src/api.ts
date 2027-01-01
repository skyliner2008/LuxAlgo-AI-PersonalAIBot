import { requestJson, systemApi } from "./api-system";

export const api = {
  getState: () => requestJson<import("./types").GlobalAppState & { ok: boolean }>("/api/state"),

  getMarketBars: (symbol: string, timeframe: import("@luxalgo-ai/shared").Timeframe, limit = 120) =>
    requestJson<{
      ok: boolean;
      symbol: string;
      timeframe: string;
      bars: import("@luxalgo-ai/shared").MarketBar[];
    }>(
      `/api/market/bars?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}&limit=${limit}`,
    ),

  selectMarket: (payload: { feedMode?: string; symbol?: string; timeframe?: string }) =>
    requestJson<{
      ok: boolean;
      feedMode: string;
      activeSymbol: string;
      activeTimeframe: string;
      bars: import("@luxalgo-ai/shared").MarketBar[];
      source: string;
      pineResult: import("@luxalgo-ai/shared").PineRunResult | null;
      decisionMarks: import("@luxalgo-ai/shared").AgentDecisionMark[];
    }>("/api/market/select", { method: "POST", body: JSON.stringify(payload) }),

  runPine: (payload: { strategyId?: string; source?: string; symbol?: string; timeframe?: string }) =>
    requestJson<{ ok: boolean; result?: import("@luxalgo-ai/shared").PineRunResult; error?: string }>(
      "/api/pine/run",
      { method: "POST", body: JSON.stringify(payload) },
    ),

  savePineStrategy: (payload: { id: string; source: string; enabledForLiveScan?: boolean }) =>
    requestJson<{ ok: boolean; strategies: import("@luxalgo-ai/shared").PineStrategyFile[] }>(
      "/api/pine/strategies",
      { method: "POST", body: JSON.stringify(payload) },
    ),

  setPineScanner: (enabled: boolean) =>
    requestJson<{ ok: boolean; enabled: boolean }>("/api/pine/scanner", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),

  triggerPineSignal: (payload: { action: "buy" | "sell"; symbol?: string; strategyId?: string; message?: string }) =>
    requestJson<{ ok: boolean; outcome: { status: string; detail: string } }>("/api/pine/trigger-signal", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  placeOrder: (payload: {
    action: "buy" | "sell" | "close";
    symbol: string;
    quantity?: number;
    notional?: number;
    orderType?: "market" | "limit" | "stop" | "trailing_stop";
    limitPrice?: number;
    stopPrice?: number;
    trailPercent?: number;
    takeProfit?: number;
    stopLoss?: number;
    price?: number;
  }) =>
    requestJson<{
      ok: boolean;
      error?: string;
      riskCheck?: { approved: boolean; reasons: string[] };
      signalRecord?: import("./types").SignalView | null;
    }>("/api/execution/order", { method: "POST", body: JSON.stringify(payload) }),

  cancelOrder: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/execution/orders/${encodeURIComponent(id)}`, { method: "DELETE" }),

  modifyOrder: (id: string, patch: { limitPrice?: number; stopPrice?: number; quantity?: number }) =>
    requestJson<{ ok: boolean; error?: string; order?: import("./types").OrderView }>(
      `/api/execution/orders/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    ),

  flattenAll: () => requestJson<{ ok: boolean }>("/api/execution/flatten", { method: "POST" }),

  setKillSwitch: (on: boolean, reason?: string) =>
    requestJson<{ ok: boolean; killSwitch: { on: boolean; reason?: string }; autonomyMode: string }>(
      "/api/execution/kill",
      { method: "POST", body: JSON.stringify({ on, reason }) },
    ),

  setPaused: (paused: boolean) =>
    requestJson<{ ok: boolean; paused: boolean }>("/api/execution/pause", {
      method: "POST",
      body: JSON.stringify({ paused }),
    }),

  updateGuardrails: (patch: Record<string, unknown>) =>
    requestJson<{ ok: boolean; guardrails: import("./types").GuardrailsView }>("/api/execution/guardrails", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  replaySignal: (id: string) =>
    requestJson<{ ok: boolean; record: import("./types").SignalView }>(
      `/api/execution/signals/${encodeURIComponent(id)}/replay`,
      { method: "POST" },
    ),

  resetSimulator: (startingEquity: number, clearJournal = false) =>
    requestJson<{ ok: boolean }>("/api/execution/simulator/reset", {
      method: "POST",
      body: JSON.stringify({ startingEquity, clearJournal }),
    }),

  setAutonomyMode: (mode: import("@luxalgo-ai/shared").AutonomyMode) =>
    requestJson<{ ok: boolean; autonomyMode: import("@luxalgo-ai/shared").AutonomyMode }>("/api/autonomy", {
      method: "POST",
      body: JSON.stringify({ mode }),
    }),

  updateRiskConfig: (patch: Partial<import("./types").RiskConfigView>) =>
    requestJson<{ ok: boolean; hud: import("@luxalgo-ai/shared").RiskHudState; config: import("./types").RiskConfigView }>(
      "/api/risk/config",
      { method: "PATCH", body: JSON.stringify(patch) },
    ),

  runMonteCarlo: (payload: { winRate: number; avgWinR: number; avgLossR: number; tradesPerDay: number; riskPct: number; paths?: number }) =>
    requestJson<{ ok: boolean; result: Record<string, unknown> }>("/api/risk/simulate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  importJournalCsv: (csv: string) =>
    requestJson<{
      ok: boolean;
      report: {
        formatId: string | null;
        formatName: string | null;
        parsedCount: number;
        insertedCount: number;
        duplicateCount?: number;
        errors: string[];
      };
    }>("/api/journal/import", { method: "POST", body: JSON.stringify({ csv }) }),

  exportJournalCsv: async (): Promise<string> => {
    const res = await fetch("/api/journal/export.csv");
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  },

  saveTradeNote: (tradeKey: string, note: string, tags?: string[]) =>
    requestJson<{ ok: boolean }>("/api/journal/annotations", {
      method: "POST",
      body: JSON.stringify({ tradeKey, note, tags }),
    }),

  // ── Market Intelligence 360° (edge-stats + whale-options + market-trackers)
  getIntelSummary: (symbol?: string) =>
    requestJson<Record<string, unknown>>(
      `/api/intel/summary${symbol ? `?symbol=${encodeURIComponent(symbol)}` : ""}`,
    ),

  runEdgeQuery: (payload: { symbol?: string; dsl: string; groupBy?: string }) =>
    requestJson<{ ok: boolean; result: unknown }>("/api/intel/edge/query", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  runEdgePreset: (payload: { presetId: string; symbol?: string; params?: Record<string, number | string> }) =>
    requestJson<{ ok: boolean; result: unknown }>("/api/intel/edge/preset", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  searchTrackers: (q: string) =>
    requestJson<{ ok: boolean; q: string; results: unknown[] }>(
      `/api/intel/trackers/search?q=${encodeURIComponent(q)}`,
    ),

  syncTrackers: (sources: string[]) =>
    requestJson<{ ok: boolean; summary: unknown }>("/api/intel/trackers/sync", {
      method: "POST",
      body: JSON.stringify({ sources }),
    }),

  // ── Market Lab: Time Machine, Multi-Source News, Forex Factory Calendar, Scanner, Sectors, Congress PTR
  runTimeMachine: (payload: {
    symbol?: string;
    timeframe?: string;
    side: "LONG" | "SHORT";
    entry?: number;
    stopLoss?: number;
    takeProfit?: number;
    paths?: number;
    horizonBars?: number;
    seed?: number;
  }) =>
    requestJson<{ ok: boolean; result: Record<string, unknown> }>("/api/intel/timemachine", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getLiveNews: (symbol?: string, limit = 25, force = false) =>
    requestJson<{
      ok: boolean;
      fetchedAt: string;
      symbol: string;
      sourcesQueried: string[];
      sourcesOk: string[];
      items: Array<{
        id: string;
        title: string;
        link: string;
        source: string;
        publishedAt: string;
        tags: string[];
        symbols: string[];
        summary?: string;
      }>;
    }>(`/api/intel/news?symbol=${encodeURIComponent(symbol ?? "")}&limit=${limit}${force ? "&force=1" : ""}`),

  getEconomicCalendar: (currency = "ALL", impact = "", force = false) =>
    requestJson<{
      ok: boolean;
      fetchedAt: string;
      source: string;
      highImpactCount: number;
      upcomingBlackout: {
        title: string;
        country: string;
        date: string;
        impact: string;
        minutesUntil: number;
      } | null;
      events: Array<{
        id: string;
        title: string;
        country: string;
        date: string;
        impact: "High" | "Medium" | "Low" | "Holiday";
        forecast: string;
        previous: string;
        actual: string;
        minutesUntil: number;
        isUpcomingSoon: boolean;
      }>;
    }>(
      `/api/intel/calendar?currency=${encodeURIComponent(currency)}&impact=${encodeURIComponent(impact)}${force ? "&force=1" : ""}`,
    ),

  scanSetups: (timeframe?: string) =>
    requestJson<{
      ok: boolean;
      timeframe: string;
      scannedSymbols: number;
      fetchedAt: string;
      setups: Array<{
        symbol: string;
        timeframe: string;
        pattern: string;
        side: "LONG" | "SHORT";
        entryStatus: "TRIGGERED" | "WAITING" | "EXPIRED";
        triggerLevel: number;
        lastClose: number;
        distancePct: number;
        suggestedEntry: number;
        suggestedStopLoss: number;
        suggestedTakeProfit: number;
        rewardRisk: number;
        confidence: number;
        volumeRatio: number;
        rationale: string;
        regime: { regime: string; efficiencyRatio10: number; atrPct: number; recommendedFamily: string };
      }>;
      regimes: Array<{
        symbol: string;
        regime: string;
        efficiencyRatio10: number;
        range5Pct: number;
        atrPct: number;
        trendBias: string;
        recommendedFamily: string;
      }>;
    }>(`/api/intel/scanner${timeframe ? `?timeframe=${encodeURIComponent(timeframe)}` : ""}`),

  getSectorRotation: () =>
    requestJson<{
      ok: boolean;
      computedAt: string;
      benchmarkAvgPct: number;
      sectors: Array<{
        sector: string;
        count: number;
        avgChangePct: number;
        relativeStrength: number;
        advancers: number;
        decliners: number;
        leader: { symbol: string; changePct: number } | null;
        laggard: { symbol: string; changePct: number } | null;
        members: Array<{ symbol: string; price: number; changePct: number }>;
      }>;
    }>("/api/intel/sectors"),

  getLiveCongressPtrs: (member = "", limit = 25, force = false) =>
    requestJson<{
      ok: boolean;
      fetchedAt: string;
      year: number;
      source: string;
      totalFilings: number;
      filings: Array<{
        docId: string;
        member: string;
        prefix: string;
        stateDistrict: string;
        filingDate: string;
        year: number;
        pdfUrl: string;
      }>;
    }>(`/api/intel/congress/live?member=${encodeURIComponent(member)}&limit=${limit}${force ? "&force=1" : ""}`),

  // ── Multi-Agent Studio, Gemini LLM Router & Chat Drawer
  getAgentsState: () => requestJson<Record<string, unknown>>("/api/agents/state"),

  updateAgentSettings: (patch: Record<string, unknown>) =>
    requestJson<{ ok: boolean; settings: unknown }>("/api/agents/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  runAgentCycle: (payload: { symbol?: string; trigger?: string; forceExecuteInCoPilot?: boolean }) =>
    requestJson<{ ok: boolean; run: unknown }>("/api/agents/run-cycle", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  runAgentReflect: (symbol?: string) =>
    requestJson<{ ok: boolean; note: unknown }>("/api/agents/reflect", {
      method: "POST",
      body: JSON.stringify({ symbol }),
    }),

  addAgentMemory: (payload: { category: "playbook" | "mistake" | "regime" | "reflection"; symbol?: string; content: string }) =>
    requestJson<{ ok: boolean }>("/api/agents/memory", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteAgentMemory: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/agents/memory/${encodeURIComponent(id)}`, { method: "DELETE" }),

  chatAgent: (
    message: string,
    lang?: "en" | "th",
    multimodal?: {
      images?: Array<{ dataB64: string; mimeType: string; label?: string }>;
      audioBase64?: string;
      audioMimeType?: string;
      videoFrameBase64?: string;
      mode?: "queue" | "immediate";
      includeAudioOutput?: boolean;
    },
  ) =>
    requestJson<{
      ok: boolean;
      reply: unknown;
      chat: unknown[];
      liveStatus?: import("./types").LiveSessionStatusView;
    }>("/api/agents/chat", {
      method: "POST",
      body: JSON.stringify({ message, lang, ...(multimodal ?? {}) }),
    }),

  clearAgentChat: () => requestJson<{ ok: boolean }>("/api/agents/chat", { method: "DELETE" }),

  // ── Gemini Live Real-Time Multimodal Session, 65K TPM Governor & Browser WebRTC Token
  getLiveStatus: () =>
    requestJson<{
      ok: boolean;
      liveStatus: import("./types").LiveSessionStatusView;
      liveInsights: import("./types").LiveInsightView[];
    }>("/api/agents/live/status"),

  connectLive: (lang?: "en" | "th") =>
    requestJson<{ ok: boolean; liveStatus?: import("./types").LiveSessionStatusView; error?: string }>(
      "/api/agents/live/connect",
      { method: "POST", body: JSON.stringify({ lang }) },
    ),

  disconnectLive: () =>
    requestJson<{ ok: boolean; liveStatus: import("./types").LiveSessionStatusView }>("/api/agents/live/disconnect", {
      method: "POST",
    }),

  mintLiveWebRtcToken: (payload?: { lang?: "en" | "th"; model?: string }) =>
    requestJson<{
      ok: boolean;
      error?: string;
      interactionId: string;
      authToken: string;
      model: string;
      voice: string;
      language: string;
      thinkingLevel: string;
      webrtcUrl: string;
      notice: string | null;
    }>("/api/agents/live/token", {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),

  execLiveTool: (name: string, args: Record<string, unknown> = {}) =>
    requestJson<{
      ok: boolean;
      trace?: { id: string; name: string; durationMs: number; ok: boolean; resultPreview: string };
      data?: unknown;
    }>("/api/agents/live/tool-exec", {
      method: "POST",
      body: JSON.stringify({ name, args }),
    }),

  updateLivePulse: (payload: {
    enabled?: boolean;
    intervalSec?: number;
    triggerNow?: boolean;
    symbol?: string;
    lang?: "en" | "th";
    chartImageBase64?: string;
    includeAudioOutput?: boolean;
  }) =>
    requestJson<{
      ok: boolean;
      liveStatus: import("./types").LiveSessionStatusView;
      liveInsights: import("./types").LiveInsightView[];
      insight?: import("./types").LiveInsightView;
    }>("/api/agents/live/pulse", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  ...systemApi,
};
