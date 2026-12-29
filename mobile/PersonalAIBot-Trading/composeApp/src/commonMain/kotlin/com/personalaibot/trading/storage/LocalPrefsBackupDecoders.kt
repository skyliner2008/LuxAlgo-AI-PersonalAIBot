package com.personalaibot.trading.storage

import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.state.QuantPaperEngine
import com.personalaibot.trading.ui.screens.WatchlistNotesHelper
import com.personalaibot.trading.ui.screens.WatchlistOrderHelper
import com.personalaibot.trading.ui.screens.WatchlistSymbolNote
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull

/**
 * Per-section fault-tolerant element & field decoders extracted from [LocalPrefsBackupCodec]
 * (Wave 89, Cycle 509) — zero public API drift.
 */
internal object LocalPrefsBackupDecoders {
    private val VALID_GENDERS: Set<String> = setOf("male", "female", "neutral")
    private val VALID_POLITENESS: Set<String> = setOf("khrap", "kha", "casual")
    private val VALID_AI_LANGS: Set<String> = setOf("auto", "th", "en", "zh", "vi", "id")
    private val VALID_ALERT_CONDITIONS: Set<String> = setOf("ABOVE", "BELOW")

    private fun cleanSingleLine(raw: String, maxLen: Int, fallback: String): String =
        raw.replace('\r', ' ').replace('\n', ' ').trim().take(maxLen).ifBlank { fallback }

    fun sanitizePersona(raw: AiPersonaConfig): AiPersonaConfig {
        val normLang = raw.aiLanguage.trim().lowercase()
        val normGender = raw.gender.trim().lowercase()
        val normPolite = raw.politeness.trim().lowercase()
        return AiPersonaConfig(
            agentName = cleanSingleLine(raw.agentName, 48, "PersonalAIBot"),
            userName = cleanSingleLine(raw.userName, 48, ""),
            voiceName = GeminiVoiceCatalog.sanitize(raw.voiceName),
            gender = if (normGender in VALID_GENDERS) normGender else "male",
            politeness = if (normPolite in VALID_POLITENESS) normPolite else "khrap",
            aiLanguage = if (normLang in VALID_AI_LANGS) normLang else "auto",
            tradingStyle = cleanSingleLine(raw.tradingStyle, 80, "SMC / ICT 15m"),
            riskRule = cleanSingleLine(raw.riskRule, 80, "Max 1% risk/trade"),
        )
    }

    fun decodeWatchlistArray(arr: JsonArray, json: Json): Pair<List<WatchlistItem>, Int> {
        val seen = HashSet<String>()
        val valid = ArrayList<WatchlistItem>(arr.size)
        var dropped = 0
        for (elem in arr) {
            val item = runCatching { json.decodeFromJsonElement(WatchlistItem.serializer(), elem) }.getOrNull()
            if (item == null ||
                item.symbol.isBlank() ||
                !item.price.isFinite() ||
                item.price < 0.0 ||
                !item.changePct.isFinite()
            ) {
                dropped += 1
                continue
            }
            val key = item.symbol.trim().uppercase()
            if (!seen.add(key)) {
                dropped += 1
                continue
            }
            val cleanBid = item.bid?.takeIf { it.isFinite() && it > 0.0 }
            val cleanAsk = item.ask?.takeIf { it.isFinite() && it > 0.0 }
            valid.add(
                item.copy(
                    symbol = item.symbol.trim(),
                    displayTitle = item.displayTitle.trim().ifBlank { item.symbol.trim() },
                    exchange = item.exchange.trim().ifBlank { "BINANCE" },
                    decimals = item.decimals.coerceIn(0, 10),
                    categories = item.categories.ifEmpty { listOf(WatchlistCategory.MY_WATCHLIST) },
                    bid = cleanBid,
                    ask = cleanAsk,
                ),
            )
        }
        return WatchlistOrderHelper.sortPinnedFirst(valid) to dropped
    }

    fun decodeAlertsArray(arr: JsonArray, json: Json): Pair<List<PriceAlertItem>, Int> {
        val seen = HashSet<String>()
        val valid = ArrayList<PriceAlertItem>(arr.size)
        var dropped = 0
        for (elem in arr) {
            val item = runCatching { json.decodeFromJsonElement(PriceAlertItem.serializer(), elem) }.getOrNull()
            val cond = item?.condition?.trim()?.uppercase().orEmpty()
            if (item == null ||
                item.id.isBlank() ||
                item.symbol.isBlank() ||
                cond !in VALID_ALERT_CONDITIONS ||
                !item.targetPrice.isFinite() ||
                item.targetPrice <= 0.0
            ) {
                dropped += 1
                continue
            }
            val cleanId = item.id.trim()
            if (!seen.add(cleanId)) {
                dropped += 1
                continue
            }
            valid.add(
                item.copy(
                    id = cleanId,
                    symbol = item.symbol.trim(),
                    condition = cond,
                    note = item.note.trim().take(200),
                ),
            )
        }
        return valid to dropped
    }

