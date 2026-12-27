import { randomUUID } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import type { GeminiLiveSessionManager } from "./live-engine.js";
import type { LlmSettings, LlmTurnResult, MultimodalTurnInput, ToolCallTrace, ToolSpec } from "./types.js";

const DEPRECATED_GEMINI_PREFIXES = ["gemini-1.5", "gemini-2.0", "gemini-2.5", "gemini-4-argon"];
const PAID_ONLY_GEMINI_MODELS = new Set(["gemini-4-neon", "gemini-4-carbon"]);

export const DAILY_RPD_COOLDOWN_MS = 15 * 60_000;
export const RATE_LIMIT_COOLDOWN_MS = 60_000;
export const TIMEOUT_COOLDOWN_MS = 45_000;
export const TRANSIENT_SERVER_COOLDOWN_MS = 30_000;

/** Complexity-based Free-Tier cascades (mirrors Mobile `GeminiAutoRouterHelper` — 500 RPD Flash-Lite first!). */
const FREE_TIER_SIMPLE_CASCADE = [
  "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD
  "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
  "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
  "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
] as const;

const FREE_TIER_DEEP_CASCADE = [
  "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD (High-quota primary, avoids burning 20 RPD buckets)
  "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
  "gemini-helium",         //  5 RPM · 250K TPM ·  20 RPD
  "gemini-4-hydrogen",     //  5 RPM · 250K TPM ·  20 RPD
  "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
  "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
] as const;

const modelCooldownUntil = new Map<string, number>();

export function isFatalGeminiAuthError(message: string | null | undefined): boolean {
  const m = (message ?? "").toLowerCase();
  return (
    m.includes("api_key_invalid") ||
    m.includes("api key not valid") ||
    m.includes("invalid api key") ||
    m.includes("http 401") ||
    m.includes("http 403") ||
    m.includes("permission_denied") ||
    m.includes("unauthenticated")
  );
}

/** Exact parity with Mobile `GeminiAutoRouterHelper.classifyErrorCooldownMs`. */
export function classifyGeminiErrorCooldownMs(errorMsg: string | null | undefined): number {
  if (isFatalGeminiAuthError(errorMsg)) return 0;
  const m = (errorMsg ?? "").toLowerCase();
  if (
    m.includes("per day") ||
    m.includes("perday") ||
    m.includes("requests per day") ||
    m.includes("daily limit") ||
    m.includes(" rpd")
  ) {
    return DAILY_RPD_COOLDOWN_MS;
  }
  if (
    m.includes("429") ||
    m.includes("quota") ||
    m.includes("rate_limit") ||
    m.includes("resource_exhausted") ||
    m.includes("too_many_requests")
  ) {
    return RATE_LIMIT_COOLDOWN_MS;
  }
  if (m.includes("timed out") || m.includes("timeout")) {
    return TIMEOUT_COOLDOWN_MS;
  }
  if (
    m.includes("503") ||
    m.includes("service_unavailable") ||
    m.includes("high demand") ||
    m.includes("overloaded") ||
    m.includes("http 500") ||
    m.includes("http 502") ||
    m.includes("http 504") ||
    m.includes("bad gateway") ||
    m.includes("internal error")
  ) {
    return TRANSIENT_SERVER_COOLDOWN_MS;
  }
  return 0;
}

export function earliestGeminiRetrySec(
  cascade: readonly string[],
  cooldownMap: ReadonlyMap<string, number> = modelCooldownUntil,
  nowMs = Date.now(),
): number | null {
  let minRem: number | null = null;
  for (const model of cascade) {
    const until = cooldownMap.get(model);
    if (until === undefined) continue;
    const rem = until - nowMs;
    if (rem > 0 && (minRem === null || rem < minRem)) minRem = rem;
  }
  return minRem !== null ? Math.max(1, Math.ceil(minRem / 1000)) : null;
}

