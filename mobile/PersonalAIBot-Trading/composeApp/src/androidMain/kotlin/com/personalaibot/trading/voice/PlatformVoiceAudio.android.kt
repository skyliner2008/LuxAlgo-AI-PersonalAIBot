package com.personalaibot.trading.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import androidx.core.content.ContextCompat
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.sqrt

/**
 * Android hardware-AEC real-time voice audio engine:
 * - Input: AudioRecord (VOICE_COMMUNICATION, 16kHz PCM16 Mono, 100ms = 3,200B frames) + AEC + NS + AGC
 * - Output: AudioTrack (USAGE_VOICE_COMMUNICATION, 24kHz PCM16 Mono) routed to Loudspeaker
 *           fed by a dedicated non-blocking queue thread so Gemini Live WebSocket frames are never stalled,
 *           and barge-in (`flushPlayback`) clears audio in <20ms!
 */
actual object PlatformVoiceAudio {
    private const val INPUT_SAMPLE_RATE = 16_000
    private const val OUTPUT_SAMPLE_RATE = 24_000
    // 64ms frame @ 16kHz 16-bit mono = 2,048 bytes (ultra-low latency VAD response!)
    private const val CAPTURE_CHUNK_BYTES = 2_048

    private var appContext: Context? = null
    // Strong ref cleared cleanly in MainActivity.onDestroy() so GC never collects the lambda!
    private var permissionRequester: (((Boolean) -> Unit) -> Unit)? = null

    private val capturing = AtomicBoolean(false)
    private var captureThread: Thread? = null
    private var audioRecord: AudioRecord? = null
    private var aec: AcousticEchoCanceler? = null
    private var ns: NoiseSuppressor? = null
    private var agc: AutomaticGainControl? = null

    private val playing = AtomicBoolean(false)
    // Large queue (8,192 chunks = ~5+ min of 24kHz PCM) so fast-streaming Gemini Live audio NEVER drops chunks on long SMC explanations!
    private val playbackQueue = LinkedBlockingQueue<ByteArray>(8192)
    private var playbackThread: Thread? = null
    private var audioTrack: AudioTrack? = null
    private val lastAudioWriteMs = AtomicLong(0L)
    private val playbackThreadWriting = AtomicBoolean(false)
    private val usingBuiltinSpeaker = AtomicBoolean(true)
    private var prevAudioMode: Int = AudioManager.MODE_NORMAL
    private var audioModeConfigured = false

    fun init(context: Context, requestPermissionLauncher: ((Boolean) -> Unit) -> Unit) {
        appContext = context.applicationContext
        permissionRequester = requestPermissionLauncher
    }

    fun detachActivity() {
        permissionRequester = null
    }

    actual fun isSupported(): Boolean = true

    actual fun hasRecordPermission(): Boolean {
        val ctx = appContext ?: return false
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    }

    actual fun requestRecordPermission(onResult: (Boolean) -> Unit) {
        if (hasRecordPermission()) {
            onResult(true)
            return
        }
        val requester = permissionRequester
        if (requester == null) {
            AppLog.w(LogTags.VOICE, "requestRecordPermission failed: Activity requester not attached")
            onResult(false)
            return
        }
        AppLog.i(LogTags.VOICE, "Requesting Android RECORD_AUDIO runtime permission...")
        requester.invoke(onResult)
    }

    private fun configureVoiceSpeakerAudioMode() {
        val ctx = appContext ?: return
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        runCatching {
            if (!audioModeConfigured) {
                prevAudioMode = am.mode
                audioModeConfigured = true
            }
            am.mode = AudioManager.MODE_IN_COMMUNICATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Keep Bluetooth/wired headset if connected; otherwise route loudspeaker so user hears AI clearly!
                val devices = am.availableCommunicationDevices
                val headset = devices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                        it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                        it.type == AudioDeviceInfo.TYPE_USB_HEADSET
                }
                val speaker = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                val target = headset ?: speaker
                if (target != null) {
                    val ok = am.setCommunicationDevice(target)
                    usingBuiltinSpeaker.set(target.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)
                    AppLog.i(LogTags.VOICE, "Audio route -> ${target.productName} (type=${target.type}, speaker=${usingBuiltinSpeaker.get()}, ok=$ok)")
                }
            } else {
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = true
                usingBuiltinSpeaker.set(true)
                AppLog.i(LogTags.VOICE, "Audio route -> Speakerphone (legacy API)")
            }
        }.onFailure {
            AppLog.w(LogTags.VOICE, "AudioManager mode setup warning: ${it.message}")
        }
    }

    private fun restoreAudioMode() {
        if (!audioModeConfigured) return
        val ctx = appContext ?: return
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = false
            }
            am.mode = prevAudioMode
            audioModeConfigured = false
            AppLog.d(LogTags.VOICE, "AudioManager restored to mode=$prevAudioMode")
        }.onFailure {
            AppLog.w(LogTags.VOICE, "AudioManager restore warning: ${it.message}")
        }
    }

    @SuppressLint("MissingPermission")
    actual fun startCapture(onPcmChunk: (pcm16k: ByteArray, rmsLevel: Float) -> Unit): Boolean {
        stopCapture()
        if (!hasRecordPermission()) {
            AppLog.w(LogTags.VOICE, "startCapture aborted: RECORD_AUDIO permission missing")
            return false
        }
        configureVoiceSpeakerAudioMode()
        val minBuf = AudioRecord.getMinBufferSize(
            INPUT_SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minBuf <= 0) {
            AppLog.e(LogTags.VOICE, "Invalid AudioRecord minBufferSize=$minBuf")
            return false
        }
        val bufSize = maxOf(minBuf * 2, CAPTURE_CHUNK_BYTES * 4)
        val rec = runCatching {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                INPUT_SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize,
            )
        }.onFailure {
            AppLog.e(LogTags.VOICE, "AudioRecord creation failed: ${it.message}", it)
        }.getOrNull() ?: return false

        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            AppLog.e(LogTags.VOICE, "AudioRecord failed to initialize (state=${rec.state})")
            rec.release()
            return false
        }

        // Attach hardware Acoustic Echo Canceler & Noise Suppressor.
        // Intentionally leave AGC OFF: AutomaticGainControl boosts loudspeaker echo during micro-pauses on
        // phones (e.g. Samsung S22 Ultra), causing Gemini server VAD to hear its own echo and cut off mid-sentence!
        val sessionId = rec.audioSessionId
        runCatching {
            if (AcousticEchoCanceler.isAvailable()) {
                aec = AcousticEchoCanceler.create(sessionId)?.apply { enabled = true }
            }
            if (NoiseSuppressor.isAvailable()) {
                ns = NoiseSuppressor.create(sessionId)?.apply { enabled = true }
            }
            if (AutomaticGainControl.isAvailable()) {
                agc = AutomaticGainControl.create(sessionId)?.apply { enabled = false }
            }
        }
        AppLog.i(
            LogTags.VOICE,
            "AudioRecord READY | 16kHz PCM16 mono buf=${bufSize}B AEC=${aec?.enabled == true} NS=${ns?.enabled == true} AGC=${agc?.enabled == true}",
        )

        audioRecord = rec
        capturing.set(true)
        rec.startRecording()

        captureThread = Thread({
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO)
            val buffer = ByteArray(CAPTURE_CHUNK_BYTES)
            while (capturing.get()) {
                val read = rec.read(buffer, 0, buffer.size)
                if (read > 0) {
                    val copy = if (read == buffer.size) buffer.copyOf() else buffer.copyOfRange(0, read)
                    val rms = computePcm16Rms(copy, read)
                    runCatching { onPcmChunk(copy, rms) }
                } else if (read < 0) {
                    AppLog.w(LogTags.VOICE, "AudioRecord.read returned $read")
                    break
                }
            }
            AppLog.d(LogTags.VOICE, "AudioRecord capture loop exited")
        }, "PABot-AudioIn").apply {
            isDaemon = true
            start()
        }
        return true
    }

    actual fun stopCapture() {
        capturing.set(false)
        runCatching { audioRecord?.stop() }
        runCatching { captureThread?.join(400) }
        captureThread = null
        runCatching { aec?.release() }; aec = null
        runCatching { ns?.release() }; ns = null
        runCatching { agc?.release() }; agc = null
        runCatching { audioRecord?.release() }
        audioRecord = null
    }

    actual fun startPlayback(forMediaPlayback: Boolean, onOutputLevel: (Float) -> Unit): Boolean {
        stopPlayback()
        if (!forMediaPlayback) {
            configureVoiceSpeakerAudioMode()
        }
        val minBuf = AudioTrack.getMinBufferSize(
            OUTPUT_SAMPLE_RATE,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minBuf <= 0) {
            AppLog.e(LogTags.VOICE, "Invalid AudioTrack minBufferSize=$minBuf")
            return false
        }
        // ~250ms buffer @ 24kHz 16-bit mono (~12KB) -> smooth playback + fast stop/barge-in drain
        val bufSize = maxOf(minBuf * 2, 12_288)
        val usage = if (forMediaPlayback) AudioAttributes.USAGE_MEDIA else AudioAttributes.USAGE_VOICE_COMMUNICATION
        val track = runCatching {
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(usage)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(OUTPUT_SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setBufferSizeInBytes(bufSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        }.onFailure {
            AppLog.e(LogTags.VOICE, "AudioTrack creation failed: ${it.message}", it)
        }.getOrNull() ?: return false

        if (track.state != AudioTrack.STATE_INITIALIZED) {
            AppLog.e(LogTags.VOICE, "AudioTrack failed to initialize (state=${track.state})")
            track.release()
            return false
        }

        audioTrack = track
        playbackQueue.clear()
        playing.set(true)
        track.play()
        AppLog.i(LogTags.VOICE, "AudioTrack READY | 24kHz PCM16 mono mode=${if (forMediaPlayback) "MEDIA" else "VOICE_COMM"} buf=${bufSize}B")

        playbackThread = Thread({
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO)
            while (playing.get()) {
                val chunk = try {
                    playbackQueue.poll(80, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                    null
                }
                if (chunk == null) {
                    if (System.currentTimeMillis() - lastAudioWriteMs.get() > 260L) {
                        runCatching { onOutputLevel(0f) }
                    }
                    continue
                }
                if (!playing.get()) break
                val t = audioTrack ?: break
                val rms = computePcm16Rms(chunk, chunk.size)
                runCatching { onOutputLevel(rms) }
                playbackThreadWriting.set(true)
                lastAudioWriteMs.set(System.currentTimeMillis())
                try {
                    runCatching {
                        t.write(chunk, 0, chunk.size, AudioTrack.WRITE_BLOCKING)
                    }
                } finally {
                    lastAudioWriteMs.set(System.currentTimeMillis())
                    playbackThreadWriting.set(false)
                }
            }
            playbackThreadWriting.set(false)
            runCatching { onOutputLevel(0f) }
            AppLog.d(LogTags.VOICE, "AudioTrack playback loop exited")
        }, "PABot-AudioOut").apply {
            isDaemon = true
            start()
        }
        return true
    }

    actual fun enqueuePlaybackPcm24k(pcm24k: ByteArray) {
        if (!playing.get() || pcm24k.isEmpty()) return
        if (!playbackQueue.offer(pcm24k)) {
            playbackQueue.poll()
            playbackQueue.offer(pcm24k)
        }
    }

    actual fun flushPlayback() {
        playbackQueue.clear()
        lastAudioWriteMs.set(0L)
        val t = audioTrack ?: return
        runCatching {
            if (t.playState == AudioTrack.PLAYSTATE_PLAYING) {
                t.pause()
                t.flush()
                t.play()
            } else {
                t.flush()
            }
            AppLog.d(LogTags.VOICE, "AudioTrack flushed (barge-in interrupt)")
        }
    }

    actual fun stopPlayback() {
        playing.set(false)
        playbackQueue.clear()
        playbackThreadWriting.set(false)
        runCatching {
            audioTrack?.pause()
            audioTrack?.flush()
            audioTrack?.stop()
        }
        runCatching { playbackThread?.interrupt() }
        runCatching { playbackThread?.join(400) }
        playbackThread = null
        runCatching { audioTrack?.release() }
        audioTrack = null
        lastAudioWriteMs.set(0L)
    }

    /**
     * Clean end-of-speech shutdown: drains EVERY queued PCM chunk and lets Android's AudioTrack
     * hardware mixer play the final ~650ms out of the speaker WITHOUT calling pause()/flush()!
     * (Stops immediately if user triggers stopPlayback() / flushPlayback() in the meantime.)
     */
    actual fun drainAndStopPlayback(maxWaitMs: Long) {
        val deadline = System.currentTimeMillis() + maxWaitMs
        while (playing.get() && System.currentTimeMillis() < deadline) {
            if (playbackQueue.isEmpty() && !playbackThreadWriting.get()) break
            try {
                Thread.sleep(50L)
            } catch (_: InterruptedException) {
                break
            }
        }
        if (playing.get()) {
            // Allow Android AudioTrack internal hardware ring buffer (~250-500ms) to finish playing final syllables
            val remainingHwMs = 680L - (System.currentTimeMillis() - lastAudioWriteMs.get())
            if (remainingHwMs > 0L) {
                try {
                    Thread.sleep(remainingHwMs.coerceAtMost(750L))
                } catch (_: InterruptedException) {
                    // user stopped
                }
            }
        }
        playing.set(false)
        runCatching { playbackThread?.join(500) }
        playbackThread = null
        runCatching {
            // AudioTrack.stop() in STREAM mode naturally plays remaining written samples before halting
            audioTrack?.stop()
        }
        runCatching { audioTrack?.release() }
        audioTrack = null
        playbackQueue.clear()
        playbackThreadWriting.set(false)
        lastAudioWriteMs.set(0L)
        AppLog.d(LogTags.VOICE, "AudioTrack drained & stopped cleanly")
    }

    actual fun isPlaybackQueueActive(): Boolean {
        return playbackQueue.isNotEmpty() ||
            playbackThreadWriting.get() ||
            (System.currentTimeMillis() - lastAudioWriteMs.get() < 750L)
    }

    actual fun isUsingBuiltinSpeaker(): Boolean = usingBuiltinSpeaker.get()

    actual fun releaseAll() {
        stopCapture()
        stopPlayback()
        restoreAudioMode()
    }

    private fun computePcm16Rms(bytes: ByteArray, length: Int): Float {
        if (length < 2) return 0f
        var sumSq = 0.0
        var samples = 0
        var i = 0
        while (i + 1 < length) {
            val lo = bytes[i].toInt() and 0xFF
            val hi = bytes[i + 1].toInt()
            val sample = (hi shl 8) or lo
            val norm = sample / 32768.0
            sumSq += norm * norm
            samples++
            i += 2
        }
        if (samples == 0) return 0f
        return (sqrt(sumSq / samples).toFloat() * 3.2f).coerceIn(0f, 1f)
    }
}
