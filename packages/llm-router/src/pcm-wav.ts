/**
 * PCM / WAV Audio Helpers for Gemini Live API
 * - Gemini Live Input Audio:  16 kHz, 16-bit signed little-endian mono PCM (`audio/pcm;rate=16000`)
 * - Gemini Live Output Audio: 24 kHz, 16-bit signed little-endian mono PCM (`audio/pcm;rate=24000`)
 *
 * Follows gemini-live-api-dev Best Practice #8:
 *   Discard empty or <= 4-byte all-zero leading 24 kHz PCM chunks before wrapping/resampling.
 */

export function isLeadingZeroPcmChunk(buf: Buffer): boolean {
  if (buf.length === 0) return true;
  if (buf.length > 4) return false;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 0) return false;
  }
  return true;
}

/** Merge base64 24 kHz 16-bit LE mono PCM chunks and wrap them in a standard RIFF WAV container for browser playback. */
export function pcm24kChunksToWavBase64(chunksB64: string[]): string | undefined {
  const buffers: Buffer[] = [];
  let sawNonZero = false;
  for (const b64 of chunksB64) {
    if (!b64) continue;
    const buf = Buffer.from(b64, "base64");
    if (!sawNonZero && isLeadingZeroPcmChunk(buf)) {
      continue;
    }
    sawNonZero = true;
    buffers.push(buf);
  }
  if (buffers.length === 0) return undefined;

  const pcm = Buffer.concat(buffers);
  if (pcm.length === 0) return undefined;

  const sampleRate = 24_000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]).toString("base64");
}

/**
 * Extract raw 16-bit mono PCM bytes from either raw PCM base64 or a RIFF WAV base64 buffer.
 * If a WAV header is detected, strips the header to yield raw PCM for `input.audio.append` / `sendRealtimeInput`.
 */
export function extractRawPcm16kBase64(audioBase64: string): string {
  const clean = audioBase64.includes(",") ? audioBase64.slice(audioBase64.indexOf(",") + 1) : audioBase64;
  const buf = Buffer.from(clean, "base64");
  if (buf.length > 44 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE") {
    // Locate "data" subchunk
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const id = buf.toString("ascii", offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      if (id === "data") {
        const start = offset + 8;
        const end = Math.min(buf.length, start + size);
        return buf.subarray(start, end).toString("base64");
      }
      offset += 8 + size + (size % 2);
    }
    return buf.subarray(44).toString("base64");
  }
  return clean;
}

/** Generate a small 200 ms silent 16 kHz 16-bit LE mono PCM buffer (6,400 bytes) for Duplex 1 keepalive. */
export const ZERO_PCM_16K_200MS_B64 = Buffer.alloc(6400).toString("base64");
