package com.personalaibot.trading.storage

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.AVAILABLE_TIMEFRAMES
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.state.QuantPaperEngine
import com.personalaibot.trading.ui.components.IndicatorFavoritesHelper
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.ui.screens.PromptTemplatesHelper
import com.personalaibot.trading.ui.screens.WatchlistNotesHelper
import com.personalaibot.trading.ui.screens.WatchlistOrderHelper
import com.personalaibot.trading.ui.screens.WatchlistSymbolNote
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/**
 * Pure KMP fault-tolerant backup/restore snapshot codec & per-section corruption-recovery decoders
 * for Mobile [LocalPrefs].
 *
 * Design guarantees:
 * - Element-level recovery: one malformed entry in `watchlist_v1`, `alerts_v1`,
 *   `custom_pine_scripts_v1`, or `watchlist_notes_v1` never wipes valid sibling entries.
 * - Field-level recovery: one corrupt field in `risk_guardrails_v1` preserves valid numeric fields
 *   and never silently disarms `killSwitchArmed=true`.
 * - Secret redaction: `gemini_api_key` is intentionally never exported and ignored on import.
 */
object LocalPrefsBackupCodec {
    const val SCHEMA_VERSION = "personalaibot-prefs-v1"

    val DEFAULT_ACTIVE_INDICATORS: Set<String> = setOf("ema-20-50", "volume")
    private val VALID_GENDERS: Set<String> = setOf("male", "female", "neutral")
    private val VALID_POLITENESS: Set<String> = setOf("khrap", "kha", "casual")
    private val VALID_AI_LANGS: Set<String> = setOf("auto", "th", "en", "zh", "vi", "id")
    private val VALID_ALERT_CONDITIONS: Set<String> = setOf("ABOVE", "BELOW")
    private val SECRET_KEY_NAMES: Set<String> = setOf("gemini_api_key", "geminiapikey", "apikey", "api_key")

    private val codec = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    private val watchlistListSerializer = ListSerializer(WatchlistItem.serializer())
    private val alertListSerializer = ListSerializer(PriceAlertItem.serializer())
    private val pineListSerializer = ListSerializer(CustomPineScript.serializer())
    private val notesMapSerializer = MapSerializer(String.serializer(), WatchlistSymbolNote.serializer())

    data class LocalPrefsSnapshot(
        val schemaVersion: String = SCHEMA_VERSION,
        val appLang: AppLang = AppLang.TH,
        val chartStyle: ChartStyle = ChartStyle.CANDLES,
        val activeTimeframe: String = "15m",
        val activeIndicators: Set<String> = DEFAULT_ACTIVE_INDICATORS,
        val autoReadReplies: Boolean = false,
        val watchlist: List<WatchlistItem> = emptyList(),
        val alerts: List<PriceAlertItem> = emptyList(),
        val riskGuardrails: RiskGuardrailsConfig = RiskGuardrailsConfig(),
        val persona: AiPersonaConfig = AiPersonaConfig(),
        val customPineScripts: List<CustomPineScript> = emptyList(),
        val pinnedChatIds: Set<String> = emptySet(),
        val watchlistNotes: Map<String, WatchlistSymbolNote> = emptyMap(),
        val indicatorFavorites: Set<String> = emptySet(),
        val promptTemplates: List<String> = emptyList(),
    )

    data class SectionRecoveryReport(
        val recoveredSections: List<String>,
        val degradedSections: List<String>,
        val droppedItems: Int,
        val ignoredSecretKeys: Int = 0,
    )

    data class DecodedSnapshotResult(
        val snapshot: LocalPrefsSnapshot,
        val report: SectionRecoveryReport,
    )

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

    fun decodeActiveIndicators(raw: String): Set<String> {
        if (raw.isBlank()) return DEFAULT_ACTIVE_INDICATORS
        val parsed = raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        return parsed.ifEmpty { DEFAULT_ACTIVE_INDICATORS }
    }