export function noteGeminiModelCooldown(model: string, errorMsg: string | null | undefined, nowMs = Date.now()): number {
  const ms = classifyGeminiErrorCooldownMs(errorMsg);
  if (ms > 0) modelCooldownUntil.set(model, nowMs + ms);
  return ms;
}

export function isGeminiModelOnCooldown(model: string, nowMs = Date.now()): number | null {
  const until = modelCooldownUntil.get(model);
  if (until === undefined) return null;
  const rem = until - nowMs;
  if (rem <= 0) {
    modelCooldownUntil.delete(model);
    return null;
  }
  return rem;
}

export function resetGeminiModelCooldowns(): void {
  modelCooldownUntil.clear();
}

export function classifyWebTaskCascade(prompt: string): readonly string[] {
  const lower = prompt.toLowerCase();
  const isDeep =
    prompt.length >= 160 ||
    ["360", "smc", "order block", "fvg", "liquidity", "strategy", "4-agent", "แผนเทรด", "กลยุทธ์"].some((k) =>
      lower.includes(k),
    );
  return isDeep ? FREE_TIER_DEEP_CASCADE : FREE_TIER_SIMPLE_CASCADE;
}

export function sanitizeGeminiModel(model: string): { model: string; substituted: boolean } {
  const trimmed = (model || "").trim();
  if (!trimmed || DEPRECATED_GEMINI_PREFIXES.some((p) => trimmed.startsWith(p)) || PAID_ONLY_GEMINI_MODELS.has(trimmed)) {
    return { model: "gemini-3.5-flash-lite", substituted: Boolean(trimmed) };
  }
  return { model: trimmed, substituted: false };
}

