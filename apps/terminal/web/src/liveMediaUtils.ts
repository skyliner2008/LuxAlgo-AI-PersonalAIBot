/**
 * Media capture, PCM-16k WAV encoding, and DataChannel compaction helpers
 * extracted from `liveWebRtc.ts` (Wave 92, Cycle 523 modular headroom refactor).
 */

/**
 * Compact tool results before returning them over WebRTC `"events"` DataChannel:
 *  - SCTP DataChannel has a hard 64 KiB frame limit (oversized `pine_run_strategy` / `market_get_bars`
 *    payloads can drop the DataChannel or exhaust the 65,000 TPM Free-Tier budget mid-speech!).
 */
export function compactToolResultForLiveDataChannel(data: unknown, maxChars = 2800): unknown {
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
