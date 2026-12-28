import { Fragment, type RefObject } from "react";
import { Sparkles, Volume2, Wrench } from "lucide-react";
import { useI18n } from "../i18n";

export interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  providerUsed?: string;
  modelUsed?: string;
  thoughts?: string[];
  attachments?: Array<"image" | "audio" | "video" | "chart">;
  audioWavBase64?: string;
  tokensUsed?: number;
  toolCalls?: Array<{ id: string; name: string; durationMs: number; ok: boolean; resultPreview: string }>;
}

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-400">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-slate-800/90 px-1 py-0.5 font-mono text-[10px] text-cyan-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="space-y-1 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const headingMatch = trimmed.match(/^#{1,3}\s+(.*)$/);
        if (headingMatch) {
          return (
            <div key={i} className="pt-1 font-semibold text-emerald-300">
              {renderInlineMarkdown(headingMatch[1] ?? "")}
            </div>
          );
        }
        const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex gap-1.5 pl-1">
              <span className="text-cyan-400">•</span>
              <span className="flex-1">{renderInlineMarkdown(bulletMatch[1] ?? "")}</span>
            </div>
          );
        }
        return <div key={i}>{renderInlineMarkdown(line)}</div>;
      })}
    </div>
  );
}

export interface AiCommandMessageListProps {
  messages: ChatMsg[];
  suggestions: string[];
  sending: boolean;
  includeAudioOutput: boolean;
  lastAutoPlayId: string | null;
  bottomRef: RefObject<HTMLDivElement | null>;
  onSelectSuggestion: (suggestion: string) => void;
}

export function AiCommandMessageList({
  messages,
  suggestions,
  sending,
  includeAudioOutput,
  lastAutoPlayId,
  bottomRef,
  onSelectSuggestion,
}: AiCommandMessageListProps) {
  const { t } = useI18n();
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
      {messages.length === 0 && (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-800 bg-[#0f1523] p-3 text-slate-300">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" /> {t("ai.readyTitle")}
            </div>
            <p className="mt-1 leading-relaxed text-slate-400">{t("ai.readyDesc")}</p>
          </div>
          <div className="space-y-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                onClick={() => onSelectSuggestion(s)}
                className="block w-full rounded-md border border-slate-800 bg-[#0e131e] px-3 py-2 text-left text-[11px] text-slate-300 transition hover:border-emerald-500/40 hover:bg-emerald-950/20 hover:text-emerald-200"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {messages.map((m) => (
        <div
          key={m.id}
          className={`rounded-lg p-3 ${
            m.role === "user"
              ? "ml-8 border border-emerald-500/30 bg-emerald-950/25 text-slate-100"
              : "mr-3 border border-slate-800 bg-[#101624] text-slate-200"
          }`}
        >
          {m.role === "user" && m.attachments && m.attachments.length > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-1 font-mono text-[9px]">
              {m.attachments.map((att, idx) => (
                <span key={idx} className="rounded bg-emerald-500/20 px-1.5 py-0.5 uppercase text-emerald-300">
                  +{att}
                </span>
              ))}
            </div>
          )}

          {m.role === "assistant" && m.modelUsed && (
            <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[9px] text-cyan-400">
              <span className="truncate">
                {m.providerUsed} / {m.modelUsed}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                {m.tokensUsed ? <span className="text-slate-500">{m.tokensUsed} tok</span> : null}
                {m.toolCalls && m.toolCalls.length > 0 && (
                  <span className="text-emerald-400">
                    {m.toolCalls.length} {t("ai.toolCalls")}
                  </span>
                )}
              </div>
            </div>
          )}

          <FormattedMessage content={m.content} />

          {/* Native Gemini Live 24 kHz Voice Output Player */}
          {m.audioWavBase64 && (
            <div className="mt-2 flex items-center gap-2 rounded border border-emerald-500/25 bg-[#090d16] p-1.5">
              <Volume2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <audio
                controls
                autoPlay={includeAudioOutput && m.id === lastAutoPlayId}
                className="h-7 w-full"
                src={`data:audio/wav;base64,${m.audioWavBase64}`}
              />
            </div>
          )}

          {m.toolCalls && m.toolCalls.length > 0 && (
            <details className="mt-2 rounded border border-slate-800/90 bg-[#090c13] p-2">
              <summary className="cursor-pointer font-mono text-[10px] text-slate-400 hover:text-slate-200">
                {t("ai.inspectTools")} ({m.toolCalls.length})
              </summary>
              <div className="mt-1.5 space-y-1.5">
                {m.toolCalls.map((tc) => (
                  <div key={tc.id} className="rounded bg-[#0d121c] p-1.5 font-mono text-[10px]">
                    <div className="flex items-center justify-between text-cyan-300">
                      <span className="inline-flex items-center gap-1">
                        <Wrench className="h-2.5 w-2.5" /> {tc.name}
                      </span>
                      <span className="text-slate-500">{tc.durationMs}ms</span>
                    </div>
                    <div className="mt-0.5 break-all text-[9px] text-slate-400">{tc.resultPreview}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      ))}

      {sending && (
        <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-3 font-mono text-[11px] text-cyan-300">
          {t("ai.thinking")}
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