function previewJson(value: unknown, maxLen = 420): string {
  try {
    const s = typeof value === "string" ? value : JSON.stringify(value);
    return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
  } catch {
    return String(value);
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function runLlmWithTools(params: {
  settings: LlmSettings;
  systemInstruction: string;
  prompt: string;
  tools: ToolSpec[];
  multimodal?: MultimodalTurnInput;
  liveManager?: GeminiLiveSessionManager;
}): Promise<LlmTurnResult> {
  const started = performance.now();
  const toolMap = new Map(params.tools.map((t) => [t.name, t]));
  const maxRounds = Math.min(8, Math.max(1, params.settings.maxToolRounds || 5));

  // 0. Primary Real-Time Multimodal Path: Gemini Live API (gemini-4-live Unlimited RPD / gemini-live-1 20 RPD)
  // If Live WS fails or hits quota/503, seamlessly auto-fallback to the Free-Tier Interactions REST cascade below!
  let liveFallbackReason: string | undefined;
  if (params.settings.provider === "gemini-live" && params.settings.geminiApiKey.trim() && params.liveManager) {
    const liveResult = await params.liveManager.runLiveTurn({
      settings: params.settings,
      systemInstruction: params.systemInstruction,
      prompt: params.prompt,
      tools: params.tools,
      multimodal: params.multimodal,
    });
    if (liveResult.providerUsed === "gemini-live" && liveResult.text) {
      return liveResult;
    }
    liveFallbackReason = liveResult.fallbackReason;
  }

  // 1. Standard Unary & Complexity-Aware Free-Tier Auto-Fallback Path: Gemini Interactions API (@google/genai >= 3.12.0)
  if ((params.settings.provider === "gemini" || params.settings.provider === "gemini-live") && params.settings.geminiApiKey.trim()) {
    const autoCascade = classifyWebTaskCascade(params.prompt);
    const { model: preferredModel } = sanitizeGeminiModel(params.settings.geminiModel);
    const candidateModels =
      params.settings.provider === "gemini"
        ? [preferredModel, ...autoCascade.filter((m) => m !== preferredModel)]
        : [...autoCascade];
    const ai = new GoogleGenAI({
      apiKey: params.settings.geminiApiKey.trim(),
      httpOptions: { timeout: 14_000 },
    });
    const geminiTools = params.tools.map((t) => ({
      type: "function" as const,
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));

    // Build multimodal content array if images/video frame attached
    let baseInput: unknown = params.prompt;
    if (params.multimodal?.images?.length || params.multimodal?.videoFrameBase64) {
      const parts: Array<Record<string, unknown>> = [{ type: "text", text: params.prompt }];
      for (const img of params.multimodal.images ?? []) {
        const clean = img.dataB64.includes(",") ? img.dataB64.slice(img.dataB64.indexOf(",") + 1) : img.dataB64;
        parts.push({ type: "image", data: clean, mime_type: img.mimeType || "image/jpeg" });
      }
      if (params.multimodal.videoFrameBase64) {
        const clean = params.multimodal.videoFrameBase64.includes(",")
          ? params.multimodal.videoFrameBase64.slice(params.multimodal.videoFrameBase64.indexOf(",") + 1)
          : params.multimodal.videoFrameBase64;
        parts.push({ type: "image", data: clean, mime_type: "image/jpeg" });
      }
      baseInput = parts;
    }

    const errors: string[] = [];
    if (liveFallbackReason) errors.push(`Live: ${liveFallbackReason}`);

    for (const model of candidateModels) {
      if (isGeminiModelOnCooldown(model) !== null) {
        continue;
      }
      try {
        let input: unknown = baseInput;
        let previousId: string | undefined;
        const thoughts: string[] = [];
        const toolCalls: ToolCallTrace[] = [];
        let finalText = "";

        for (let round = 0; round < maxRounds; round++) {
          const interaction = (await withTimeout(
            ai.interactions.create({
              model,
              system_instruction: params.systemInstruction,
              input: input as Parameters<typeof ai.interactions.create>[0]["input"],
              tools: geminiTools as Parameters<typeof ai.interactions.create>[0]["tools"],
              ...(previousId ? { previous_interaction_id: previousId } : {}),
            }),
            14_000,
            `Gemini Interactions API (${model})`,
          )) as unknown as {
            id?: string;
            output_text?: string | null;
            steps?: Array<{
              type?: string;
              id?: string;
              name?: string;
              arguments?: Record<string, unknown>;
              summary?: Array<{ type?: string; text?: string }>;
            }>;
          };

          const steps = interaction.steps ?? [];
          const functionResults: Array<{
            type: "function_result";
            name: string;
            call_id: string;
            result: Array<{ type: "text"; text: string }>;
          }> = [];

          for (const step of steps) {
            if (step.type === "thought" && Array.isArray(step.summary)) {
              for (const s of step.summary) {
                if (s.text) thoughts.push(s.text);
              }
            } else if (step.type === "function_call" && step.name && step.id) {
              const spec = toolMap.get(step.name);
              const tStart = performance.now();
              let result: unknown;
              let ok = true;
              if (!spec) {
                ok = false;
                result = { error: `Unknown tool: ${step.name}` };
              } else {
                try {
                  result = await spec.execute(step.arguments ?? {});
                } catch (err) {
                  ok = false;
                  result = { error: err instanceof Error ? err.message : String(err) };
                }
              }
              toolCalls.push({
                id: step.id,
                name: step.name,
                args: step.arguments ?? {},
                resultPreview: previewJson(result),
                durationMs: Number((performance.now() - tStart).toFixed(1)),
                ok,
              });
              functionResults.push({
                type: "function_result",
                name: step.name,
                call_id: step.id,
                result: [{ type: "text", text: JSON.stringify(result) }],
              });
            }
          }

          if (interaction.output_text) {
            finalText = interaction.output_text;
          }

          if (functionResults.length === 0) {
            break;
          }
          input = functionResults;
          previousId = interaction.id;
        }

        const isAutoFallback = params.settings.provider === "gemini-live" || model !== preferredModel;
        return {
          providerUsed: "gemini",
          modelUsed: isAutoFallback ? `${model} (Free Auto-Fallback)` : model,
          text: finalText || "Completed tool analysis.",
          thoughts,
          toolCalls,
          durationMs: Number((performance.now() - started).toFixed(1)),
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        noteGeminiModelCooldown(model, reason);
        errors.push(`${model}: ${reason}`);
        if (isFatalGeminiAuthError(reason)) {
          break;
        }
      }
    }

    const joined =
      errors.length > 0
        ? errors.slice(-3).join(" | ")
        : (() => {
            const retrySec = earliestGeminiRetrySec(candidateModels);
            return retrySec !== null
              ? `All models cooling down (earliest retry in ${retrySec}s)`
              : "All Free-Tier Gemini models unavailable";
          })();
    return {
      providerUsed: "local-quant",
      modelUsed: "deterministic-fallback",
      text: "",
      thoughts: [`All Free-Tier Gemini models unavailable — using Local Quant Engine: ${joined}`],
      toolCalls: [],
      durationMs: Number((performance.now() - started).toFixed(1)),
      fallbackReason: joined,
    };
  }

  // 2. Secondary path: OpenAI-Compatible (Ollama / OpenAI / OpenRouter)
  if (params.settings.provider === "openai-compatible" && params.settings.openaiBaseUrl.trim()) {
    try {
      const base = params.settings.openaiBaseUrl.replace(/\/+$/, "");
      const model = params.settings.openaiModel || "llama3.2";
      const messages: Array<Record<string, unknown>> = [
        { role: "system", content: params.systemInstruction },
        { role: "user", content: params.prompt },
      ];
      const oaTools = params.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
      const toolCalls: ToolCallTrace[] = [];
      let finalText = "";

      for (let round = 0; round < maxRounds; round++) {
        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(12_000),
          headers: {
            "Content-Type": "application/json",
            ...(params.settings.openaiApiKey ? { Authorization: `Bearer ${params.settings.openaiApiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages,
            tools: oaTools,
            temperature: params.settings.temperature,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        const data = (await res.json()) as {
          choices?: Array<{
            message?: {
              content?: string | null;
              tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
            };
          }>;
        };
        const msg = data.choices?.[0]?.message;
        if (!msg) break;
        messages.push(msg as unknown as Record<string, unknown>);
        if (msg.content) finalText = msg.content;
        const calls = msg.tool_calls ?? [];
        if (calls.length === 0) break;

        for (const call of calls) {
          const spec = toolMap.get(call.function.name);
          const tStart = performance.now();
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
          } catch {
            args = {};
          }
          let result: unknown;
          let ok = true;
          if (!spec) {
            ok = false;
            result = { error: `Unknown tool: ${call.function.name}` };
          } else {
            try {
              result = await spec.execute(args);
            } catch (e) {
              ok = false;
              result = { error: e instanceof Error ? e.message : String(e) };
            }
          }
          toolCalls.push({
            id: call.id || randomUUID(),
            name: call.function.name,
            args,
            resultPreview: previewJson(result),
            durationMs: Number((performance.now() - tStart).toFixed(1)),
            ok,
          });
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(result),
          });
        }
      }

      return {
        providerUsed: "openai-compatible",
        modelUsed: model,
        text: finalText || "Completed tool analysis.",
        thoughts: [],
        toolCalls,
        durationMs: Number((performance.now() - started).toFixed(1)),
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        providerUsed: "local-quant",
        modelUsed: "deterministic-fallback",
        text: "",
        thoughts: [`OpenAI-compatible endpoint unavailable (${reason}); using Local Quant Engine.`],
        toolCalls: [],
        durationMs: Number((performance.now() - started).toFixed(1)),
        fallbackReason: reason,
      };
    }
  }

  // 3. Zero-key default: deterministic local quant fallback (handled by caller using real tools!)
  return {
    providerUsed: "local-quant",
    modelUsed: "deterministic-quant-v1",
    text: "",
    thoughts: [
      "Running in Local Quant Mode (configure GEMINI_API_KEY in Agent Studio for Gemini Live 1 / Gemini 4 Live multimodal reasoning).",
    ],
    toolCalls: [],
    durationMs: Number((performance.now() - started).toFixed(1)),
  };
}
