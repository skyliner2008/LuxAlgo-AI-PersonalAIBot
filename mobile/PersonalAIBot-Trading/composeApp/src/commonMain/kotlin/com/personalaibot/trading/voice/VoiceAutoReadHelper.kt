package com.personalaibot.trading.voice

/**
 * Pure KMP helper for quota-safe Auto-Read reply gating and Persona/Voice badge formatting.
 */
object VoiceAutoReadHelper {
    const val PREF_KEY_AUTO_READ = "auto_read_replies_v1"
    const val MAX_AUTO_READ_TPM_PCT = 75.0

    fun decodeAutoReadPref(raw: String?): Boolean =
        raw?.trim()?.lowercase() == "true" || raw?.trim() == "1"

    fun encodeAutoReadPref(enabled: Boolean): String =
        if (enabled) "true" else "false"

    fun tpmUsagePct(usedTpm: Int, limitTpm: Int): Double {
        if (limitTpm <= 0) return 100.0
        return ((usedTpm.coerceAtLeast(0).toDouble() / limitTpm.toDouble()) * 100.0)
            .coerceIn(0.0, 100.0)
    }

    fun isAutoReadQuotaGuarded(usedTpm: Int, limitTpm: Int): Boolean =
        tpmUsagePct(usedTpm, limitTpm) >= MAX_AUTO_READ_TPM_PCT

    fun shouldAutoReadReply(
        autoReadEnabled: Boolean,
        hasApiKey: Boolean,
        voiceLiveActive: Boolean,
        providerUsed: String?,
        replyContent: String,
        usedTpm: Int,
        limitTpm: Int,
    ): Boolean {
        if (!autoReadEnabled) return false
        if (!hasApiKey) return false
        if (voiceLiveActive) return false
        if (replyContent.isBlank()) return false
        if (providerUsed.isNullOrBlank() || providerUsed == "local-quant") return false
        if (isAutoReadQuotaGuarded(usedTpm, limitTpm)) return false
        return true
    }

    fun personaVoicePillLabel(
        agentName: String,
        voiceName: String,
        maxAgentChars: Int = 14,
    ): String {
        val cleanAgent = agentName.trim().ifBlank { "PersonalAIBot" }
        val cap = maxAgentChars.coerceAtLeast(2)
        val shortAgent = if (cleanAgent.length > cap) {
            cleanAgent.take(cap - 1).trimEnd() + "…"
        } else {
            cleanAgent
        }
        val cleanVoice = voiceName.trim().ifBlank { "Fola" }
        return "$shortAgent · $cleanVoice"
    }
}
