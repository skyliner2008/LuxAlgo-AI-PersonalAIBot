import { api } from "./api";

export interface LiveWebRtcCallbacks {
  onStateChange: (state: "connecting" | "connected" | "disconnected" | "error", detail?: string) => void;
  onTranscript: (entry: { id: string; source: "user" | "model"; text: string; final: boolean }) => void;
  onToolCall: (entry: { id: string; name: string; ok: boolean; durationMs: number; resultPreview: string }) => void;
  onUsage?: (totalTokens: number) => void;
  onNotice?: (notice: string) => void;
}

/**
 * Compact tool results before returning them over WebRTC `"events"` DataChannel:
 *  - SCTP DataChannel has a hard 64 KiB frame limit (oversized `pine_run_strategy` / `market_get_bars`
 *    payloads can drop the DataChannel or exhaust the 65,000 TPM Free-Tier budget mid-speech!).
 */
function compactToolResultForLiveDataChannel(data: unknown, maxChars = 2800): unknown {
  if (data === null || data === undefined) return { ok: true };
  try {
    if (typeof data === "object" && !Array.isArray(data)) {
      const src = data as Record<string, unknown>;
      const slim: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(src)) {
        if (k === "bars" && Array.isArray(v)) {
          slim.barsCount = v.length;
          slim.recentBars = v.slice(-8);
        } else if (k === "plots" && Array.isArray(v)) {
          slim.plots = v.map((p) => {
            if (!p || typeof p !== "object") return p;
            const po = p as Record<string, unknown>;
            const pts = Array.isArray(po.data) ? po.data : Array.isArray(po.values) ? po.values : null;
            return {
              title: po.title ?? po.name ?? "plot",
              lastValue: pts && pts.length > 0 ? pts[pts.length - 1] : null,
              pointsCount: pts ? pts.length : 0,
            };
          });
        } else if ((k === "boxes" || k === "lines" || k === "labels" || k === "tables") && Array.isArray(v)) {
          slim[`${k}Count`] = v.length;
          slim[k] = v.slice(-6);
        } else {
          slim[k] = v;
        }
      }
      const rawSlim = JSON.stringify(slim);
      if (rawSlim.length <= maxChars) return slim;
      return { truncated: true, preview: rawSlim.slice(0, maxChars) };
    }
    const raw = JSON.stringify(data);
    if (raw.length <= maxChars) return data;
    return { truncated: true, preview: raw.slice(0, maxChars) };
  } catch {
    return { preview: String(data).slice(0, maxChars) };
  }
}

/**
 * Direct Browser WebRTC Client for Gemini Live Interactions API (`v1beta`).
 *
 * Security & Protocol compliance:
 *  - Server mints interaction-scoped ephemeral token (`auth_tokens/...`) via POST /api/agents/live/token
 *    so GEMINI_API_KEY NEVER touches browser memory or network requests.
 *  - Negotiates SDP via POST https://generativelanguage.googleapis.com/v1beta/interactions/{id}:webrtc
 *    with `x-goog-api-key: auth_tokens/...` and `{ offer_sdp }`.
 *  - Streams browser microphone audio + optional 1 FPS Vela chart video track natively over WebRTC RTP,
 *    plays Gemini's live 24 kHz voice via <audio>, and handles all 26 LuxAlgo Function Calling tools
 *    over the `"events"` RTCDataChannel!
 */
export class BrowserGeminiLiveWebRtc {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private chartStream: MediaStream | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private interactionId: string | null = null;
  private authToken: string | null = null;
  private webrtcUrl: string | null = null;
  private micMuted = false;
  private callbacks: LiveWebRtcCallbacks;
  private transcripts = new Map<string, string>();
  private closed = false;
  private reconnecting = false;