    fun decodeActiveTimeframe(raw: String): String {
        val clean = raw.trim().lowercase()
        return if (clean in AVAILABLE_TIMEFRAMES) clean else "15m"
    }

    /** Element-level fault-tolerant decode for `watchlist_v1`. Returns `(items, droppedCount)`. */
    fun decodeWatchlist(raw: String, json: Json = codec): Pair<List<WatchlistItem>, Int> {
        if (raw.isBlank()) return emptyList<WatchlistItem>() to 0
        val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray
            ?: return emptyList<WatchlistItem>() to 1
        return decodeWatchlistArray(root, json)
    }

    private fun decodeWatchlistArray(arr: JsonArray, json: Json): Pair<List<WatchlistItem>, Int> {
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

    /** Element-level fault-tolerant decode for `alerts_v1`. Returns `(items, droppedCount)`. */
    fun decodeAlerts(raw: String, json: Json = codec): Pair<List<PriceAlertItem>, Int> {
        if (raw.isBlank()) return emptyList<PriceAlertItem>() to 0
        val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray
            ?: return emptyList<PriceAlertItem>() to 1
        return decodeAlertsArray(root, json)
    }

    private fun decodeAlertsArray(arr: JsonArray, json: Json): Pair<List<PriceAlertItem>, Int> {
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

    /** Element-level fault-tolerant decode for `custom_pine_scripts_v1`. Returns `(items, droppedCount)`. */
    fun decodeCustomPineScripts(raw: String, json: Json = codec): Pair<List<CustomPineScript>, Int> {
        if (raw.isBlank()) return emptyList<CustomPineScript>() to 0
        val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray
            ?: return emptyList<CustomPineScript>() to 1
        return decodeCustomPineArray(root, json)
    }

    private fun decodeCustomPineArray(arr: JsonArray, json: Json): Pair<List<CustomPineScript>, Int> {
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

    /** Field-level fault-tolerant decode for `risk_guardrails_v1`. Returns `(config, degraded)`. */
    fun decodeRiskGuardrails(raw: String, json: Json = codec): Pair<RiskGuardrailsConfig, Boolean> {
        if (raw.isBlank()) return RiskGuardrailsConfig() to false
        val obj = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return RiskGuardrailsConfig() to true
        return decodeRiskGuardrailsObject(obj)
    }

    private fun decodeRiskGuardrailsObject(obj: JsonObject): Pair<RiskGuardrailsConfig, Boolean> {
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

    private fun decodePersonaObject(elem: JsonElement?): Pair<AiPersonaConfig, Boolean> {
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

    /** Entry-level fault-tolerant decode for `watchlist_notes_v1`. Returns `(notes, droppedCount)`. */
    fun decodeWatchlistNotes(raw: String?, json: Json = codec): Pair<Map<String, WatchlistSymbolNote>, Int> {
        if (raw.isNullOrBlank()) return emptyMap<String, WatchlistSymbolNote>() to 0
        val obj = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return emptyMap<String, WatchlistSymbolNote>() to 1
        return decodeWatchlistNotesObject(obj, json)
    }

    private fun decodeWatchlistNotesObject(obj: JsonObject, json: Json): Pair<Map<String, WatchlistSymbolNote>, Int> {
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
                // empty note ignored cleanly
                continue
            }
        }
        return cleaned to dropped
    }

    /** Encodes a unified JSON backup snapshot excluding all API keys/secrets. */
    fun encodeSnapshot(snapshot: LocalPrefsSnapshot): String {
        val cleanPersona = sanitizePersona(snapshot.persona)
        val cleanGuardrails = QuantPaperEngine.sanitizeGuardrails(snapshot.riskGuardrails)
        val cleanIndicators = snapshot.activeIndicators.map { it.trim() }.filter { it.isNotEmpty() }.sorted()
        val cleanPinned = snapshot.pinnedChatIds.map { it.trim() }.filter { it.isNotEmpty() }.sorted()
        val cleanFavs = snapshot.indicatorFavorites.map { it.trim() }.filter { it.isNotEmpty() }.sorted()
        val cleanTemplates = PromptTemplatesHelper.decodeTemplates(
            PromptTemplatesHelper.encodeTemplates(snapshot.promptTemplates),
        )
        val cleanNotes = WatchlistNotesHelper.decodeNotes(
            WatchlistNotesHelper.encodeNotes(snapshot.watchlistNotes),
        )
        val obj = buildJsonObject {
            put("schemaVersion", SCHEMA_VERSION)
            put("appLang", snapshot.appLang.code)
            put("chartStyle", snapshot.chartStyle.id)
            put("activeTimeframe", decodeActiveTimeframe(snapshot.activeTimeframe))
            put("activeIndicators", codec.encodeToJsonElement(ListSerializer(String.serializer()), cleanIndicators))
            put("autoReadReplies", snapshot.autoReadReplies)
            put("watchlist", codec.encodeToJsonElement(watchlistListSerializer, WatchlistOrderHelper.sortPinnedFirst(snapshot.watchlist)))
            put("alerts", codec.encodeToJsonElement(alertListSerializer, snapshot.alerts))
            put("riskGuardrails", codec.encodeToJsonElement(RiskGuardrailsConfig.serializer(), cleanGuardrails))
            put(
                "persona",
                buildJsonObject {
                    put("agentName", cleanPersona.agentName)
                    put("userName", cleanPersona.userName)
                    put("voiceName", cleanPersona.voiceName)
                    put("gender", cleanPersona.gender)
                    put("politeness", cleanPersona.politeness)
                    put("aiLanguage", cleanPersona.aiLanguage)
                    put("tradingStyle", cleanPersona.tradingStyle)
                    put("riskRule", cleanPersona.riskRule)
                },
            )
            put("customPineScripts", codec.encodeToJsonElement(pineListSerializer, snapshot.customPineScripts))
            put("pinnedChatIds", codec.encodeToJsonElement(ListSerializer(String.serializer()), cleanPinned))
            put("watchlistNotes", codec.encodeToJsonElement(notesMapSerializer, cleanNotes))
            put("indicatorFavorites", codec.encodeToJsonElement(ListSerializer(String.serializer()), cleanFavs))
            put("promptTemplates", codec.encodeToJsonElement(ListSerializer(String.serializer()), cleanTemplates))
        }
        return codec.encodeToString(JsonObject.serializer(), obj)
    }

    /**
     * Decodes a snapshot JSON payload with independent per-section recovery so corrupt or partial
     * sections degrade safely to defaults without losing valid sibling sections.
     */
    fun decodeSnapshot(raw: String): DecodedSnapshotResult {
        if (raw.isBlank()) {
            return DecodedSnapshotResult(
                snapshot = LocalPrefsSnapshot(),
                report = SectionRecoveryReport(emptyList(), listOf("root"), droppedItems = 0),
            )
        }
        val root = runCatching { codec.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return DecodedSnapshotResult(
                snapshot = LocalPrefsSnapshot(),
                report = SectionRecoveryReport(emptyList(), listOf("root"), droppedItems = 0),
            )

        val recovered = ArrayList<String>()
        val degraded = ArrayList<String>()
        var droppedTotal = 0
        val ignoredSecrets = root.keys.count { it.lowercase() in SECRET_KEY_NAMES }

        val versionElem = root["schemaVersion"]
        if (versionElem != null) {
            val v = (versionElem as? JsonPrimitive)?.contentOrNull
            if (v != SCHEMA_VERSION) degraded.add("schemaVersion")
        }

        val appLang = root["appLang"]?.let { elem ->
            val code = (elem as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()?.lowercase()
            val validCodes = AppLang.entries.map { it.code }.toSet()
            if (code != null && code in validCodes) {
                recovered.add("appLang")
                AppLang.fromCode(code)
            } else {
                degraded.add("appLang")
                AppLang.TH
            }
        } ?: AppLang.TH

        val chartStyle = root["chartStyle"]?.let { elem ->
            val id = (elem as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()
            val match = ChartStyle.entries.find { it.id == id }
            if (match != null) {
                recovered.add("chartStyle")
                match
            } else {
                degraded.add("chartStyle")
                ChartStyle.CANDLES
            }
        } ?: ChartStyle.CANDLES

        val activeTimeframe = root["activeTimeframe"]?.let { elem ->
            val tf = (elem as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()?.lowercase()
            if (tf != null && tf in AVAILABLE_TIMEFRAMES) {
                recovered.add("activeTimeframe")
                tf
            } else {
                degraded.add("activeTimeframe")
                "15m"
            }
        } ?: "15m"

        val activeIndicators = root["activeIndicators"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val ids = arr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull?.trim() }
                    .filter { it.isNotEmpty() }.toSet()
                if (ids.size < arr.size) {
                    droppedTotal += (arr.size - ids.size)
                    degraded.add("activeIndicators")
                }
                if (ids.isNotEmpty()) {
                    recovered.add("activeIndicators")
                    ids
                } else {
                    DEFAULT_ACTIVE_INDICATORS
                }
            } else {
                degraded.add("activeIndicators")
                DEFAULT_ACTIVE_INDICATORS
            }
        } ?: DEFAULT_ACTIVE_INDICATORS

        val autoReadReplies = root["autoReadReplies"]?.let { elem ->
            val prim = elem as? JsonPrimitive
            val b = prim?.booleanOrNull ?: prim?.contentOrNull?.trim()?.lowercase()?.let {
                when (it) {
                    "true", "1" -> true
                    "false", "0" -> false
                    else -> null
                }
            }
            if (b != null) {
                recovered.add("autoReadReplies")
                b
            } else {
                degraded.add("autoReadReplies")
                false
            }
        } ?: false

        val watchlist = root["watchlist"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val (items, dropped) = decodeWatchlistArray(arr, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("watchlist")
                if (items.isNotEmpty() || arr.isEmpty()) recovered.add("watchlist")
                items
            } else {
                degraded.add("watchlist")
                emptyList()
            }
        } ?: emptyList()

        val alerts = root["alerts"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val (items, dropped) = decodeAlertsArray(arr, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("alerts")
                if (items.isNotEmpty() || arr.isEmpty()) recovered.add("alerts")
                items
            } else {
                degraded.add("alerts")
                emptyList()
            }
        } ?: emptyList()

        val riskGuardrails = root["riskGuardrails"]?.let { elem ->
            val obj = elem as? JsonObject
            if (obj != null) {
                val (cfg, partialBad) = decodeRiskGuardrailsObject(obj)
                if (partialBad) degraded.add("riskGuardrails")
                recovered.add("riskGuardrails")
                cfg
            } else {
                degraded.add("riskGuardrails")
                RiskGuardrailsConfig()
            }
        } ?: RiskGuardrailsConfig()

        val persona = root["persona"]?.let { elem ->
            val (p, partialBad) = decodePersonaObject(elem)
            if (partialBad) degraded.add("persona")
            if (elem is JsonObject) recovered.add("persona")
            p
        } ?: AiPersonaConfig()

        val customPineScripts = root["customPineScripts"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val (items, dropped) = decodeCustomPineArray(arr, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("customPineScripts")
                if (items.isNotEmpty() || arr.isEmpty()) recovered.add("customPineScripts")
                items
            } else {
                degraded.add("customPineScripts")
                emptyList()
            }
        } ?: emptyList()

        val pinnedChatIds = root["pinnedChatIds"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val ids = arr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull?.trim() }
                    .filter { it.isNotEmpty() }.toSet()
                val dropped = (arr.size - ids.size).coerceAtLeast(0)
                if (dropped > 0) {
                    droppedTotal += dropped
                    degraded.add("pinnedChatIds")
                }
                recovered.add("pinnedChatIds")
                ids
            } else {
                degraded.add("pinnedChatIds")
                emptySet()
            }
        } ?: emptySet()

        val watchlistNotes = root["watchlistNotes"]?.let { elem ->
            val obj = elem as? JsonObject
            if (obj != null) {
                val (notes, dropped) = decodeWatchlistNotesObject(obj, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("watchlistNotes")
                if (notes.isNotEmpty() || obj.isEmpty()) recovered.add("watchlistNotes")
                notes
            } else {
                degraded.add("watchlistNotes")
                emptyMap()
            }
        } ?: emptyMap()

        val indicatorFavorites = root["indicatorFavorites"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val ids = arr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull?.trim() }
                    .filter { it.isNotEmpty() }.toSet()
                val dropped = (arr.size - ids.size).coerceAtLeast(0)
                if (dropped > 0) {
                    droppedTotal += dropped
                    degraded.add("indicatorFavorites")
                }
                recovered.add("indicatorFavorites")
                ids
            } else {
                degraded.add("indicatorFavorites")
                emptySet()
            }
        } ?: emptySet()

        val promptTemplates = root["promptTemplates"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val rawList = arr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull }
                val dropped = (arr.size - rawList.size).coerceAtLeast(0)
                if (dropped > 0) {
                    droppedTotal += dropped
                    degraded.add("promptTemplates")
                }
                recovered.add("promptTemplates")
                PromptTemplatesHelper.decodeTemplates(PromptTemplatesHelper.encodeTemplates(rawList))
            } else {
                degraded.add("promptTemplates")
                emptyList()
            }
        } ?: emptyList()

        return DecodedSnapshotResult(
            snapshot = LocalPrefsSnapshot(
                schemaVersion = SCHEMA_VERSION,
                appLang = appLang,
                chartStyle = chartStyle,
                activeTimeframe = activeTimeframe,
                activeIndicators = activeIndicators,
                autoReadReplies = autoReadReplies,
                watchlist = watchlist,
                alerts = alerts,
                riskGuardrails = riskGuardrails,
                persona = persona,
                customPineScripts = customPineScripts,
                pinnedChatIds = pinnedChatIds,
                watchlistNotes = watchlistNotes,
                indicatorFavorites = indicatorFavorites,
                promptTemplates = promptTemplates,
            ),
            report = SectionRecoveryReport(
                recoveredSections = recovered,
                degradedSections = degraded,
                droppedItems = droppedTotal,
                ignoredSecretKeys = ignoredSecrets,
            ),
        )
    }