    fun decodeCustomPineArray(arr: JsonArray, json: Json): Pair<List<CustomPineScript>, Int> {
        val seen = HashSet<String>()
        val valid = ArrayList<CustomPineScript>(arr.size)
        var dropped = 0
        for (elem in arr) {
            val item = runCatching { json.decodeFromJsonElement(CustomPineScript.serializer(), elem) }.getOrNull()
            if (item == null || item.id.isBlank() || item.source.isBlank()) {
                dropped += 1
                continue
            }
            val cleanId = item.id.trim()
            if (!seen.add(cleanId)) {
                dropped += 1
                continue
            }
            valid.add(
                item.copy(
                    id = cleanId,
                    name = item.name.trim().ifBlank { cleanId },
                    fileName = item.fileName.trim().ifBlank { "$cleanId.pine" },
                    addedAt = item.addedAt.coerceAtLeast(0L),
                ),
            )
        }
        return valid to dropped
    }

    fun decodeRiskGuardrailsObject(obj: JsonObject): Pair<RiskGuardrailsConfig, Boolean> {
        val defaults = RiskGuardrailsConfig()
        var degraded = false

        fun parseFiniteDouble(key: String, fallback: Double): Double {
            val elem = obj[key] ?: return fallback
            if (elem is JsonNull) {
                degraded = true
                return fallback
            }
            val parsed = (elem as? JsonPrimitive)?.doubleOrNull
            if (parsed == null || !parsed.isFinite()) {
                degraded = true
                return fallback
            }
            return parsed
        }

        fun parseBoolean(key: String, fallback: Boolean): Boolean {
            val elem = obj[key] ?: return fallback
            val prim = elem as? JsonPrimitive ?: run {
                degraded = true
                return fallback
            }
            prim.booleanOrNull?.let { return it }
            val txt = prim.contentOrNull?.trim()?.lowercase()
            return when (txt) {
                "true", "1" -> true
                "false", "0" -> false
                else -> {
                    degraded = true
                    fallback
                }
            }
        }

        val rawCfg = RiskGuardrailsConfig(
            maxDailyLossUsd = parseFiniteDouble("maxDailyLossUsd", defaults.maxDailyLossUsd),
            maxPositionNotionalUsd = parseFiniteDouble("maxPositionNotionalUsd", defaults.maxPositionNotionalUsd),
            riskPerTradePct = parseFiniteDouble("riskPerTradePct", defaults.riskPerTradePct),
            killSwitchArmed = parseBoolean("killSwitchArmed", defaults.killSwitchArmed),
        )
        return QuantPaperEngine.sanitizeGuardrails(rawCfg) to degraded
    }

    fun decodePersonaObject(elem: JsonElement?): Pair<AiPersonaConfig, Boolean> {
        val obj = elem as? JsonObject ?: return AiPersonaConfig() to true
        var degraded = false
        fun readStr(key: String, fallback: String): String {
            val v = obj[key] ?: return fallback
            val prim = v as? JsonPrimitive
            if (prim == null || !prim.isString) {
                degraded = true
                return fallback
            }
            return prim.content
        }
        val raw = AiPersonaConfig(
            agentName = readStr("agentName", "PersonalAIBot"),
            userName = readStr("userName", ""),
            voiceName = readStr("voiceName", "Fola"),
            gender = readStr("gender", "male"),
            politeness = readStr("politeness", "khrap"),
            aiLanguage = readStr("aiLanguage", "auto"),
            tradingStyle = readStr("tradingStyle", "SMC / ICT 15m"),
            riskRule = readStr("riskRule", "Max 1% risk/trade"),
        )
        val clean = sanitizePersona(raw)
        if (clean.voiceName != raw.voiceName.trim() ||
            clean.gender != raw.gender.trim().lowercase() ||
            clean.politeness != raw.politeness.trim().lowercase() ||
            clean.aiLanguage != raw.aiLanguage.trim().lowercase() ||
            raw.agentName.contains('\n') || raw.agentName.contains('\r')
        ) {
            degraded = true
        }
        return clean to degraded
    }

    fun decodeWatchlistNotesObject(obj: JsonObject, json: Json): Pair<Map<String, WatchlistSymbolNote>, Int> {
        var cleaned: Map<String, WatchlistSymbolNote> = emptyMap()
        var dropped = 0
        for ((k, v) in obj) {
            val entry = runCatching { json.decodeFromJsonElement(WatchlistSymbolNote.serializer(), v) }.getOrNull()
            if (entry == null || k.isBlank()) {
                dropped += 1
                continue
            }
            val before = cleaned
            cleaned = WatchlistNotesHelper.upsertNote(cleaned, k, entry.tags, entry.note, entry.updatedAtMs)
            if (cleaned === before && entry.tags.isEmpty() && entry.note.isBlank()) {
                continue
            }
        }
        return cleaned to dropped
    }

    fun decodeStringIdSetSection(
        elem: JsonElement?,
        section: String,
        recovered: MutableList<String>,
        degraded: MutableList<String>,
        onDropped: (Int) -> Unit,
        fallback: Set<String> = emptySet(),
        useFallbackIfEmpty: Boolean = false,
    ): Set<String> {
        if (elem == null) return fallback
        val arr = elem as? JsonArray ?: run {
            degraded.add(section)
            return fallback
        }
        val ids = arr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull?.trim() }
            .filter { it.isNotEmpty() }.toSet()
        val dropped = (arr.size - ids.size).coerceAtLeast(0)
        if (dropped > 0) {
            onDropped(dropped)
            degraded.add(section)
        }
        return if (useFallbackIfEmpty && ids.isEmpty()) {
            fallback
        } else {
            recovered.add(section)
            ids
        }
    }
}
