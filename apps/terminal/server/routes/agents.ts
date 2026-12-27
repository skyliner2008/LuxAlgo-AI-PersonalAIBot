import type { Hono } from "hono";
import {
  GEMINI_LIVE_MODELS,
  GEMINI_LIVE_VOICES,
  GEMINI_MODELS,
  type LlmSettings,
  type MultimodalTurnInput,
} from "@luxalgo-ai/llm-router";
import type { LuxAlgoKernel } from "../kernel.js";
import {
  HttpValidationError,
  parseOptionalFiniteNumber,
  readJsonObject,
  validateEntityId,
  validateOptionalSymbol,
} from "./validation.js";

const VALID_MEMORY_CATEGORIES = new Set(["playbook", "mistake", "regime", "reflection"]);

export function registerAgentRoutes(api: Hono, kernel: LuxAlgoKernel): void {
  api.get("/agents/state", (c) =>
    c.json({
      ok: true,
      settings: kernel.agents.getSettings(true),
      geminiModels: GEMINI_MODELS,
      geminiLiveModels: GEMINI_LIVE_MODELS,
      geminiLiveVoices: GEMINI_LIVE_VOICES,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights(),
      runs: kernel.agents.listRuns(),
      memory: kernel.agents.listMemory(),
      chat: kernel.agents.getChatHistory(),
      tools: kernel.getTools().map((t) => ({
        name: t.name,
        category: t.category,
        readOnly: t.readOnly,
        description: t.description,
      })),
    }),
  );

  api.patch("/agents/settings", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const settings = kernel.agents.updateSettings(body as unknown as Partial<LlmSettings>);
    return c.json({ ok: true, settings, liveStatus: kernel.agents.getLiveStatus() });
  });

  api.get("/agents/live/status", (c) =>
    c.json({
      ok: true,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights(),
    }),
  );

  api.post("/agents/live/connect", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 4_096 });
    const lang = body.lang === "th" ? "th" : "en";
    const liveStatus = await kernel.agents.connectLive(lang);
    return c.json({ ok: true, liveStatus });
  });

  api.post("/agents/live/disconnect", async (c) => {
    const liveStatus = await kernel.agents.disconnectLive();
    return c.json({ ok: true, liveStatus });
  });

  api.post("/agents/live/token", async (c) => {
    try {
      const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 8_192 });
      const lang = body.lang === "th" ? "th" : "en";
      const modelOverride = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
      const session = await kernel.agents.createBrowserWebRtcSession({
        lang,
        ...(modelOverride ? { modelOverride } : {}),
      });
      return c.json({ ok: true, ...session });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isRateLimited = /(429|RESOURCE_EXHAUSTED|Rate limit|quota)/i.test(message);
      return c.json({ ok: false, error: message, rateLimited: isRateLimited }, isRateLimited ? 429 : 400);
    }
  });

  api.post("/agents/live/tool-exec", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 128_000 });
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 96) {
      throw new HttpValidationError("Tool name must be a non-empty string.");
    }
    const args =
      body.args && typeof body.args === "object" && !Array.isArray(body.args)
        ? (body.args as Record<string, unknown>)
        : {};
    const result = await kernel.agents.executeToolByName(name, args);
    return c.json({ ok: result.trace.ok, trace: result.trace, data: result.data });
  });

  api.post("/agents/live/pulse", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 8_000_000 });
    if (body.enabled !== undefined || body.intervalSec !== undefined) {
      const intervalSec = parseOptionalFiniteNumber(body.intervalSec, "intervalSec", { integer: true, min: 5, max: 300 });
      kernel.agents.setRealtimePulse({
        ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
        ...(intervalSec !== undefined ? { intervalSec } : {}),
      });
    }
    let insight = null;
    if (body.triggerNow) {
      insight = await kernel.agents.runRealtimePulse({
        symbol: body.symbol !== undefined ? validateOptionalSymbol(body.symbol, kernel.market.getState().activeSymbol) : undefined,
        trigger: "manual-pulse-readonly",
        lang: body.lang === "th" ? "th" : "en",
        chartImageBase64: typeof body.chartImageBase64 === "string" ? body.chartImageBase64 : undefined,
        includeAudioOutput: Boolean(body.includeAudioOutput),
      });
    }
    return c.json({
      ok: true,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights(),
      ...(insight ? { insight } : {}),
    });
  });

  api.post("/agents/run-cycle", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 8_000_000 });
    const run = await kernel.agents.runCycle({
      symbol: body.symbol !== undefined ? validateOptionalSymbol(body.symbol, kernel.market.getState().activeSymbol) : undefined,
      trigger: typeof body.trigger === "string" ? body.trigger.slice(0, 80) : undefined,
      forceExecuteInCoPilot: Boolean(body.forceExecuteInCoPilot),
      chartImageBase64: typeof body.chartImageBase64 === "string" ? body.chartImageBase64 : undefined,
    });
    return c.json({ ok: true, run, liveStatus: kernel.agents.getLiveStatus() });
  });

  api.post("/agents/reflect", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 8_192 });
    const symbol =
      typeof body.symbol === "string" && body.symbol.trim()
        ? validateOptionalSymbol(body.symbol, "")
        : undefined;
    const note = await kernel.agents.runReflection(symbol);
    return c.json({ ok: true, note, memory: kernel.agents.listMemory() });
  });

  api.post("/agents/memory", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) {
      throw new HttpValidationError("Memory content must be a non-empty string.");
    }
    if (content.length > 8_000) {
      throw new HttpValidationError("Memory content exceeds 8,000 character limit.");
    }
    const category = body.category === undefined ? "playbook" : String(body.category);
    if (!VALID_MEMORY_CATEGORIES.has(category)) {
      throw new HttpValidationError(`Invalid memory category: "${category}".`);
    }
    const symbol =
      typeof body.symbol === "string" && body.symbol.trim()
        ? validateOptionalSymbol(body.symbol, "")
        : undefined;
    const note = kernel.agents.addMemory({
      category: category as "playbook" | "mistake" | "regime" | "reflection",
      ...(symbol ? { symbol } : {}),
      content,
      source: "user",
    });
    return c.json({ ok: true, note, memory: kernel.agents.listMemory() });
  });

  api.delete("/agents/memory/:id", (c) => {
    const id = validateEntityId(c.req.param("id"), "memory id");
    kernel.agents.deleteMemory(id);
    return c.json({ ok: true, memory: kernel.agents.listMemory() });
  });

  api.post("/agents/chat", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 12_000_000 });
    const lang = body.lang === "th" ? "th" : body.lang === "en" ? "en" : undefined;
    const multimodal: MultimodalTurnInput = {
      ...(Array.isArray(body.images) && body.images.length > 0
        ? { images: body.images as MultimodalTurnInput["images"] }
        : {}),
      ...(typeof body.audioBase64 === "string" && body.audioBase64
        ? {
            audioBase64: body.audioBase64,
            audioMimeType: typeof body.audioMimeType === "string" ? body.audioMimeType : undefined,
          }
        : {}),
      ...(typeof body.videoFrameBase64 === "string" && body.videoFrameBase64
        ? { videoFrameBase64: body.videoFrameBase64 }
        : {}),
      ...(body.mode === "queue" || body.mode === "immediate" ? { mode: body.mode } : {}),
      ...(body.includeAudioOutput !== undefined ? { includeAudioOutput: Boolean(body.includeAudioOutput) } : {}),
      ...(lang ? { lang } : {}),
    };
    const message = typeof body.message === "string" ? body.message : "";
    const reply = await kernel.agents.chat(message, lang, multimodal);
    return c.json({
      ok: true,
      reply,
      chat: kernel.agents.getChatHistory(),
      liveStatus: kernel.agents.getLiveStatus(),
    });
  });

  api.delete("/agents/chat", (c) => {
    kernel.agents.clearChat();
    return c.json({ ok: true });
  });
}