    /** Reads non-secret settings from any key/value backing store (pure adapter for deterministic tests). */
    fun exportFromPrefs(read: (key: String, default: String) -> String): LocalPrefsSnapshot =
        LocalPrefsSnapshot(
            appLang = AppLang.fromCode(read("app_lang", "th")),
            chartStyle = ChartStyle.fromId(read("chart_style", "candles")),
            activeTimeframe = decodeActiveTimeframe(read("active_tf", "15m")),
            activeIndicators = decodeActiveIndicators(read("active_indicators_v1", "")),
            autoReadReplies = VoiceAutoReadHelper.decodeAutoReadPref(
                read(VoiceAutoReadHelper.PREF_KEY_AUTO_READ, "false"),
            ),
            watchlist = decodeWatchlist(read("watchlist_v1", "")).first,
            alerts = decodeAlerts(read("alerts_v1", "")).first,
            riskGuardrails = decodeRiskGuardrails(read("risk_guardrails_v1", "")).first,
            persona = sanitizePersona(
                AiPersonaConfig(
                    agentName = read("persona_agent_name", "PersonalAIBot"),
                    userName = read("persona_user_name", ""),
                    voiceName = read("persona_voice", "Fola"),
                    gender = read("persona_gender", "male"),
                    politeness = read("persona_politeness", "khrap"),
                    aiLanguage = read("persona_ai_lang", "auto"),
                    tradingStyle = read("persona_trading_style", "SMC / ICT 15m"),
                    riskRule = read("persona_risk_rule", "Max 1% risk/trade"),
                ),
            ),
            customPineScripts = decodeCustomPineScripts(read("custom_pine_scripts_v1", "")).first,
            pinnedChatIds = ChatTranscriptHelper.decodePinnedIds(read("pinned_chat_ids_v1", "")),
            watchlistNotes = decodeWatchlistNotes(read(WatchlistNotesHelper.PREF_KEY_NOTES, "")).first,
            indicatorFavorites = IndicatorFavoritesHelper.decodeFavoriteIds(
                read(IndicatorFavoritesHelper.PREF_KEY_FAVORITES, ""),
            ),
            promptTemplates = PromptTemplatesHelper.decodeTemplates(
                read(PromptTemplatesHelper.PREF_KEY_TEMPLATES, ""),
            ),
        )