  constructor(callbacks: LiveWebRtcCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(options: { lang?: "en" | "th"; includeChartVideo?: boolean; model?: string } = {}): Promise<void> {
    this.closed = false;
    this.callbacks.onStateChange("connecting");

    try {
      const tokenData = await api.mintLiveWebRtcToken({
        lang: options.lang ?? "en",
        ...(options.model ? { model: options.model } : {}),
      });
      if (!tokenData.ok || !tokenData.authToken || !tokenData.webrtcUrl) {
        throw new Error(tokenData.error || "Failed to mint Gemini Live ephemeral auth token.");
      }
      this.interactionId = tokenData.interactionId;
      this.authToken = tokenData.authToken;
      this.webrtcUrl = tokenData.webrtcUrl;
      this.micMuted = false;

      // Capture browser microphone with AEC/NS/AGC enabled
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      const pc = new RTCPeerConnection();
      this.pc = pc;

      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }

      // Optionally attach live 1 FPS Vela chart canvas video stream!
      if (options.includeChartVideo) {
        const canvas = findPrimaryChartCanvas();
        if (canvas && typeof canvas.captureStream === "function") {
          this.chartStream = canvas.captureStream(1);
          for (const vTrack of this.chartStream.getVideoTracks()) {
            pc.addTrack(vTrack, this.chartStream);
          }
        }
      }

      // Remote audio playback
      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      this.audioEl = audioEl;
      pc.ontrack = (ev) => {
        if (ev.streams[0]) {
          audioEl.srcObject = ev.streams[0];
          void audioEl.play().catch(() => {});
        }
      };

      // `"events"` DataChannel for transcripts, barge-in, usage & 26-tool Function Calling
      const dc = pc.createDataChannel("events", { ordered: true });
      this.dc = dc;

      dc.onopen = () => {
        if (!this.closed) {
          this.callbacks.onStateChange(
            "connected",
            `${tokenData.model} (${tokenData.voice} · ${tokenData.language})${tokenData.notice ? ` — ${tokenData.notice}` : ""}`,
          );
        }
      };
      dc.onmessage = (ev) => {
        void this.handleServerEvent(String(ev.data));
      };
      dc.onclose = () => {
        if (!this.closed) {
          this.callbacks.onStateChange("disconnected");
        }
      };
      dc.onerror = () => {
        if (!this.closed) {
          this.callbacks.onStateChange("error", "WebRTC DataChannel error");
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          if (!this.closed) this.callbacks.onStateChange("disconnected");
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // Wait briefly for ICE gathering (max 1.5s)
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === "complete") {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 1500);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === "complete") {
            clearTimeout(timer);
            resolve();
          }
        };
      });

      const localSdp = pc.localDescription?.sdp;
      if (!localSdp) throw new Error("Failed to build local WebRTC SDP offer.");

      const res = await fetch(tokenData.webrtcUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": tokenData.authToken,
        },
        body: JSON.stringify({ offer_sdp: localSdp }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini Live WebRTC HTTP ${res.status}: ${errText.slice(0, 260)}`);
      }

      const answer = (await res.json()) as { answer_sdp?: string };
      if (!answer.answer_sdp) {
        throw new Error("Gemini Live :webrtc returned no answer_sdp.");
      }

      await pc.setRemoteDescription({ type: "answer", sdp: answer.answer_sdp });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.disconnect();
      this.callbacks.onStateChange("error", msg);
      throw err;
    }
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  sendText(text: string, mode: "queue" | "immediate" = "queue"): void {
    if (!this.dc || this.dc.readyState !== "open") return;
    this.dc.send(
      JSON.stringify({
        event_type: "input",
        content: [{ type: "text", text }],
        mode,
      }),
    );
  }

  sendVideoFrameJpeg(base64Jpeg: string): void {
    if (!this.dc || this.dc.readyState !== "open") return;
    const clean = base64Jpeg.includes(",") ? base64Jpeg.slice(base64Jpeg.indexOf(",") + 1) : base64Jpeg;
    // Keep under 48 KiB SCTP DataChannel limit
    if (clean.length * 0.75 > 48_000) return;
    this.dc.send(
      JSON.stringify({
        event_type: "input.video.append",
        data: clean,
      }),
    );
  }

  private async handleServerEvent(raw: string): Promise<void> {
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = String(ev.event_type ?? "");

    if (type === "output.transcript.delta" || type === "output.transcript.stop") {
      const source = ev.source === "user" ? "user" : "model";
      const id = String(ev.transcript_id ?? `${source}-live`);
      const piece = typeof ev.text === "string" ? ev.text : "";
      const prev = this.transcripts.get(id) ?? "";
      const next = type === "output.transcript.delta" ? prev + piece : piece.length >= prev.length ? piece : prev;
      this.transcripts.set(id, next);
      if (next.trim()) {
        this.callbacks.onTranscript({ id, source, text: next, final: type === "output.transcript.stop" });
      }
    } else if (type === "interaction.status_update") {
      const usage = ev.usage as { total_tokens?: number } | undefined;
      if (usage?.total_tokens && this.callbacks.onUsage) {
        this.callbacks.onUsage(usage.total_tokens);
      }
      const st = String(ev.status ?? "");
      if (st === "failed" || st === "cancelled") {
        this.callbacks.onNotice?.(`Live session ${st}`);
      }
    } else if (type === "output.interrupted") {
      this.callbacks.onNotice?.("Barge-in detected (mic interrupted AI speech)");
    } else if (type === "interaction.requires_reconnection") {
      this.callbacks.onNotice?.("Server requested reconnection — refreshing WebRTC peer...");
      void this.reconnectSameInteraction();
    } else if (type === "function_call") {
      const callId = String(ev.call_id ?? ev.id ?? "");
      const name = String(ev.name ?? "");
      const args = (ev.arguments && typeof ev.arguments === "object" ? ev.arguments : {}) as Record<string, unknown>;
      try {
        const res = await api.execLiveTool(name, args);
        this.callbacks.onToolCall({
          id: callId || name,
          name,
          ok: res.ok,
          durationMs: res.trace?.durationMs ?? 0,
          resultPreview: res.trace?.resultPreview ?? "",
        });
        if (this.dc && this.dc.readyState === "open") {
          const compactResult = compactToolResultForLiveDataChannel(res.data ?? { ok: res.ok }, 2800);
          this.dc.send(
            JSON.stringify({
              event_type: "function_result",
              call_id: callId,
              name,
              is_error: !res.ok,
              result: compactResult,
            }),
          );
        }
      } catch (e) {
        if (this.dc && this.dc.readyState === "open") {
          this.dc.send(
            JSON.stringify({
              event_type: "function_result",
              call_id: callId,
              name,
              is_error: true,
              result: { error: e instanceof Error ? e.message : String(e) },
            }),
          );
        }
      }
    } else if (type === "error") {
      const errObj = ev.error as { code?: string; message?: string } | undefined;
      const msg = `${errObj?.code ?? "live_error"}: ${errObj?.message ?? "Live error"}`;
      this.callbacks.onNotice?.(msg);
      this.callbacks.onStateChange("error", msg);
    }
  }

  /** Reconnect WebRTC peer to the same interaction.id while preserving local mic/video tracks! */
  private async reconnectSameInteraction(): Promise<void> {
    if (this.closed || this.reconnecting || !this.authToken || !this.webrtcUrl) return;
    this.reconnecting = true;
    try {
      try {
        if (this.dc && this.dc.readyState === "open") {
          this.dc.send(JSON.stringify({ event_type: "interaction.disconnect" }));
        }
      } catch {
        // ignore
      }
      this.dc?.close();
      this.pc?.close();

      const pc = new RTCPeerConnection();
      this.pc = pc;
      if (this.localStream) {
        for (const track of this.localStream.getAudioTracks()) {
          pc.addTrack(track, this.localStream);
        }
      }
      if (this.chartStream) {
        for (const vTrack of this.chartStream.getVideoTracks()) {
          pc.addTrack(vTrack, this.chartStream);
        }
      }
      pc.ontrack = (ev) => {
        if (ev.streams[0] && this.audioEl) {
          this.audioEl.srcObject = ev.streams[0];
          void this.audioEl.play().catch(() => {});
        }
      };
      const dc = pc.createDataChannel("events", { ordered: true });
      this.dc = dc;
      dc.onmessage = (ev) => void this.handleServerEvent(String(ev.data));
      dc.onopen = () => {
        if (!this.closed) this.callbacks.onNotice?.("Reconnected cleanly to live session");
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === "complete") return resolve();
        const timer = setTimeout(resolve, 1500);
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === "complete") {
            clearTimeout(timer);
            resolve();
          }
        };
      });
      const localSdp = pc.localDescription?.sdp;
      if (!localSdp) throw new Error("Missing local SDP during reconnection");
      const res = await fetch(this.webrtcUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": this.authToken,
        },
        body: JSON.stringify({ offer_sdp: localSdp }),
      });
      if (!res.ok) throw new Error(`Reconnect HTTP ${res.status}`);
      const answer = (await res.json()) as { answer_sdp?: string };
      if (!answer.answer_sdp) throw new Error("Reconnect missing answer_sdp");
      await pc.setRemoteDescription({ type: "answer", sdp: answer.answer_sdp });
    } catch (err) {
      this.callbacks.onStateChange("error", `Reconnection failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.reconnecting = false;
    }
  }

  disconnect(): void {
    this.closed = true;
    try {
      if (this.dc && this.dc.readyState === "open") {
        this.dc.send(JSON.stringify({ event_type: "interaction.complete" }));
      }
    } catch {
      // ignore
    }
    this.dc?.close();
    this.dc = null;
    this.pc?.close();
    this.pc = null;
    // Stop all tracks completely (never just set track.enabled = false!)
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.chartStream?.getTracks().forEach((t) => t.stop());
    this.chartStream = null;
    if (this.audioEl) {
      this.audioEl.srcObject = null;
      this.audioEl = null;
    }
    this.interactionId = null;
    this.callbacks.onStateChange("disconnected");
  }

  getInteractionId(): string | null {
    return this.interactionId;
  }
}

