package com.personalaibot.trading.voice

actual object PlatformVoiceAudio {
    actual fun isSupported(): Boolean = false
    actual fun hasRecordPermission(): Boolean = false
    actual fun requestRecordPermission(onResult: (Boolean) -> Unit) = onResult(false)
    actual fun startCapture(onPcmChunk: (pcm16k: ByteArray, rmsLevel: Float) -> Unit): Boolean = false
    actual fun stopCapture() {}
    actual fun startPlayback(forMediaPlayback: Boolean, onOutputLevel: (Float) -> Unit): Boolean = false
    actual fun enqueuePlaybackPcm24k(pcm24k: ByteArray) {}
    actual fun flushPlayback() {}
    actual fun stopPlayback() {}
    actual fun drainAndStopPlayback(maxWaitMs: Long) {}
    actual fun isPlaybackQueueActive(): Boolean = false
    actual fun isUsingBuiltinSpeaker(): Boolean = false
    actual fun releaseAll() {}
}
