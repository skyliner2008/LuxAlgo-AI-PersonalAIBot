package com.personalaibot.trading.storage

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.AVAILABLE_TIMEFRAMES
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.RiskGuardrailsConfig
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
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/**
 * Pure KMP fault-tolerant backup/restore snapshot codec for Mobile [LocalPrefs].
 * Element/field decoders live in [LocalPrefsBackupDecoders] (Wave 89, Cycle 509).
 */
object LocalPrefsBackupCodec {
    const val SCHEMA_VERSION = "personalaibot-prefs-v1"

    val DEFAULT_ACTIVE_INDICATORS: Set<String> = setOf("ema-20-50", "volume")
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

    fun sanitizePersona(raw: AiPersonaConfig): AiPersonaConfig =
        LocalPrefsBackupDecoders.sanitizePersona(raw)

    fun decodeActiveIndicators(raw: String): Set<String> {
        if (raw.isBlank()) return DEFAULT_ACTIVE_INDICATORS
        val parsed = raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        return parsed.ifEmpty { DEFAULT_ACTIVE_INDICATORS }
    }

    fun decodeActiveTimeframe(raw: String): String {
        val clean = raw.trim().lowercase()
        return if (clean in AVAILABLE_TIMEFRAMES) clean else "15m"
    }

    fun decodeWatchlist(raw: String, json: Json = codec): Pair<List<WatchlistItem>, Int> {
        if (raw.isBlank()) return emptyList<WatchlistItem>() to 0
        val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray
            ?: return emptyList<WatchlistItem>() to 1
        return LocalPrefsBackupDecoders.decodeWatchlistArray(root, json)
    }

    fun decodeAlerts(raw: String, json: Json = codec): Pair<List<PriceAlertItem>, Int> {
        if (raw.isBlank()) return emptyList<PriceAlertItem>() to 0
        val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray
            ?: return emptyList<PriceAlertItem>() to 1
        return LocalPrefsBackupDecoders.decodeAlertsArray(root, json)
    }

    fun decodeCustomPineScripts(raw: String, json: Json = codec): Pair<List<CustomPineScript>, Int> {
        if (raw.isBlank()) return emptyList<CustomPineScript>() to 0
        val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray
            ?: return emptyList<CustomPineScript>() to 1
        return LocalPrefsBackupDecoders.decodeCustomPineArray(root, json)
    }

    fun decodeRiskGuardrails(raw: String, json: Json = codec): Pair<RiskGuardrailsConfig, Boolean> {
        if (raw.isBlank()) return RiskGuardrailsConfig() to false
        val obj = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return RiskGuardrailsConfig() to true
        return LocalPrefsBackupDecoders.decodeRiskGuardrailsObject(obj)
    }

