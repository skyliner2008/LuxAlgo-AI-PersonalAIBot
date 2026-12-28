import { useEffect, useRef, useState } from "react";
import { Bot, Mic, MicOff, PhoneCall, PhoneOff, Trash2, X } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  BrowserGeminiLiveWebRtc,
  captureActiveVelaChartJpeg,
  captureSingleVideoFrameJpeg,
  encodeBlobToPcm16kWavBase64,
} from "../liveWebRtc";
import type { LiveSessionStatusView } from "../types";
import { AiCommandComposer, type AttachedImageState, type AttachedVideoState } from "./AiCommandComposer";
import { AiCommandMessageList, type ChatMsg } from "./AiCommandMessageList";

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
  const [attachedImage, setAttachedImage] = useState<AttachedImageState | null>(null);
  const [attachedVideo, setAttachedVideo] = useState<AttachedVideoState | null>(null);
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
      <AiCommandMessageList
        messages={messages}
        suggestions={suggestions}
        sending={sending}
        includeAudioOutput={includeAudioOutput}
        lastAutoPlayId={lastAutoPlayId}
        bottomRef={bottomRef}
        onSelectSuggestion={(s) => void handleSend(s)}
      />

      {/* Multimodal Attachment Preview Strip & Composer */}
      <AiCommandComposer
        activeSymbol={activeSymbol}
        input={input}
        sending={sending}
        recording={recording}
        immediateBargeIn={immediateBargeIn}
        includeAudioOutput={includeAudioOutput}
        attachedImage={attachedImage}
        attachedVideo={attachedVideo}
        attachedAudioB64={attachedAudioB64}
        fileInputRef={fileInputRef}
        onInputChange={setInput}
        onSend={() => void handleSend()}
        onSnapChart={handleSnapChart}
        onImageFile={handleImageFile}
        onToggleMicRecord={() => void handleToggleMicRecord()}
        onSnapVideoFrame={() => void handleSnapVideoFrame()}
        onToggleBargeIn={() => setImmediateBargeIn((v) => !v)}
        onToggleAudioOutput={() => setIncludeAudioOutput((v) => !v)}
        onClearImage={() => setAttachedImage(null)}
        onClearVideo={() => setAttachedVideo(null)}
        onClearAudio={() => setAttachedAudioB64(null)}
      />
    </div>
  );
}
