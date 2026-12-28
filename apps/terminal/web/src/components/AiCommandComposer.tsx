import type { RefObject } from "react";
import { Camera, ImagePlus, Mic, MicOff, Send, Video, Volume2, VolumeX, X, Zap } from "lucide-react";
import { useI18n } from "../i18n";

export interface AttachedImageState {
  dataB64: string;
  mimeType: string;
  previewUrl: string;
  label?: string;
}

export interface AttachedVideoState {
  dataB64: string;
  previewUrl: string;
}

export interface AiCommandComposerProps {
  activeSymbol: string;
  input: string;
  sending: boolean;
  recording: boolean;
  immediateBargeIn: boolean;
  includeAudioOutput: boolean;
  attachedImage: AttachedImageState | null;
  attachedVideo: AttachedVideoState | null;
  attachedAudioB64: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onSnapChart: () => void;
  onImageFile: (file: File | undefined) => void;
  onToggleMicRecord: () => void;
  onSnapVideoFrame: () => void;
  onToggleBargeIn: () => void;
  onToggleAudioOutput: () => void;
  onClearImage: () => void;
  onClearVideo: () => void;
  onClearAudio: () => void;
}

export function AiCommandComposer({
  activeSymbol,
  input,
  sending,
  recording,
  immediateBargeIn,
  includeAudioOutput,
  attachedImage,
  attachedVideo,
  attachedAudioB64,
  fileInputRef,
  onInputChange,
  onSend,
  onSnapChart,
  onImageFile,
  onToggleMicRecord,
  onSnapVideoFrame,
  onToggleBargeIn,
  onToggleAudioOutput,
  onClearImage,
  onClearVideo,
  onClearAudio,
}: AiCommandComposerProps) {
  const { t } = useI18n();
  return (
    <>
      {/* Multimodal Attachment Preview Strip */}
      {(attachedImage || attachedVideo || attachedAudioB64) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 bg-[#090d16] px-3 py-2 text-[10px]">
          {attachedImage && (
            <div className="relative flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/30 p-1 pr-2">
              <img src={attachedImage.previewUrl} alt="chart" className="h-8 w-12 rounded object-cover" />
              <span className="font-mono text-emerald-300">{attachedImage.label === "vela-chart" ? "Vela Chart" : "Image"}</span>
              <button onClick={onClearImage} className="text-slate-400 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
          {attachedVideo && (
            <div className="relative flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-950/30 p-1 pr-2">
              <img src={attachedVideo.previewUrl} alt="video" className="h-8 w-12 rounded object-cover" />
              <span className="font-mono text-cyan-300">Video Frame</span>
              <button onClick={onClearVideo} className="text-slate-400 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
          {attachedAudioB64 && (
            <div className="flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 font-mono text-amber-300">
              <Mic className="h-3 w-3" />
              <span>16kHz PCM Audio</span>
              <button onClick={onClearAudio} className="text-slate-400 hover:text-white">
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
              onClick={onSnapChart}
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
                onImageFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={onToggleMicRecord}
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
              onClick={onSnapVideoFrame}
              className="flex items-center gap-1 rounded border border-slate-700 bg-[#090d16] px-2 py-1 text-cyan-300 hover:border-cyan-500/50"
            >
              <Video className="h-3 w-3" /> {t("ai.snapVideo")}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              title={t("ai.bargeIn")}
              onClick={onToggleBargeIn}
              className={`rounded px-1.5 py-1 ${
                immediateBargeIn ? "bg-amber-500/25 text-amber-300" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <Zap className="h-3 w-3" />
            </button>
            <button
              type="button"
              title={includeAudioOutput ? t("ai.audioReplyOn") : t("ai.audioReplyOff")}
              onClick={onToggleAudioOutput}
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
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            placeholder={`${t("ai.placeholder")} ${activeSymbol}...`}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            disabled={sending || (!input.trim() && !attachedImage && !attachedVideo && !attachedAudioB64)}
            onClick={onSend}
            className="rounded bg-emerald-500 p-1.5 text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </>
  );
}
