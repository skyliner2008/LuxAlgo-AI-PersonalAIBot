package com.personalaibot.trading.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.MarketBar
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject

/**
 * Pure KMP helper preparing sanitized payloads for the offline Android Vela WebGL2 + Vela-pinets bridge.
 */
object VelaWebGlBridgeHelper {

    private val BUILTIN_TO_VELA_NATIVE: Map<String, String> = mapOf(
        "ema20_50" to "ema",
        "sma20" to "sma",
        "sma50" to "sma",
        "sma200" to "sma",
        "vwap" to "vwap",
        "bb" to "bb",
        "supertrend" to "supertrend",
        "ichimoku" to "ichimoku",
        "psar" to "psar",
        "donchian" to "dc",
        "keltner" to "kc",
        "rsi" to "rsi",
        "macd" to "macd",
        "stoch" to "stoch",
        "cci" to "cci",
        "adx" to "adx",
        "atr" to "atr",
        "mfi" to "mfi",
        "obv" to "obv",
        "volume" to "volume",
    )

    fun timeframeToVela(tf: String): String = when (tf.trim().lowercase()) {
        "1m" -> "1"
        "3m" -> "3"
        "5m" -> "5"
        "15m" -> "15"
        "30m" -> "30"
        "1h" -> "60"
        "2h" -> "120"
        "4h" -> "240"
        "1d" -> "1D"
        "1w" -> "1W"
        else -> "15"
    }

    fun mapIndicatorIdsToVelaNative(activeIds: Set<String>): List<String> {
        val out = LinkedHashSet<String>()
        for (raw in activeIds) {
            val id = raw.trim().lowercase()
            if (id.isEmpty()) continue
            when {
                id.startsWith("vela-") -> {
                    val nativeType = id.removePrefix("vela-").trim()
                    if (nativeType.isNotEmpty()) out.add(nativeType)
                }
                BUILTIN_TO_VELA_NATIVE.containsKey(id) -> {
                    out.add(BUILTIN_TO_VELA_NATIVE.getValue(id))
                }
            }
        }
        return out.toList()
    }

    fun buildSyncPayloadJson(
        symbol: String,
        timeframe: String,
        bars: List<MarketBar>,
        activeIndicatorIds: Set<String>,
        customPineScripts: List<CustomPineScript>,
        replayKey: String = "live",
    ): String {
        val cleanBars = bars.filter {
            it.time > 0L &&
                it.open.isFinite() && it.high.isFinite() && it.low.isFinite() && it.close.isFinite() &&
                it.open > 0.0 && it.high > 0.0 && it.low > 0.0 && it.close > 0.0
        }
        val nativeIds = mapIndicatorIdsToVelaNative(activeIndicatorIds)
        val enabledScripts = customPineScripts.filter { it.id in activeIndicatorIds && it.source.isNotBlank() }

        val obj: JsonObject = buildJsonObject {
            put("symbol", JsonPrimitive(symbol.trim().ifEmpty { "BTCUSDT" }))
            put("timeframe", JsonPrimitive(timeframeToVela(timeframe)))
            put("replayKey", JsonPrimitive(replayKey))
            put(
                "bars",
                buildJsonArray {
                    for (b in cleanBars) {
                        val tsSec = if (b.time > 1_000_000_000_000L) b.time / 1000L else b.time
                        val vol = if (b.volume.isFinite() && b.volume >= 0.0) b.volume else 0.0
                        add(
                            buildJsonObject {
                                put("time", JsonPrimitive(tsSec))
                                put("open", JsonPrimitive(b.open))
                                put("high", JsonPrimitive(b.high))
                                put("low", JsonPrimitive(b.low))
                                put("close", JsonPrimitive(b.close))
                                put("volume", JsonPrimitive(vol))
                            },
                        )
                    }
                },
            )
            put(
                "nativeIndicators",
                JsonArray(nativeIds.map { JsonPrimitive(it) }),
            )
            put(
                "pineScripts",
                buildJsonArray {
                    for (sc in enabledScripts) {
                        add(
                            buildJsonObject {
                                put("id", JsonPrimitive(sc.id))
                                put("name", JsonPrimitive(sc.name))
                                put("source", JsonPrimitive(sc.source))
                            },
                        )
                    }
                },
            )
        }
        return obj.toString()
    }
}

/**
 * Offline Embedded Vela WebGL2 + `@luxalgo/vela-pinets` Chart View.
 * Runs 100% standalone from bundled APK assets on Android; falls back gracefully on iOS.
 */
@Composable
expect fun VelaWebGlChartView(
    symbol: String,
    timeframe: String,
    bars: List<MarketBar>,
    activeIndicatorIds: Set<String>,
    customPineScripts: List<CustomPineScript>,
    replayKey: String,
    modifier: Modifier = Modifier,
)
