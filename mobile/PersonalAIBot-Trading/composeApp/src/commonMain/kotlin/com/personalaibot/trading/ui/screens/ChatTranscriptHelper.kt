package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ChatMessageItem

/**
 * Pure KMP helper for Quant Chat transcript filtering, message pinning,
 * LocalPrefs persistence encoding, and plain-text export formatting.
 */
object ChatTranscriptHelper {

    fun filterMessages(
        messages: List<ChatMessageItem>,
        query: String,
        pinnedIds: Set<String>,
        pinnedOnly: Boolean,
    ): List<ChatMessageItem> {
        val tokens = query.trim().lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }
        return messages.filter { msg ->
            if (pinnedOnly && msg.id !in pinnedIds) return@filter false
            if (tokens.isEmpty()) return@filter true
            val hay = buildString {
                append(msg.content)
                append(' ')
                append(msg.role)
                msg.modelUsed?.let { append(' ').append(it) }
                msg.toolCalls.forEach { append(' ').append(it.name) }
            }.lowercase()
            tokens.all { it in hay }
        }
    }

    fun togglePinnedId(pinnedIds: Set<String>, messageId: String): Set<String> =
        if (messageId in pinnedIds) pinnedIds - messageId else pinnedIds + messageId

    fun prunePinnedIds(pinnedIds: Set<String>, messages: List<ChatMessageItem>): Set<String> {
        if (pinnedIds.isEmpty()) return emptySet()
        val liveIds = messages.map { it.id }.toSet()
        return pinnedIds.intersect(liveIds)
    }

    fun encodePinnedIds(ids: Set<String>): String =
        ids.filter { it.isNotBlank() }.sorted().joinToString("\n")

    fun decodePinnedIds(raw: String): Set<String> =
        raw.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toSet()

    fun formatTranscriptExport(
        messages: List<ChatMessageItem>,
        agentName: String,
        pinnedIds: Set<String>,
        symbol: String,
    ): String {
        val pinnedCount = messages.count { it.id in pinnedIds }
        return buildString {
            appendLine("PersonalAIBot-Trading — Quant Chat Transcript")
            appendLine("Symbol: $symbol | Messages: ${messages.size} | Pinned: $pinnedCount")
            if (messages.isEmpty()) return@buildString
            appendLine()
            messages.forEach { msg ->
                val isUser = msg.role.equals("user", ignoreCase = true)
                val speaker = if (isUser) {
                    "USER"
                } else if (!msg.modelUsed.isNullOrBlank()) {
                    "$agentName (${msg.modelUsed})"
                } else {
                    agentName
                }
                val pinTag = if (msg.id in pinnedIds) " [PIN]" else ""
                val ts = msg.createdAt.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""
                appendLine("[$speaker]$pinTag$ts")
                appendLine(msg.content.trim())
                appendLine()
            }
        }.trimEnd()
    }
}