/** Locate the largest visible <canvas> on screen (the live Vela WebGL2 chart). */
export function findPrimaryChartCanvas(): HTMLCanvasElement | null {
  const canvases = Array.from(document.querySelectorAll("canvas"));
  let best: HTMLCanvasElement | null = null;
  let bestArea = 0;
  for (const c of canvases) {
    const rect = c.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area > bestArea && rect.width >= 200 && rect.height >= 120) {
      bestArea = area;
      best = c;
    }
  }
  return best;
}

/** Capture the live Vela chart canvas as a compact JPEG (< 45 KiB) for multimodal Gemini Live analysis. */
export function captureActiveVelaChartJpeg(): { dataB64: string; mimeType: string; previewUrl: string } | null {
  const src = findPrimaryChartCanvas();
  if (!src) return null;
  try {
    const maxW = 768;
    const scale = src.width > maxW ? maxW / src.width : 1;
    const w = Math.max(160, Math.round(src.width * scale));
    const h = Math.max(90, Math.round(src.height * scale));
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#090b10";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    const dataUrl = off.toDataURL("image/jpeg", 0.72);
    const dataB64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    return { dataB64, mimeType: "image/jpeg", previewUrl: dataUrl };
  } catch {
    return null;
  }
}

/** Capture a single JPEG frame from the user's screen or camera for video-frame input to Gemini Live. */
export async function captureSingleVideoFrameJpeg(): Promise<{ dataB64: string; previewUrl: string }> {
  let stream: MediaStream | null = null;
  try {
    if (navigator.mediaDevices?.getDisplayMedia) {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: 640, height: 360 }, audio: false });
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false });
    }
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 150));

    const w = Math.min(640, video.videoWidth || 640);
    const h = Math.round(w * ((video.videoHeight || 360) / (video.videoWidth || 640)));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    const dataB64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    return { dataB64, previewUrl: dataUrl };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
}

/** Convert a recorded audio Blob into 16 kHz 16-bit LE mono PCM WAV base64 (native Gemini Live input format). */
export async function encodeBlobToPcm16kWavBase64(blob: Blob): Promise<string> {
  const arrayBuf = await blob.arrayBuffer();
  const audioCtx = new AudioContext();
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
    const targetRate = 16_000;
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * targetRate)), targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);

    const pcmBytes = samples.length * 2;
    const wav = new ArrayBuffer(44 + pcmBytes);
    const view = new DataView(wav);
    const writeStr = (off: number, str: string) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcmBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, pcmBytes, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    const bytes = new Uint8Array(wav);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  } finally {
    await audioCtx.close();
  }
}
