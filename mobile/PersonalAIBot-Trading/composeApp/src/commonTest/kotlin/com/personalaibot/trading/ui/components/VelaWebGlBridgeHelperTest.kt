package com.personalaibot.trading.ui.components

import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.MarketBar
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class VelaWebGlBridgeHelperTest {

    @Test
    fun mapsTimeframesAndIndicatorsCleanly() {
        assertEquals("1", VelaWebGlBridgeHelper.timeframeToVela("1m"))
        assertEquals("15", VelaWebGlBridgeHelper.timeframeToVela("15m"))
        assertEquals("60", VelaWebGlBridgeHelper.timeframeToVela("1h"))
        assertEquals("240", VelaWebGlBridgeHelper.timeframeToVela("4h"))
        assertEquals("1D", VelaWebGlBridgeHelper.timeframeToVela("1d"))
        assertEquals("1W", VelaWebGlBridgeHelper.timeframeToVela("1w"))

        val mapped = VelaWebGlBridgeHelper.mapIndicatorIdsToVelaNative(
            setOf("ema20_50", "rsi", "vela-supertrend", "vela-vpvr", "  "),
        )
        assertEquals(listOf("ema", "rsi", "supertrend", "vpvr"), mapped)
    }

    @Test
    fun buildsSanitizedJsonPayloadWithEnabledPineScripts() {
        val bars = listOf(
            MarketBar(1_798_000_000L, 3500.0, 3510.0, 3495.0, 3505.0, 120.0),
            MarketBar(1_798_000_900_000L, Double.NaN, 3515.0, 3500.0, 3512.0, -5.0),
            MarketBar(1_798_001_800_000L, 3505.0, 3520.0, 3502.0, 3518.0, Double.NaN),
        )
        val scripts = listOf(
            CustomPineScript(id = "p1", name = "My EMA", fileName = "my_ema.pine", source = "indicator('EMA')\nplot(close)"),
            CustomPineScript(id = "p2", name = "Disabled", fileName = "disabled.pine", source = "indicator('Off')"),
        )

        val raw = VelaWebGlBridgeHelper.buildSyncPayloadJson(
            symbol = "OANDA:XAUUSD",
            timeframe = "15m",
            bars = bars,
            activeIndicatorIds = setOf("rsi", "vela-vwap", "p1"),
            customPineScripts = scripts,
            replayKey = "replay-40",
        )
        val obj = Json.parseToJsonElement(raw) as JsonObject
        assertEquals("OANDA:XAUUSD", (obj["symbol"] as JsonPrimitive).contentOrNull)
        assertEquals("15", (obj["timeframe"] as JsonPrimitive).contentOrNull)
        assertEquals("replay-40", (obj["replayKey"] as JsonPrimitive).contentOrNull)

        val outBars = obj["bars"] as JsonArray
        assertEquals(2, outBars.size, "NaN bar must be dropped")
        val firstBar = outBars[0] as JsonObject
        assertEquals("1798000000000", (firstBar["time"] as JsonPrimitive).contentOrNull, "seconds normalized to ms for Vela")
        val secondBar = outBars[1] as JsonObject
        assertEquals("1798001800000", (secondBar["time"] as JsonPrimitive).contentOrNull, "ms preserved verbatim")
        assertEquals("0.0", (secondBar["volume"] as JsonPrimitive).contentOrNull, "NaN volume clamped to 0.0")

        val outScripts = obj["pineScripts"] as JsonArray
        assertEquals(1, outScripts.size)
        assertTrue(outScripts[0].toString().contains("My EMA"))
    }
}
