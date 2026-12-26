package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.RiskHudSnapshot
import com.personalaibot.trading.theme.formatPrice

/**
 * Pure KMP zero-secret Markdown brief exporter for Quant Chat threads.
 * Combines the active symbol + risk snapshot with the redacted thread text
 * (scrubbing Gemini `AIza*`/`AQ.A*`, `sk-*`, Bearer tokens, and inline secret fields).
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object QuantBriefExportHelper {
    private const val REDACTED = "[REDACTED]"

    private val GOOGLE_KEY_REGEX = Regex("""AIza[0-9A-Za-z_\-]{16,}""")
    private val AQ_TOKEN_REGEX = Regex("""AQ\.A[0-9A-Za-z_\-.]{14,}""")
    private val SK_KEY_REGEX = Regex("""\bsk-[0-9A-Za-z_\-]{14,}""")
    private val BEARER_REGEX = Regex("""(?i)(Bearer\s+)[0-9A-Za-z_\-.=+/]{16,}""")
    private val KV_SECRET_REGEX = Regex(
        """(?i)((?:gemini_api_key|api[_-]?key|access[_-]?token|secret[_-]?key|password)["']?\s*[:=]\s*["']?)([^\s"',;}\]]{8,})""",
    )

    fun redactSecrets(raw: String): String {
        if (raw.isEmpty()) return raw
        var out = GOOGLE_KEY_REGEX.replace(raw, REDACTED)
        out = AQ_TOKEN_REGEX.replace(out, REDACTED)
        out = SK_KEY_REGEX.replace(out, REDACTED)
        out = BEARER_REGEX.replace(out) { "${it.groupValues[1]}$REDACTED" }
        out = KV_SECRET_REGEX.replace(out) { "${it.groupValues[1]}$REDACTED" }
        return out
    }

    fun formatMarkdownBrief(
        messages: List<ChatMessageItem>,
        symbol: String,
        timeframe: String,
        price: Double,
        equity: Double,
        openPositionsCount: Int,
        riskHud: RiskHudSnapshot,
        killSwitchOn: Boolean,
        agentName: String,
        pinnedIds: Set<String>,
        lang: AppLang,
    ): String {
        val safePrice = if (price.isFinite() && price > 0.0) {
            val decimals = if (symbol.contains("USD", ignoreCase = true) && price < 10.0) 5 else 2
            "$${formatPrice(price, decimals)}"
        } else {
            "—"
        }
        val safeEquity = if (equity.isFinite()) "$${formatPrice(equity, 2)}" else "—"
        val safeDailyDd = if (riskHud.dailyHeadroom.isFinite()) "$${formatPrice(riskHud.dailyHeadroom, 2)}" else "—"
        val safeMaxDd = if (riskHud.maxHeadroom.isFinite()) "$${formatPrice(riskHud.maxHeadroom, 2)}" else "—"
        val killTag = if (killSwitchOn) "ARMED" else "OFF"
        val pinnedCount = messages.count { it.id in pinnedIds }

        val title = briefTitle(lang)
        val snapHeader = snapshotHeading(lang)
        val threadHeader = threadHeading(lang)

        return buildString {
            appendLine("# $title")
            appendLine()
            appendLine("## $snapHeader")
            appendLine("- **Symbol:** ${redactSecrets(symbol)} (`$timeframe`) @ $safePrice")
            appendLine("- **Equity:** $safeEquity | **Open Positions:** ${openPositionsCount.coerceAtLeast(0)}")
            appendLine("- **Daily Headroom:** $safeDailyDd | **Max Headroom:** $safeMaxDd")
            appendLine("- **Kill Switch:** $killTag" + (riskHud.breached?.takeIf { it.isNotBlank() }?.let { " | **Breached:** ${redactSecrets(it)}" } ?: ""))
            appendLine("- **Messages:** ${messages.size} | **Pinned:** $pinnedCount")
            appendLine()
            appendLine("## $threadHeader")
            if (messages.isEmpty()) {
                appendLine("_${emptyThreadLabel(lang)}_")
            } else {
                messages.forEach { msg ->
                    val isUser = msg.role.equals("user", ignoreCase = true)
                    val speaker = if (isUser) {
                        "USER"
                    } else if (!msg.modelUsed.isNullOrBlank()) {
                        "${redactSecrets(agentName)} (`${redactSecrets(msg.modelUsed)}`)"
                    } else {
                        redactSecrets(agentName)
                    }
                    val pinTag = if (msg.id in pinnedIds) " **[PIN]**" else ""
                    val ts = msg.createdAt.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""
                    appendLine("### $speaker$pinTag$ts")
                    appendLine(redactSecrets(msg.content.trim()))
                    appendLine()
                }
            }
        }.trimEnd()
    }

    fun briefButtonCd(lang: AppLang): String = when (lang) {
        AppLang.TH -> "คัดลอกสรุป MD"
        AppLang.EN -> "Copy MD Brief"
        AppLang.ZH -> "复制 MD 摘要"
        AppLang.VI -> "Sao chép MD"
        AppLang.ID -> "Salin MD"
    }

    fun briefTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สรุปวิเคราะห์ Quant (ปลอดภัย)"
        AppLang.EN -> "Quant Trading Brief (Redacted)"
        AppLang.ZH -> "量化交易简报（已脱敏）"
        AppLang.VI -> "Bản tóm tắt Quant (Đã ẩn khóa)"
        AppLang.ID -> "Ringkasan Quant (Tersensor)"
    }

    private fun snapshotHeading(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ภาพรวมตลาดและความเสี่ยง"
        AppLang.EN -> "Market & Risk Snapshot"
        AppLang.ZH -> "行情与风控快照"
        AppLang.VI -> "Ảnh chụp thị trường & rủi ro"
        AppLang.ID -> "Ringkasan Pasar & Risiko"
    }

    private fun threadHeading(lang: AppLang): String = when (lang) {
        AppLang.TH -> "บทสนทนา"
        AppLang.EN -> "Thread"
        AppLang.ZH -> "对话记录"
        AppLang.VI -> "Cuộc trò chuyện"
        AppLang.ID -> "Percakapan"
    }

    private fun emptyThreadLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ยังไม่มีข้อความ"
        AppLang.EN -> "No messages yet."
        AppLang.ZH -> "暂无消息。"
        AppLang.VI -> "Chưa có tin nhắn."
        AppLang.ID -> "Belum ada pesan."
    }
}