    fun decodeWatchlistNotes(raw: String?, json: Json = codec): Pair<Map<String, WatchlistSymbolNote>, Int> {
        if (raw.isNullOrBlank()) return emptyMap<String, WatchlistSymbolNote>() to 0
        val obj = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return emptyMap<String, WatchlistSymbolNote>() to 1
        return LocalPrefsBackupDecoders.decodeWatchlistNotesObject(obj, json)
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

    /** Decodes a snapshot JSON payload with independent per-section recovery. */
    fun decodeSnapshot(raw: String): DecodedSnapshotResult {
        if (raw.isBlank()) {
            return DecodedSnapshotResult(LocalPrefsSnapshot(), SectionRecoveryReport(emptyList(), listOf("root"), 0))
        }
        val root = runCatching { codec.parseToJsonElement(raw) }.getOrNull() as? JsonObject
            ?: return DecodedSnapshotResult(LocalPrefsSnapshot(), SectionRecoveryReport(emptyList(), listOf("root"), 0))

        val recovered = ArrayList<String>()
        val degraded = ArrayList<String>()
        var droppedTotal = 0
        val ignoredSecrets = root.keys.count { it.lowercase() in SECRET_KEY_NAMES }

        root["schemaVersion"]?.let { v ->
            if ((v as? JsonPrimitive)?.contentOrNull != SCHEMA_VERSION) degraded.add("schemaVersion")
        }

        val appLang = root["appLang"]?.let { elem ->
            val code = (elem as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()?.lowercase()
            if (code != null && code in AppLang.entries.map { it.code }.toSet()) {
                recovered.add("appLang"); AppLang.fromCode(code)
            } else { degraded.add("appLang"); AppLang.TH }
        } ?: AppLang.TH

        val chartStyle = root["chartStyle"]?.let { elem ->
            val id = (elem as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()
            val match = ChartStyle.entries.find { it.id == id }
            if (match != null) { recovered.add("chartStyle"); match } else { degraded.add("chartStyle"); ChartStyle.CANDLES }
        } ?: ChartStyle.CANDLES

        val activeTimeframe = root["activeTimeframe"]?.let { elem ->
            val tf = (elem as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()?.lowercase()
            if (tf != null && tf in AVAILABLE_TIMEFRAMES) { recovered.add("activeTimeframe"); tf } else { degraded.add("activeTimeframe"); "15m" }
        } ?: "15m"

        val activeIndicators = LocalPrefsBackupDecoders.decodeStringIdSetSection(
            root["activeIndicators"], "activeIndicators", recovered, degraded, { droppedTotal += it },
            fallback = DEFAULT_ACTIVE_INDICATORS, useFallbackIfEmpty = true,
        )

        val autoReadReplies = root["autoReadReplies"]?.let { elem ->
            val prim = elem as? JsonPrimitive
            val b = prim?.booleanOrNull ?: prim?.contentOrNull?.trim()?.lowercase()?.let {
                when (it) { "true", "1" -> true; "false", "0" -> false; else -> null }
            }
            if (b != null) { recovered.add("autoReadReplies"); b } else { degraded.add("autoReadReplies"); false }
        } ?: false

        val watchlist = root["watchlist"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val (items, dropped) = LocalPrefsBackupDecoders.decodeWatchlistArray(arr, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("watchlist")
                if (items.isNotEmpty() || arr.isEmpty()) recovered.add("watchlist")
                items
            } else { degraded.add("watchlist"); emptyList() }
        } ?: emptyList()

        val alerts = root["alerts"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val (items, dropped) = LocalPrefsBackupDecoders.decodeAlertsArray(arr, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("alerts")
                if (items.isNotEmpty() || arr.isEmpty()) recovered.add("alerts")
                items
            } else { degraded.add("alerts"); emptyList() }
        } ?: emptyList()

        val riskGuardrails = root["riskGuardrails"]?.let { elem ->
            val obj = elem as? JsonObject
            if (obj != null) {
                val (cfg, partialBad) = LocalPrefsBackupDecoders.decodeRiskGuardrailsObject(obj)
                if (partialBad) degraded.add("riskGuardrails")
                recovered.add("riskGuardrails")
                cfg
            } else { degraded.add("riskGuardrails"); RiskGuardrailsConfig() }
        } ?: RiskGuardrailsConfig()

        val persona = root["persona"]?.let { elem ->
            val (p, partialBad) = LocalPrefsBackupDecoders.decodePersonaObject(elem)
            if (partialBad) degraded.add("persona")
            if (elem is JsonObject) recovered.add("persona")
            p
        } ?: AiPersonaConfig()

        val customPineScripts = root["customPineScripts"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val (items, dropped) = LocalPrefsBackupDecoders.decodeCustomPineArray(arr, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("customPineScripts")
                if (items.isNotEmpty() || arr.isEmpty()) recovered.add("customPineScripts")
                items
            } else { degraded.add("customPineScripts"); emptyList() }
        } ?: emptyList()

        val pinnedChatIds = LocalPrefsBackupDecoders.decodeStringIdSetSection(
            root["pinnedChatIds"], "pinnedChatIds", recovered, degraded, { droppedTotal += it },
        )

        val watchlistNotes = root["watchlistNotes"]?.let { elem ->
            val obj = elem as? JsonObject
            if (obj != null) {
                val (notes, dropped) = LocalPrefsBackupDecoders.decodeWatchlistNotesObject(obj, codec)
                droppedTotal += dropped
                if (dropped > 0) degraded.add("watchlistNotes")
                if (notes.isNotEmpty() || obj.isEmpty()) recovered.add("watchlistNotes")
                notes
            } else { degraded.add("watchlistNotes"); emptyMap() }
        } ?: emptyMap()

        val indicatorFavorites = LocalPrefsBackupDecoders.decodeStringIdSetSection(
            root["indicatorFavorites"], "indicatorFavorites", recovered, degraded, { droppedTotal += it },
        )

        val promptTemplates = root["promptTemplates"]?.let { elem ->
            val arr = elem as? JsonArray
            if (arr != null) {
                val rawList = arr.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull }
                val dropped = (arr.size - rawList.size).coerceAtLeast(0)
                if (dropped > 0) { droppedTotal += dropped; degraded.add("promptTemplates") }
                recovered.add("promptTemplates")
                PromptTemplatesHelper.decodeTemplates(PromptTemplatesHelper.encodeTemplates(rawList))
            } else { degraded.add("promptTemplates"); emptyList() }
        } ?: emptyList()

        return DecodedSnapshotResult(
            snapshot = LocalPrefsSnapshot(
                schemaVersion = SCHEMA_VERSION, appLang = appLang, chartStyle = chartStyle,
                activeTimeframe = activeTimeframe, activeIndicators = activeIndicators,
                autoReadReplies = autoReadReplies, watchlist = watchlist, alerts = alerts,
                riskGuardrails = riskGuardrails, persona = persona, customPineScripts = customPineScripts,
                pinnedChatIds = pinnedChatIds, watchlistNotes = watchlistNotes,
                indicatorFavorites = indicatorFavorites, promptTemplates = promptTemplates,
            ),
            report = SectionRecoveryReport(recovered, degraded, droppedTotal, ignoredSecrets),
        )
    }

    /** Reads non-secret settings from any key/value backing store. */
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
