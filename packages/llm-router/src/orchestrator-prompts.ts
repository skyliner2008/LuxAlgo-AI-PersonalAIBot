/**
 * Prompt builders, compact JSON parsers, and deterministic TH/EN Local Quant fallback
 * formatters for MultiAgentOrchestrator. Extracted from `orchestrator.ts` (Cycle 354).
 */

import type { AgentMemoryNote, LiveSessionStatus, ToolCallTrace } from "./types.js";

export type InvokeToolFn = (name: string, args: Record<string, unknown>) => Promise<{ trace: ToolCallTrace; data: unknown }>;

export function buildLiveSystemInstructionText(params: {
  symbol: string;
  autonomyMode: "full-auto" | "co-pilot" | "paused";
  killSwitchOn: boolean;
  memoryNotes: readonly AgentMemoryNote[];
  lang?: "en" | "th";
}): string {
  const memory = params.memoryNotes.map((m) => `- [${m.category}] ${m.content}`).join("\n");
  return [
    `You are the LuxAlgo-AI Real-Time Multimodal Trading Brain powered by Gemini Live.`,
    `Active chart symbol: ${params.symbol} | Autonomy Mode: ${params.autonomyMode} | Kill Switch: ${params.killSwitchOn ? "ACTIVE" : "OFF"}.`,
    `You have Function Calling access to ALL 9 LuxAlgo engines + live TradingView data: Vela chart state, PineTS strategy runner, edge-stats DuckDB conditional probabilities, whale-options GEX/sweeps, market-trackers public disclosures, prop-firm-sim Monte Carlo & RuleState Risk Gate, trade-relay execution & 9 guardrails, broker-sdk, and trade-journal Edge Score v2.`,
    `You accept text, chart/image snapshots, audio voice queries, and video/screen frames, and reply with crisp, actionable quantitative analysis (never fabricate prices or tool results; call tools when needed).`,
    params.lang === "th"
      ? `Respond clearly and concisely in natural Thai (ภาษาไทย) unless asked for JSON.`
      : `Respond clearly and concisely in English unless the user speaks Thai (in which case reply in natural Thai).`,
    memory ? `Active Playbook Memory:\n${memory}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildRealtimePulseFallbackSummary(params: {
  symbol: string;
  price: number;
  change24hPct?: number;
  pineAction?: string;
  tvRating?: string;
  tvRsi?: number | null;
  dailyHeadroom?: number;
  lang?: "en" | "th";
}): string {
  const chg = params.change24hPct ?? 0;
  const pine = params.pineAction?.toUpperCase() ?? "NEUTRAL";
  const tv = params.tvRating ?? "—";
  const rsi = params.tvRsi ?? "—";
  const hd = (params.dailyHeadroom ?? 0).toLocaleString();
  return params.lang === "th"
    ? `[ชีพจรเรียลไทม์] ${params.symbol} @$${params.price.toFixed(2)} (${chg}%) • PineTS: ${pine} • TradingView: ${tv} (RSI ${rsi}) • วงเงินเสี่ยงรายวันเหลือ $${hd}`
    : `[Realtime Pulse] ${params.symbol} @$${params.price.toFixed(2)} (${chg}%) • PineTS: ${pine} • TradingView: ${tv} (RSI ${rsi}) • Daily Risk Headroom $${hd}`;
}

export function buildRealtimePulsePrompt(params: {
  symbol: string;
  price: number;
  change24hPct?: number;
  trigger?: string;
  compactMode: boolean;
  tpmUtilizationPct: number;
  pineStrategyId?: string;
  pineLatestSignal: unknown;
  tv: { rating?: string; rsi?: number | null; macd?: number | null; ema20?: number | null; ema50?: number | null } | null;
  dailyHeadroom?: number;
  maxHeadroom?: number;
  hasChartImage: boolean;
  lang?: "en" | "th";
}): string {
  if (params.compactMode) {
    return `LIVE PULSE (COMPACT TPM ${params.tpmUtilizationPct}%): ${params.symbol} @$${params.price.toFixed(2)} (${params.change24hPct ?? 0}%), Pine=${(params.pineLatestSignal as { action?: string } | null)?.action ?? "none"}, TV=${params.tv?.rating ?? "n/a"} RSI=${params.tv?.rsi ?? "n/a"}, DailyHeadroom=$${params.dailyHeadroom ?? 0}. Return compact JSON ONLY: {"bias":"long"|"short"|"neutral","confidence":0-100,"summary":"1 concise sentence"}`;
  }
  return [
    `REAL-TIME HIGH-FREQUENCY MARKET PULSE (${params.trigger ?? "live"}) for ${params.symbol} @ $${params.price.toFixed(2)} (${params.change24hPct ?? 0}%):`,
    `- PineTS (${params.pineStrategyId ?? "default"}): ${JSON.stringify(params.pineLatestSignal ?? null)}`,
    `- TradingView Live TA: rating=${params.tv?.rating ?? "n/a"}, RSI=${params.tv?.rsi ?? "n/a"}, MACD=${params.tv?.macd ?? "n/a"}, EMA20=${params.tv?.ema20 ?? "n/a"}, EMA50=${params.tv?.ema50 ?? "n/a"}`,
    `- Prop Risk Gate Headroom: Daily=$${params.dailyHeadroom ?? 0}, MaxDD=$${params.maxHeadroom ?? 0}`,
    params.hasChartImage ? `- Live Vela chart image attached — incorporate visual price structure / S&R.` : "",
    `You may call additional tools if needed. Respond with compact JSON ONLY: {"bias":"long"|"short"|"neutral","confidence":0-100,"summary":"concise 1-2 sentence real-time desk alert${params.lang === "th" ? " in Thai" : ""}"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildMarketAnalystFallbackSummary(params: {
  symbol: string;
  currentPrice: number;
  bias: "long" | "short" | "neutral";
  confidence: number;
  pineStrategyId?: string;
  pineMessage?: string;
  tvRating?: string;
  tvRsi?: number | null;
  orbEdge?: { rate: number | null; n: number };
  whaleMatchesSymbol: boolean;
  whaleUnderlying?: string;
  bullWhales: number;
  bearWhales: number;
}): string {
  return (
    `Bias: ${params.bias.toUpperCase()} (${params.confidence}% confidence) on ${params.symbol} @ $${params.currentPrice.toFixed(2)}. ` +
    `PineTS (${params.pineStrategyId ?? "default"}): ${params.pineMessage ?? "no active signal"}. ` +
    `TradingView TA: ${params.tvRating ?? "n/a"} (RSI ${params.tvRsi ?? "—"}). ` +
    `Edge-Stats ORB: ${params.orbEdge?.rate !== null && params.orbEdge?.rate !== undefined ? `${(params.orbEdge.rate * 100).toFixed(1)}% (N=${params.orbEdge.n})` : "n/a"}. ` +
    (params.whaleMatchesSymbol
      ? `Whale Flow (${params.whaleUnderlying}): ${params.bullWhales} bullish vs ${params.bearWhales} bearish prints.`
      : `Whale Flow: n/a for ${params.symbol} (options data covers US equities/ETFs).`)
  );
}

export function buildMarketAnalystPrompt(params: {
  symbol: string;
  currentPrice: number;
  memoryNotes: readonly AgentMemoryNote[];
  pineLatestSignal: unknown;
  pineStrategy: unknown;
  tv: unknown;
  edges: readonly unknown[];
  whaleUnderlying?: string;
  whaleGex: unknown;
  whaleTopEvents: readonly unknown[];
  trackersData: unknown;
}): string {
  return [
    `You are the Market Analyst Agent inside LuxAlgo-AI Terminal evaluating ${params.symbol} (current price $${params.currentPrice.toFixed(2)}).`,
    `Memory notes: ${JSON.stringify(params.memoryNotes.map((m) => `[${m.category}] ${m.content}`))}`,
    `Evidence gathered from all 9 LuxAlgo engines + TradingView:`,
    `- PineTS: ${JSON.stringify(params.pineLatestSignal ?? null)} | Strategy: ${JSON.stringify(params.pineStrategy ?? null)}`,
    `- TradingView Live TA: ${JSON.stringify(params.tv ?? null)}`,
    `- Edge-Stats: ${JSON.stringify(params.edges.slice(0, 4))}`,
    `- Whale Options (${params.whaleUnderlying}): GEX=${JSON.stringify(params.whaleGex ?? null)}, top=${JSON.stringify(params.whaleTopEvents.slice(0, 4))}`,
    `- Market Trackers: ${JSON.stringify(params.trackersData ?? null).slice(0, 500)}`,
    `Return a concise JSON block ONLY: {"bias":"long"|"short"|"neutral","confidence":0-100,"rationale":"2 sentence quant thesis"}`,
  ].join("\n");
}

export function parseLlmBiasJson(
  text: string,
  fallbackTextLimit: number,
): { bias?: "long" | "short" | "neutral"; confidence?: number; summary?: string; rationale?: string; fallbackText?: string } {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { fallbackText: text.slice(0, fallbackTextLimit) };
  try {
    const j = JSON.parse(match[0]) as { bias?: string; confidence?: number; summary?: string; rationale?: string };
    return {
      bias: j.bias === "long" || j.bias === "short" || j.bias === "neutral" ? j.bias : undefined,
      confidence: typeof j.confidence === "number" ? Math.min(99, Math.max(0, Math.round(j.confidence))) : undefined,
      summary: j.summary,
      rationale: j.rationale,
    };
  } catch {
    return { fallbackText: text.slice(0, fallbackTextLimit) };
  }
}

export async function buildLocalQuantChatReply(params: {
  cleanText: string;
  symbol: string;
  isThai: boolean;
  attachments: readonly string[];
  fallbackReason?: string;
  invokeTool: InvokeToolFn;
  getLiveStatus: () => LiveSessionStatus;
  toolCalls: ToolCallTrace[];
}): Promise<string> {
  const lower = params.cleanText.toLowerCase();
  const gathered: string[] = [];
  const { symbol, isThai, invokeTool, toolCalls } = params;

  if (lower.includes("tpm") || lower.includes("live") || lower.includes("โควต้า") || lower.includes("ความเร็ว")) {
    const st = params.getLiveStatus();
    gathered.push(
      isThai
        ? `**สถานะ Gemini Live & งบ 65,000 TPM:** โมเดล **${st.model}** (${st.transport}) • ใช้ไป **${st.tpm.usedTpm.toLocaleString()} / ${st.tpm.limitTpm.toLocaleString()} TPM** (${st.tpm.utilizationPct}%) • โหมดประหยัด: **${st.tpm.compactMode ? "เปิด" : "ปกติ"}** • Real-Time Pulse: **${st.realtimePulse.enabled ? `เปิดทุก ${st.realtimePulse.effectiveIntervalSec} วิ` : "ปิด"}**`
        : `**Gemini Live & 65K TPM Status:** Model **${st.model}** (${st.transport}) • Used **${st.tpm.usedTpm.toLocaleString()} / ${st.tpm.limitTpm.toLocaleString()} TPM** (${st.tpm.utilizationPct}%) • Compact Mode: **${st.tpm.compactMode ? "ON" : "Normal"}** • Real-Time Pulse: **${st.realtimePulse.enabled ? `ON (${st.realtimePulse.effectiveIntervalSec}s)` : "OFF"}**`,
    );
  }

  if (lower.includes("tradingview") || lower.includes("rsi") || lower.includes("macd") || lower.includes("ema") || lower.includes("เทคนิค") || lower.includes("หุ้นไทย") || lower.includes("ทอง")) {
    const r = await invokeTool("tradingview_get_ta", { symbol });
    toolCalls.push(r.trace);
    const tv = r.data as { symbol?: string; close?: number; changePct?: number | null; rsi?: number | null; macd?: number | null; ema20?: number | null; ema50?: number | null; rating?: string } | null;
    if (tv?.close !== undefined) {
      gathered.push(
        isThai
          ? `**TradingView TA (${tv.symbol ?? symbol}):** ราคา **$${tv.close}** (${tv.changePct ?? 0}%), สัญญาณรวม **${tv.rating ?? "NEUTRAL"}**, RSI(14) **${tv.rsi ?? "—"}**, MACD **${tv.macd ?? "—"}**, EMA20 **${tv.ema20 ?? "—"}**, EMA50 **${tv.ema50 ?? "—"}**.`
          : `**TradingView TA (${tv.symbol ?? symbol}):** Price **$${tv.close}** (${tv.changePct ?? 0}%), Rating **${tv.rating ?? "NEUTRAL"}**, RSI(14) **${tv.rsi ?? "—"}**, MACD **${tv.macd ?? "—"}**, EMA20 **${tv.ema20 ?? "—"}**, EMA50 **${tv.ema50 ?? "—"}**.`,
      );
    }
  }

  if (lower.includes("journal") || lower.includes("edge score") || lower.includes("พอร์ต") || lower.includes("สถิติ") || lower.includes("ผลการเทรด")) {
    const r = await invokeTool("journal_get_overview", {});
    toolCalls.push(r.trace);
    const j = r.data as { metrics?: { totalTrades?: number; closedTrades?: number; netPnl?: number; winRate?: number | null }; edgeScore?: { score?: number | null } } | null;
    gathered.push(
      `**Journal & Edge Score v2:** ${j?.metrics?.closedTrades ?? 0} closed / ${j?.metrics?.totalTrades ?? 0} total trades, Net P&L **$${(j?.metrics?.netPnl ?? 0).toFixed(2)}**, Win Rate **${j?.metrics?.winRate != null ? `${(j.metrics.winRate * 100).toFixed(1)}%` : "—"}**, Edge Score v2: **${j?.edgeScore?.score ?? "need 5 closed trades"}**.`,
    );
  }

  if (lower.includes("whale") || lower.includes("gex") || lower.includes("option") || lower.includes("ออปชัน")) {
    const r = await invokeTool("whale_symbol_summary", { symbol });
    toolCalls.push(r.trace);
    const w = r.data as { resolvedUnderlying?: string; gex?: { totalGex?: number; zeroGamma?: { level: number } | number | null }; topEvents?: Array<{ score: { total: number } }> } | null;
    const zgVal =
      w?.gex?.zeroGamma && typeof w.gex.zeroGamma === "object"
        ? w.gex.zeroGamma.level
        : typeof w?.gex?.zeroGamma === "number"
          ? w.gex.zeroGamma
          : null;
    gathered.push(
      `**Whale Options (${w?.resolvedUnderlying ?? symbol}):** Total GEX **$${((w?.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M**, Zero-Gamma **${zgVal != null ? `$${zgVal.toFixed(2)}` : "n/a"}**, Top flow events: **${w?.topEvents?.length ?? 0}** (highest score: **${w?.topEvents?.[0]?.score?.total?.toFixed(0) ?? "—"}**).`,
    );
  }

  if (lower.includes("congress") || lower.includes("insider") || lower.includes("fed") || lower.includes("tracker") || lower.includes("ข่าว")) {
    const r = await invokeTool("trackers_symbol_summary", { symbol });
    toolCalls.push(r.trace);
    const t = r.data as { congress?: unknown[]; insiders?: unknown[]; contracts?: unknown[]; fed?: unknown[] } | null;
    gathered.push(
      `**Market Trackers (${symbol}):** Congress filings **${t?.congress?.length ?? 0}**, SEC Form 4 Insiders **${t?.insiders?.length ?? 0}**, Gov Contracts **${t?.contracts?.length ?? 0}**, Fed Comms **${t?.fed?.length ?? 0}**.`,
    );
  }

  if (lower.includes("risk") || lower.includes("monte") || lower.includes("drawdown") || lower.includes("ความเสี่ยง")) {
    const r = await invokeTool("risk_get_state", {});
    toolCalls.push(r.trace);
    const rk = r.data as { hud?: { dailyHeadroom?: number; maxHeadroom?: number; currentEquity?: number } } | null;
    gathered.push(
      `**Risk Gate (prop-firm-sim-core):** Equity **$${(rk?.hud?.currentEquity ?? 0).toLocaleString()}**, Daily Floor Headroom **$${(rk?.hud?.dailyHeadroom ?? 0).toLocaleString()}**, Max DD Headroom **$${(rk?.hud?.maxHeadroom ?? 0).toLocaleString()}**.`,
    );
  }

  if (gathered.length === 0) {
    const [mRes, pRes, eRes, wRes, rRes] = await Promise.all([
      invokeTool("market_get_snapshot", { symbol }),
      invokeTool("pine_run_strategy", { symbol }),
      invokeTool("edge_symbol_snapshot", { symbol }),
      invokeTool("whale_symbol_summary", { symbol }),
      invokeTool("risk_get_state", {}),
    ]);
    toolCalls.push(mRes.trace, pRes.trace, eRes.trace, wRes.trace, rRes.trace);
    const m = mRes.data as { price?: number; change24hPct?: number } | null;
    const p = pRes.data as { strategyId?: string; latestSignal?: { action: string; message: string } | null } | null;
    const e = eRes.data as { edges?: Array<{ title: string; rate: number | null; n: number }> } | null;
    const w = wRes.data as { resolvedUnderlying?: string; gex?: { totalGex?: number }; topEvents?: unknown[] } | null;
    const rk = rRes.data as { hud?: { dailyHeadroom?: number; maxHeadroom?: number } } | null;

    if (isThai) {
      gathered.push(
        `### สรุปวิเคราะห์เชิงปริมาณ 360°: ${symbol} ($${(m?.price ?? 0).toFixed(2)}, ${m?.change24hPct ?? 0}%)`,
        `- **PineTS (${p?.strategyId ?? "strategy"}):** ${p?.latestSignal ? `${p.latestSignal.action.toUpperCase()} — ${p.latestSignal.message}` : "เป็นกลาง / ยังไม่มีสัญญาณแท่งใหม่"}`,
        `- **Edge-Stats (DuckDB):** ${(e?.edges ?? []).slice(0, 2).map((x) => `${x.title}: ${x.rate != null ? `${(x.rate * 100).toFixed(1)}%` : "n/a"} (N=${x.n})`).join(" | ") || "กำลังซิงก์ข้อมูล..."}`,
        `- **Whale Options (${w?.resolvedUnderlying ?? symbol}):** Net GEX รวม $${((w?.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M • รายการเด่น ${w?.topEvents?.length ?? 0} รายการ`,
        `- **ด่านความเสี่ยง (Risk Gate):** วงเงินขาดทุนรายวันคงเหลือ $${(rk?.hud?.dailyHeadroom ?? 0).toLocaleString()} | Max DD คงเหลือ $${(rk?.hud?.maxHeadroom ?? 0).toLocaleString()}`,
        params.attachments.length > 0
          ? `- *(ตรวจพบไฟล์แนบ ${params.attachments.join(", ")} — ใส่ GEMINI_API_KEY และเลือกโหมด Gemini Live ในแท็บ เอเจนต์ AI เพื่อให้ Gemini Live 1 / Gemini 4 Live วิเคราะห์ภาพ เสียง และวิดีโอสดๆ)*`
          : `\n*(${params.fallbackReason ? `สลับจาก Gemini Live: ${params.fallbackReason}` : "กำลังใช้โหมด Local Quant — เลือก Gemini Live API + ใส่ GEMINI_API_KEY ในแท็บ เอเจนต์ AI เพื่อเปิดใช้งาน Gemini Live 1 / Gemini 4 Live แบบ Free-Tier 65K TPM"})*`,
      );
    } else {
      gathered.push(
        `### 360° Quant Briefing: ${symbol} ($${(m?.price ?? 0).toFixed(2)}, ${m?.change24hPct ?? 0}%)`,
        `- **PineTS (${p?.strategyId ?? "strategy"}):** ${p?.latestSignal ? `${p.latestSignal.action.toUpperCase()} — ${p.latestSignal.message}` : "Neutral / no fresh bar signal"}`,
        `- **Edge-Stats (DuckDB):** ${(e?.edges ?? []).slice(0, 2).map((x) => `${x.title}: ${x.rate != null ? `${(x.rate * 100).toFixed(1)}%` : "n/a"} (N=${x.n})`).join(" | ") || "Syncing store..."}`,
        `- **Whale Options (${w?.resolvedUnderlying ?? symbol}):** Total GEX $${((w?.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M • ${w?.topEvents?.length ?? 0} high-score flows`,
        `- **Risk Gate:** Daily Headroom $${(rk?.hud?.dailyHeadroom ?? 0).toLocaleString()} | Max DD Headroom $${(rk?.hud?.maxHeadroom ?? 0).toLocaleString()}`,
        params.attachments.length > 0
          ? `- *(Multimodal input detected: ${params.attachments.join(", ")} — configure GEMINI_API_KEY & select Gemini Live API in Agents tab for native multimodal Text/Image/Audio/Video reasoning)*`
          : `\n*(${params.fallbackReason ? `Fallback from Gemini Live: ${params.fallbackReason}` : "Local Quant Mode active — select Gemini Live API + GEMINI_API_KEY in Agents tab for Gemini Live 1 / Gemini 4 Live Free-Tier 65K TPM"})*`,
      );
    }
  }

  return gathered.join("\n");
}
