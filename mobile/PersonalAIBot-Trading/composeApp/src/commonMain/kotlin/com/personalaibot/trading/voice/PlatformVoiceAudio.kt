package com.personalaibot.trading.voice

/**
 * Cross-platform real-time PCM16 voice I/O engine for Gemini Live bidirectional audio:
 * - Capture: 16 kHz, 16-bit signed LE mono PCM (with hardware AEC / Noise Suppressor)
 * - Playback: 24 kHz, 16-bit signed LE mono PCM (async queued so WebSocket never blocks, instant barge-in flush)
 */
expect object PlatformVoiceAudio {
    fun isSupported(): Boolean
    fun hasRecordPermission(): Boolean
    fun requestRecordPermission(onResult: (Boolean) -> Unit)

    fun startCapture(onPcmChunk: (pcm16k: ByteArray, rmsLevel: Float) -> Unit): Boolean
    fun stopCapture()

    fun startPlayback(forMediaPlayback: Boolean = false, onOutputLevel: (Float) -> Unit = {}): Boolean
    fun enqueuePlaybackPcm24k(pcm24k: ByteArray)
    fun flushPlayback()
    fun stopPlayback()
    fun drainAndStopPlayback(maxWaitMs: Long = 180_000L)

    fun isPlaybackQueueActive(): Boolean
    fun isUsingBuiltinSpeaker(): Boolean
    fun releaseAll()
}
