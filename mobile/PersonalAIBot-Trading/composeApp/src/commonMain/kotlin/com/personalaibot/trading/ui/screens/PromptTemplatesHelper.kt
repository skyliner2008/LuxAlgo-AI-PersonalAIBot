package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang

/**
 * Pure KMP helper managing user-editable Quick Prompt Templates persisted in LocalPrefs.
 * Supports `{sym}` and `{tf}` placeholders with MAX_TEMPLATES = 8 cap and dedupe guards.
 */
object PromptTemplatesHelper {

    const val PREF_KEY_TEMPLATES: String = "quant_prompt_templates_v1"
    const val MAX_TEMPLATES: Int = 8
    const val MAX_TEMPLATE_LEN: Int = 120
    private const val SEP: String = "\u001E"

    fun defaultTemplates(lang: AppLang): List<String> = when (lang) {
        AppLang.TH -> listOf(
            "สรุปจุดเสี่ยง Liquidity Sweep ของ {sym} ({tf})",
            "วางแผนเทรด R:R 1:2 สำหรับ {sym} ({tf})",
            "เทียบโมเมนตัม {sym} กับ BTC และดัชนีหลัก",
        )
        AppLang.ZH -> listOf(
            "检查 {sym} ({tf}) 关键流动性扫荡风险",
            "为 {sym} ({tf}) 制定 1:2 盈亏比计划",
            "对比 {sym} 与 BTC 及主要指数动量",
        )
        AppLang.VI -> listOf(
            "Kiểm tra rủi ro quét thanh khoản {sym} ({tf})",
            "Lập kế hoạch R:R 1:2 cho {sym} ({tf})",
            "So sánh động lượng {sym} với BTC & chỉ số chính",
        )
        AppLang.ID -> listOf(
            "Cek risiko sweep likuiditas {sym} ({tf})",
            "Buat rencana R:R 1:2 untuk {sym} ({tf})",
            "Bandingkan momentum {sym} dengan BTC & indeks",
        )
        AppLang.EN -> listOf(
            "Check liquidity sweep risk on {sym} ({tf})",
            "Build a 1:2 R:R plan for {sym} ({tf})",
            "Compare {sym} momentum vs BTC & major indices",
        )
    }

    private fun sanitize(raw: String): String =
        raw.replace(SEP, " ")
            .replace("\r", " ")
            .replace("\n", " ")
            .trim()
            .take(MAX_TEMPLATE_LEN)

    fun encodeTemplates(templates: List<String>): String =
        templates.map(::sanitize)
            .filter { it.isNotEmpty() }
            .distinctBy { it.lowercase() }
            .take(MAX_TEMPLATES)
            .joinToString(SEP)

    fun decodeTemplates(raw: String): List<String> {
        if (raw.isBlank()) return emptyList()
        return raw.split(SEP)
            .map(::sanitize)
            .filter { it.isNotEmpty() }
            .distinctBy { it.lowercase() }
            .take(MAX_TEMPLATES)
    }

    fun loadOrDefault(raw: String, lang: AppLang): List<String> {
        val decoded = decodeTemplates(raw)
        return decoded.ifEmpty { defaultTemplates(lang) }
    }

    fun addTemplate(existing: List<String>, rawText: String): Pair<List<String>, String?> {
        val cleaned = sanitize(rawText)
        if (cleaned.isEmpty()) return existing to "EMPTY"
        if (existing.size >= MAX_TEMPLATES) return existing to "LIMIT"
        if (existing.any { it.equals(cleaned, ignoreCase = true) }) return existing to "DUPLICATE"
        return (existing + cleaned) to null
    }

    fun removeTemplate(existing: List<String>, index: Int): List<String> {
        if (index !in existing.indices) return existing
        return existing.filterIndexed { i, _ -> i != index }
    }

    fun resolveTemplate(template: String, symbol: String, timeframe: String): String {
        val sym = symbol.trim().ifBlank { "BTCUSDT" }
        val tf = timeframe.trim().ifBlank { "15m" }
        return template
            .replace("{sym}", sym)
            .replace("{tf}", tf)
    }
}
