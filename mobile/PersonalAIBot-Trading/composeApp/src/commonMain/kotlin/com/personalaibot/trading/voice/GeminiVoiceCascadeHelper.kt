package com.personalaibot.trading.voice

import com.personalaibot.trading.i18n.AppLang

/**
 * Pure KMP state machine for Gemini Live audio-stream draining.
 * Prevents mid-sentence cutoff after `generationComplete=true` by continuing
 * to receive trailing PCM frames until `turnComplete=true` or drain timeout.
 */
data class AudioDrainState(
    val audioChunks: Int = 0,
    val generationCompleteSeen: Boolean = false,
    val turnCompleteSeen: Boolean = false,
    val stoppedByUser: Boolean = false,
) {
    fun onAudioChunk(): AudioDrainState = copy(audioChunks = audioChunks + 1)
    fun onGenerationComplete(): AudioDrainState = copy(generationCompleteSeen = true)
    fun onTurnComplete(): AudioDrainState = copy(turnCompleteSeen = true)
    fun onUserStop(): AudioDrainState = copy(stoppedByUser = true)

    fun receiveTimeoutMs(): Long = when {
        generationCompleteSeen && audioChunks > 0 -> 2_500L
        audioChunks > 0 -> 10_000L
        else -> 15_000L
    }

    fun shouldFinishLoop(): Boolean = stoppedByUser || (turnCompleteSeen && audioChunks > 0)

    fun shouldHardwareDrain(): Boolean = audioChunks > 0 && !stoppedByUser
}

/**
 * Pure KMP Free-Tier Live Voice cascade, cooldown recovery, audio-drain,
 * and 5-language error localization helper.
 */
object GeminiVoiceCascadeHelper {
    val LIVE_AUDIO_CASCADE: List<String> = listOf("gemini-4-live", "gemini-live-1")

    fun cooldownMsForError(errorMessage: String?): Long {
        val m = errorMessage?.lowercase().orEmpty()
        return when {
            m.contains("404") || m.contains("not found") || m.contains("not_found") -> 300_000L
            m.contains("429") || m.contains("quota") || m.contains("rate_limit") ||
                m.contains("resource_exhausted") || m.contains("too_many_requests") -> 60_000L
            m.contains("timed out") || m.contains("timeout") -> 45_000L
            m.contains("503") || m.contains("service_unavailable") ||
                m.contains("high demand") || m.contains("overloaded") -> 30_000L
            else -> 0L
        }
    }

    fun orderedCandidates(
        cascade: List<String> = LIVE_AUDIO_CASCADE,
        cooldownUntilByModel: Map<String, Long>,
        nowMs: Long,
    ): List<String> {
        if (cascade.isEmpty()) return emptyList()
        val ready = cascade.filter { (cooldownUntilByModel[it] ?: 0L) <= nowMs }
        if (ready.isNotEmpty()) {
            val cooling = cascade.filter { (cooldownUntilByModel[it] ?: 0L) > nowMs }
                .sortedBy { cooldownUntilByModel[it] ?: Long.MAX_VALUE }
            return ready + cooling
        }
        // All models cooling down -> try the one expiring soonest instead of deadlocking
        return cascade.sortedBy { cooldownUntilByModel[it] ?: Long.MAX_VALUE }
    }

    fun recordFailure(
        cooldownUntilByModel: Map<String, Long>,
        model: String,
        errorMessage: String?,
        nowMs: Long,
    ): Map<String, Long> {
        val ms = cooldownMsForError(errorMessage)
        if (ms <= 0L) return cooldownUntilByModel
        return cooldownUntilByModel + (model to (nowMs + ms))
    }

    fun recordSuccess(
        cooldownUntilByModel: Map<String, Long>,
        model: String,
    ): Map<String, Long> =
        if (model in cooldownUntilByModel) cooldownUntilByModel - model else cooldownUntilByModel

    fun isSilentTinyChunk(pcm: ByteArray): Boolean {
        if (pcm.isEmpty()) return true
        return pcm.size <= 4 && pcm.all { it == 0.toByte() }
    }