    /** Writes a sanitized snapshot to any key/value backing store (never touches `gemini_api_key`). */
    fun restoreToPrefs(snapshot: LocalPrefsSnapshot, write: (key: String, value: String) -> Unit) {
        val cleanPersona = sanitizePersona(snapshot.persona)
        val cleanGuardrails = QuantPaperEngine.sanitizeGuardrails(snapshot.riskGuardrails)
        write("app_lang", snapshot.appLang.code)
        write("chart_style", snapshot.chartStyle.id)
        write("active_tf", decodeActiveTimeframe(snapshot.activeTimeframe))
        write("active_indicators_v1", snapshot.activeIndicators.map { it.trim() }.filter { it.isNotEmpty() }.joinToString(","))
        write(VoiceAutoReadHelper.PREF_KEY_AUTO_READ, VoiceAutoReadHelper.encodeAutoReadPref(snapshot.autoReadReplies))
        if (snapshot.watchlist.isNotEmpty()) {
            write(
                "watchlist_v1",
                codec.encodeToString(watchlistListSerializer, WatchlistOrderHelper.sortPinnedFirst(snapshot.watchlist)),
            )
        }
        write("alerts_v1", codec.encodeToString(alertListSerializer, snapshot.alerts))
        write("risk_guardrails_v1", codec.encodeToString(RiskGuardrailsConfig.serializer(), cleanGuardrails))
        write("persona_agent_name", cleanPersona.agentName)
        write("persona_user_name", cleanPersona.userName)
        write("persona_voice", cleanPersona.voiceName)
        write("persona_gender", cleanPersona.gender)
        write("persona_politeness", cleanPersona.politeness)
        write("persona_ai_lang", cleanPersona.aiLanguage)
        write("persona_trading_style", cleanPersona.tradingStyle)
        write("persona_risk_rule", cleanPersona.riskRule)
        write("custom_pine_scripts_v1", codec.encodeToString(pineListSerializer, snapshot.customPineScripts))
        write("pinned_chat_ids_v1", ChatTranscriptHelper.encodePinnedIds(snapshot.pinnedChatIds))
        write(WatchlistNotesHelper.PREF_KEY_NOTES, WatchlistNotesHelper.encodeNotes(snapshot.watchlistNotes))
        write(
            IndicatorFavoritesHelper.PREF_KEY_FAVORITES,
            IndicatorFavoritesHelper.encodeFavoriteIds(snapshot.indicatorFavorites),
        )
        write(
            PromptTemplatesHelper.PREF_KEY_TEMPLATES,
            PromptTemplatesHelper.encodeTemplates(snapshot.promptTemplates),
        )
    }
}
