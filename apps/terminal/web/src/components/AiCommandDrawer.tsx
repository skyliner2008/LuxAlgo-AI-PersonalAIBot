import { Fragment, useEffect, useRef, useState } from "react";
import {
  Bot,
  Camera,
  ImagePlus,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Send,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  BrowserGeminiLiveWebRtc,
  captureActiveVelaChartJpeg,
  captureSingleVideoFrameJpeg,
  encodeBlobToPcm16kWavBase64,
} from "../liveWebRtc";
import type { LiveSessionStatusView } from "../types";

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

interface ChatMsg {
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

interface AiCommandDrawerProps {
  open: boolean;
  activeSymbol: string;
  liveStatus?: LiveSessionStatusView | null;
  onClose: () => void;
  onAfterAction: () => Promise<void>;
}

export function AiCommandDrawer({ open, activeSymbol, liveStatus: propLiveStatus, onClose, onAfterAction }: AiCommandDrawerProps) {
  const { lang, t } = useI18n();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [liveStatus, setLiveStatus] = useState<LiveSessionStatusView | null>(propLiveStatus ?? null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  // Multimodal attachments (Image / Vela Chart / Audio / Video Frame)
  const [attachedImage, setAttachedImage] = useState<{ dataB64: string; mimeType: string; previewUrl: string; label?: string } | null>(null);
  const [attachedVideo, setAttachedVideo] = useState<{ dataB64: string; previewUrl: string } | null>(null);
  const [attachedAudioB64, setAttachedAudioB64] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [includeAudioOutput, setIncludeAudioOutput] = useState(true);
  const [immediateBargeIn, setImmediateBargeIn] = useState(false);

  // Direct Browser WebRTC Live Voice + Chart Call state
  const [webrtcState, setWebrtcState] = useState<"disconnected" | "connecting" | "connected" | "error">("disconnected");
  const [webrtcDetail, setWebrtcDetail] = useState<string>("");
  const [webrtcMicMuted, setWebrtcMicMuted] = useState(false);
  const [webrtcNotice, setWebrtcNotice] = useState<string>("");
  const [lastAutoPlayId, setLastAutoPlayId] = useState<string | null>(null);
  const webrtcRef = useRef<BrowserGeminiLiveWebRtc | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const suggestions = [t("ai.sug1"), t("ai.sug2"), t("ai.sug3"), t("ai.sug4"), t("ai.sug5")];

  useEffect(() => {
    if (propLiveStatus) setLiveStatus(propLiveStatus);
  }, [propLiveStatus]);

  useEffect(() => {
    if (!open) return;
    void api.getAgentsState().then((res) => {
      const chat = (res as { chat?: ChatMsg[] }).chat;
      const ls = (res as { liveStatus?: LiveSessionStatusView }).liveStatus;
      if (Array.isArray(chat)) setMessages(chat);
      if (ls) setLiveStatus(ls);
    });
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      webrtcRef.current?.disconnect();
    };
  }, []);

  if (!open) return null;

  const handleToggleWebRtcCall = async () => {
    if (webrtcState === "connected" || webrtcState === "connecting") {
      webrtcRef.current?.disconnect();
      webrtcRef.current = null;
      setWebrtcState("disconnected");
      setWebrtcDetail("");
      setWebrtcMicMuted(false);
      setWebrtcNotice("");
      return;
    }

    setWebrtcNotice("");
    const client = new BrowserGeminiLiveWebRtc({
      onStateChange: (st, detail) => {
        setWebrtcState(st);
        if (detail) setWebrtcDetail(detail);
        if (st === "disconnected") setWebrtcMicMuted(false);
      },
      onNotice: (notice) => {
        setWebrtcNotice(notice);
      },
      onTranscript: (entry) => {
        setMessages((prev) => {
          const msgId = `rtc-${entry.id}`;
          const existing = prev.find((m) => m.id === msgId);
          const role = entry.source === "user" ? "user" : "assistant";
          if (existing) {
            return prev.map((m) => (m.id === msgId ? { ...m, content: entry.text } : m));
          }
          return [
            ...prev,
            {
              id: msgId,
              role,
              content: entry.text,
              createdAt: new Date().toISOString(),
              providerUsed: role === "assistant" ? "gemini-live-webrtc" : undefined,
              modelUsed: role === "assistant" ? "gemini-live-1 (WebRTC)" : undefined,
            },
          ];
        });
      },
      onToolCall: (tc) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `rtctool-${Date.now()}-${tc.name}`,
            role: "assistant",
            content: `Executed live tool \`${tc.name}\` (${tc.durationMs}ms)`,
            createdAt: new Date().toISOString(),
            providerUsed: "gemini-live-webrtc",
            modelUsed: "function_call",
            toolCalls: [tc],
          },
        ]);
      },
    });
    webrtcRef.current = client;
    try {
      // Audio-only by default (saves ~15,480 TPM/min on 65K TPM Free Tier; user can click Snap Chart anytime!)
      await client.connect({ lang, includeChartVideo: false });
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: `rtc-err-${Date.now()}`,
          role: "assistant",
          content: `Live WebRTC Call unavailable: ${e instanceof Error ? e.message : String(e)}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  };

  const handleSnapChart = () => {
    const snap = captureActiveVelaChartJpeg();
    if (!snap) return;
    if (webrtcState === "connected" && webrtcRef.current) {
      webrtcRef.current.sendVideoFrameJpeg(snap.dataB64);
    }
    setAttachedImage({ ...snap, label: "vela-chart" });
  };

  const handleImageFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const dataB64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
      setAttachedImage({ dataB64, mimeType: file.type || "image/jpeg", previewUrl: dataUrl, label: file.name });
    };
    reader.readAsDataURL(file);
  };

  const handleSnapVideoFrame = async () => {
    try {
      const frame = await captureSingleVideoFrameJpeg();
      if (webrtcState === "connected" && webrtcRef.current) {
        webrtcRef.current.sendVideoFrameJpeg(frame.dataB64);
      }
      setAttachedVideo(frame);
    } catch {
      // user cancelled screen/camera picker
    }
  };

  const handleToggleMicRecord = async () => {
    if (recording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(recChunksRef.current, { type: rec.mimeType || "audio/webm" });
        try {
          const wavB64 = await encodeBlobToPcm16kWavBase64(blob);
          setAttachedAudioB64(wavB64);
        } catch {
          // ignore decode error on tiny clip
        }
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setRecording(false);
    }
  };

  const handleSend = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    const hasMedia = Boolean(attachedImage || attachedVideo || attachedAudioB64);
    if ((!text && !hasMedia) || sending) return;

    // If a direct Browser WebRTC call is active and sending text, send straight over DataChannel!
    if (webrtcState === "connected" && webrtcRef.current && text && !attachedAudioB64) {
      if (attachedImage) webrtcRef.current.sendVideoFrameJpeg(attachedImage.dataB64);
      if (attachedVideo) webrtcRef.current.sendVideoFrameJpeg(attachedVideo.dataB64);
      webrtcRef.current.sendText(text, immediateBargeIn ? "immediate" : "queue");
      setMessages((prev) => [
        ...prev,
        { id: `local-${Date.now()}`, role: "user", content: text, createdAt: new Date().toISOString() },
      ]);
      setInput("");
      setAttachedImage(null);
      setAttachedVideo(null);
      return;
    }

    const imgToSend = attachedImage;
    const vidToSend = attachedVideo;
    const audToSend = attachedAudioB64;

    setInput("");
    setAttachedImage(null);
    setAttachedVideo(null);
    setAttachedAudioB64(null);
    setSending(true);

    const localBadges: Array<"image" | "audio" | "video" | "chart"> = [];
    if (imgToSend) localBadges.push(imgToSend.label === "vela-chart" ? "chart" : "image");
    if (audToSend) localBadges.push("audio");
    if (vidToSend) localBadges.push("video");

    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        role: "user",
        content: text || `[${localBadges.join(" + ")}]`,
        attachments: localBadges,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const res = await api.chatAgent(text, lang, {
        ...(imgToSend ? { images: [{ dataB64: imgToSend.dataB64, mimeType: imgToSend.mimeType, label: imgToSend.label }] } : {}),
        ...(audToSend ? { audioBase64: audToSend, audioMimeType: "audio/wav" } : {}),
        ...(vidToSend ? { videoFrameBase64: vidToSend.dataB64 } : {}),
        mode: immediateBargeIn ? "immediate" : "queue",
        includeAudioOutput,
      });
      if (Array.isArray(res.chat)) {
        const list = res.chat as ChatMsg[];
        setMessages(list);
        const latestAssistant = [...list].reverse().find((m) => m.role === "assistant" && m.audioWavBase64);
        if (latestAssistant) setLastAutoPlayId(latestAssistant.id);
      }
      if (res.liveStatus) {
        setLiveStatus(res.liveStatus);
      }
      await onAfterAction();
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Error: ${e instanceof Error ? e.message : String(e)}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const tpmUsed = liveStatus?.tpm?.usedTpm ?? 0;
  const tpmLimit = liveStatus?.tpm?.limitTpm ?? 65000;
  const tpmPct = liveStatus?.tpm?.utilizationPct ?? 0;

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-[450px] max-w-full flex-col border-l border-slate-800 bg-[#0b0f18]/98 shadow-2xl shadow-black/80 backdrop-blur">
      {/* Header */}
      <div className="border-b border-slate-800 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-white">{t("ai.title")}</div>
              <div className="font-mono text-[10px] text-emerald-400">
                {liveStatus?.model ?? "gemini-live-1"} • {activeSymbol}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {webrtcState === "connected" && (
              <button
                title={webrtcMicMuted ? "Unmute Mic" : "Mute Mic (prevents speaker echo barge-in)"}
                onClick={() => {
                  const next = !webrtcMicMuted;
                  webrtcRef.current?.setMicMuted(next);
                  setWebrtcMicMuted(next);
                }}
                className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] font-semibold transition ${
                  webrtcMicMuted
                    ? "bg-amber-500/25 text-amber-300 ring-1 ring-amber-500/50"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {webrtcMicMuted ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
              </button>
            )}
            <button
              title={webrtcState === "connected" ? t("ai.voiceCallStop") : t("ai.voiceCallStart")}
              onClick={() => void handleToggleWebRtcCall()}
              className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] font-semibold transition ${
                webrtcState === "connected"
                  ? "bg-rose-500 text-white hover:bg-rose-400"
                  : webrtcState === "connecting"
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
              }`}
            >
              {webrtcState === "connected" ? <PhoneOff className="h-3 w-3" /> : <PhoneCall className="h-3 w-3" />}
              {webrtcState === "connected" ? t("ai.voiceCallStop") : t("ai.voiceCallStart")}
            </button>
            <button
              title={t("ai.clearChat")}
              onClick={async () => {
                await api.clearAgentChat();
                setMessages([]);
              }}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button onClick={onClose} className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Compact 65K TPM & WebRTC Live Status Strip */}
        <div className="mt-2 flex items-center justify-between gap-2 rounded bg-[#080b12] px-2.5 py-1 font-mono text-[10px]">
          <span className="text-slate-400">
            Free Tier:{" "}
            <strong className={tpmPct >= 90 ? "text-rose-400" : tpmPct >= 75 ? "text-amber-300" : "text-emerald-300"}>
              {(tpmUsed / 1000).toFixed(1)}K / {(tpmLimit / 1000).toFixed(0)}K TPM
            </strong>{" "}
            ({tpmPct}%)
          </span>
          <span className="truncate text-cyan-400">
            {webrtcNotice
              ? webrtcNotice
              : webrtcState === "connected"
                ? `LIVE WEBRTC: ${webrtcDetail || "Audio"}`
                : t("ai.subtitle")}
          </span>
        </div>
      </div>

      {/* Messages */}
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
                  onClick={() => void handleSend(s)}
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

      {/* Multimodal Attachment Preview Strip */}
      {(attachedImage || attachedVideo || attachedAudioB64) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 bg-[#090d16] px-3 py-2 text-[10px]">
          {attachedImage && (
            <div className="relative flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/30 p-1 pr-2">
              <img src={attachedImage.previewUrl} alt="chart" className="h-8 w-12 rounded object-cover" />
              <span className="font-mono text-emerald-300">{attachedImage.label === "vela-chart" ? "Vela Chart" : "Image"}</span>
              <button onClick={() => setAttachedImage(null)} className="text-slate-400 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
          {attachedVideo && (
            <div className="relative flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-950/30 p-1 pr-2">
              <img src={attachedVideo.previewUrl} alt="video" className="h-8 w-12 rounded object-cover" />
              <span className="font-mono text-cyan-300">Video Frame</span>
              <button onClick={() => setAttachedVideo(null)} className="text-slate-400 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
          {attachedAudioB64 && (
            <div className="flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 font-mono text-amber-300">
              <Mic className="h-3 w-3" />
              <span>16kHz PCM Audio</span>
              <button onClick={() => setAttachedAudioB64(null)} className="text-slate-400 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Multimodal Toolbar + Text Input */}
      <div className="border-t border-slate-800 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px]">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={handleSnapChart}
              className="flex items-center gap-1 rounded border border-slate-700 bg-[#090d16] px-2 py-1 text-emerald-300 hover:border-emerald-500/50"
            >
              <Camera className="h-3 w-3" /> {t("ai.snapChart")}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 rounded border border-slate-700 bg-[#090d16] px-2 py-1 text-slate-300 hover:border-slate-500"
            >
              <ImagePlus className="h-3 w-3" /> {t("ai.attachImg")}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleImageFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => void handleToggleMicRecord()}
              className={`flex items-center gap-1 rounded border px-2 py-1 ${
                recording
                  ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-300"
                  : "border-slate-700 bg-[#090d16] text-slate-300 hover:border-amber-500/50"
              }`}
            >
              {recording ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
              {recording ? t("ai.stopRec") : t("ai.recVoice")}
            </button>
            <button
              type="button"
              onClick={() => void handleSnapVideoFrame()}
              className="flex items-center gap-1 rounded border border-slate-700 bg-[#090d16] px-2 py-1 text-cyan-300 hover:border-cyan-500/50"
            >
              <Video className="h-3 w-3" /> {t("ai.snapVideo")}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              title={t("ai.bargeIn")}
              onClick={() => setImmediateBargeIn((v) => !v)}
              className={`rounded px-1.5 py-1 ${
                immediateBargeIn ? "bg-amber-500/25 text-amber-300" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <Zap className="h-3 w-3" />
            </button>
            <button
              type="button"
              title={includeAudioOutput ? t("ai.audioReplyOn") : t("ai.audioReplyOff")}
              onClick={() => setIncludeAudioOutput((v) => !v)}
              className={`flex items-center gap-1 rounded px-1.5 py-1 ${
                includeAudioOutput ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-500"
              }`}
            >
              {includeAudioOutput ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-md border border-slate-700 bg-[#080b12] px-2.5 py-1.5 focus-within:border-emerald-500">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={`${t("ai.placeholder")} ${activeSymbol}...`}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            disabled={sending || (!input.trim() && !attachedImage && !attachedVideo && !attachedAudioB64)}
            onClick={() => void handleSend()}
            className="rounded bg-emerald-500 p-1.5 text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