    fun noApiKeyMessage(lang: AppLang, isLiveCall: Boolean): String = when (lang) {
        AppLang.TH -> if (isLiveCall) {
            "กรุณาใส่ GEMINI_API_KEY ใน เมนู → การตั้งค่า ก่อนใช้งาน Live Voice"
        } else {
            "กรุณาใส่ GEMINI_API_KEY ใน เมนู → การตั้งค่า เพื่อใช้เสียงอ่านสรุป"
        }
        AppLang.ZH -> if (isLiveCall) {
            "请先在 菜单 → 设置 中填写 GEMINI_API_KEY 再使用实时语音"
        } else {
            "请在 菜单 → 设置 中填写 GEMINI_API_KEY 以启用语音播报"
        }
        AppLang.VI -> if (isLiveCall) {
            "Vui lòng nhập GEMINI_API_KEY trong Menu → Cài đặt trước khi dùng Live Voice"
        } else {
            "Đặt GEMINI_API_KEY trong Menu → Cài đặt để nghe tóm tắt giọng nói"
        }
        AppLang.ID -> if (isLiveCall) {
            "Harap isi GEMINI_API_KEY di Menu → Pengaturan sebelum memulai Live Voice"
        } else {
            "Atur GEMINI_API_KEY di Menu → Pengaturan untuk mendengarkan ringkasan suara"
        }
        AppLang.EN -> if (isLiveCall) {
            "Please set GEMINI_API_KEY in Menu → Settings before starting Live Voice"
        } else {
            "Set GEMINI_API_KEY in Menu → Settings to listen to voice summaries"
        }
    }

    fun micDeniedMessage(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ไม่ได้รับสิทธิ์ใช้งานไมโครโฟน กรุณาอนุญาตสิทธิ์ไมค์ในการตั้งค่าแอป"
        AppLang.ZH -> "未获得麦克风权限，请在应用设置中允许麦克风访问。"
        AppLang.VI -> "Chưa được cấp quyền micro. Vui lòng bật quyền ghi âm trong cài đặt ứng dụng."
        AppLang.ID -> "Izin mikrofon ditolak. Harap aktifkan izin RECORD_AUDIO di pengaturan."
        AppLang.EN -> "Microphone permission denied. Please grant RECORD_AUDIO permission."
    }

    fun speakerInitFailMessage(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ไม่สามารถเปิดลำโพงเพื่ออ่านเสียงได้"
        AppLang.ZH -> "无法初始化扬声器播放"
        AppLang.VI -> "Không thể khởi tạo loa phát âm thanh"
        AppLang.ID -> "Gagal menginisialisasi pemutaran speaker"
        AppLang.EN -> "Failed to initialize speaker playback"
    }

    private val REASON_HIDDEN_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")
    private val REASON_WS_RE = Regex("\\s+")

    private fun safeReasonSlice(reason: String, maxLen: Int): String {
        val cleaned = reason.replace(REASON_HIDDEN_RE, " ").replace(REASON_WS_RE, " ").trim()
        var end = minOf(cleaned.length, maxLen.coerceAtLeast(0))
        if (end in 1 until cleaned.length && cleaned[end - 1].isHighSurrogate()) {
            end -= 1
        }
        return cleaned.substring(0, end)
    }

    fun readAloudFailedMessage(lang: AppLang, reason: String): String {
        val short = safeReasonSlice(reason, 90)
        return when (lang) {
            AppLang.TH -> "อ่านสรุปด้วยเสียงไม่สำเร็จ: $short"
            AppLang.ZH -> "语音摘要播放失败: $short"
            AppLang.VI -> "Đọc tóm tắt thất bại: $short"
            AppLang.ID -> "Ringkasan suara gagal: $short"
            AppLang.EN -> "Voice summary failed: $short"
        }
    }

    fun liveConnectFailedMessage(lang: AppLang, reason: String): String {
        val short = safeReasonSlice(reason, 120)
        return when (lang) {
            AppLang.TH -> "ไม่สามารถเชื่อมต่อเสียงสดได้: $short"
            AppLang.ZH -> "无法连接实时语音: $short"
            AppLang.VI -> "Kết nối Live Voice thất bại: $short"
            AppLang.ID -> "Koneksi Live Voice gagal: $short"
            AppLang.EN -> "Live Voice connection failed: $short"
        }
    }
}
