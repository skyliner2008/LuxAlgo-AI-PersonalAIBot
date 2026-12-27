package com.personalaibot.trading.storage

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.ui.screens.WatchlistNotesHelper
import com.personalaibot.trading.ui.screens.WatchlistSymbolNote
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LocalPrefsBackupCodecTest {

    private fun sampleWatchlistItem(symbol: String, price: Double, pinned: Boolean = false) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = "Test Asset",
        exchange = "BINANCE",
        feedMode = "live",
        assetClass = "crypto",
        price = price,
        changePct = 1.25,
        decimals = 2,
        categories = listOf(WatchlistCategory.CRYPTO_MAJORS),
        pinned = pinned,
    )

    @Test
    fun fullBackupRestoreRoundTripsAllSectionsAndRedactsSecrets() {
        val backing = LinkedHashMap<String, String>()
        backing["gemini_api_key"] = "AIzaSECRET-SHOULD-NEVER-EXPORT"

        val original = LocalPrefsBackupCodec.LocalPrefsSnapshot(
            appLang = AppLang.EN,
            chartStyle = ChartStyle.HEIKIN_ASHI,
            activeTimeframe = "4h",
            activeIndicators = setOf("ema-20-50", "smc-ob", "rsi"),
            autoReadReplies = true,
            watchlist = listOf(
                sampleWatchlistItem("ETHUSDT", 3_200.5, pinned = false),
                sampleWatchlistItem("BTCUSDT", 95_000.0, pinned = true),
            ),
            alerts = listOf(
                PriceAlertItem("a1", "BTCUSDT", "ABOVE", 96_500.0, "Breakout", active = true, triggered = false, createdAt = "2026-12-27"),
            ),
            riskGuardrails = RiskGuardrailsConfig(
                maxDailyLossUsd = 2_500.0,
                maxPositionNotionalUsd = 15_000.0,
                riskPerTradePct = 1.25,
                killSwitchArmed = true,
            ),
            persona = AiPersonaConfig(
                agentName = "Jarvis",
                userName = "Boss",
                voiceName = "Charon",
                gender = "male",
                politeness = "khrap",
                aiLanguage = "th",
                tradingStyle = "SMC Liquidity Sweep",
                riskRule = "Max 0.75% risk/trade",
            ),
            customPineScripts = listOf(
                CustomPineScript("pine-ob", "OB Sweep", "ob.pine", "//@version=5\nindicator('OB')", overlay = true, addedAt = 1234L),
            ),
            pinnedChatIds = setOf("m-10", "m-2"),
            watchlistNotes = mapOf(
                "BTCUSDT" to WatchlistSymbolNote(tags = listOf("SMC", "Sweep"), note = "Wait London low", updatedAtMs = 5000L),
            ),
            indicatorFavorites = setOf("smc-ob", "vwap"),
            promptTemplates = listOf("Check {sym} on {tf}", "Audit R:R for {sym}"),
        )

        LocalPrefsBackupCodec.restoreToPrefs(original) { k, v -> backing[k] = v }
        assertEquals("AIzaSECRET-SHOULD-NEVER-EXPORT", backing["gemini_api_key"])

        val exportedFromPrefs = LocalPrefsBackupCodec.exportFromPrefs { k, d -> backing[k] ?: d }
        val encodedJson = LocalPrefsBackupCodec.encodeSnapshot(exportedFromPrefs)
        assertFalse(encodedJson.contains("AIzaSECRET"), "Exported backup must never leak API key")
        assertFalse(encodedJson.contains("gemini_api_key"), "Exported backup must not include secret key")

        val decoded = LocalPrefsBackupCodec.decodeSnapshot(encodedJson)
        assertTrue(decoded.report.degradedSections.isEmpty(), "Clean snapshot must have zero degraded sections: ${decoded.report.degradedSections}")
        assertEquals(0, decoded.report.droppedItems)
        assertEquals(AppLang.EN, decoded.snapshot.appLang)
        assertEquals(ChartStyle.HEIKIN_ASHI, decoded.snapshot.chartStyle)
        assertEquals("4h", decoded.snapshot.activeTimeframe)
        assertEquals(setOf("ema-20-50", "smc-ob", "rsi"), decoded.snapshot.activeIndicators)
        assertTrue(decoded.snapshot.autoReadReplies)
        assertEquals(listOf("BTCUSDT", "ETHUSDT"), decoded.snapshot.watchlist.map { it.symbol })
        assertEquals(1, decoded.snapshot.alerts.size)
        assertEquals(2_500.0, decoded.snapshot.riskGuardrails.maxDailyLossUsd)
        assertTrue(decoded.snapshot.riskGuardrails.killSwitchArmed)
        assertEquals("Jarvis", decoded.snapshot.persona.agentName)
        assertEquals("Charon", decoded.snapshot.persona.voiceName)
        assertEquals(listOf("pine-ob"), decoded.snapshot.customPineScripts.map { it.id })
        assertEquals(setOf("m-10", "m-2"), decoded.snapshot.pinnedChatIds)
        assertEquals(listOf("SMC", "Sweep"), decoded.snapshot.watchlistNotes["BTCUSDT"]?.tags)
        assertEquals(setOf("smc-ob", "vwap"), decoded.snapshot.indicatorFavorites)
        assertEquals(listOf("Check {sym} on {tf}", "Audit R:R for {sym}"), decoded.snapshot.promptTemplates)
    }

    @Test
    fun partialElementCorruptionPreservesValidEntriesAndKillSwitch() {
        val messyWatchlist = """
            [
              {"symbol":"BTCUSDT","displayTitle":"BTC","subtitle":"s","exchange":"BINANCE","feedMode":"live","assetClass":"crypto","price":95000.0,"changePct":2.1,"decimals":2,"bid":null,"ask":-5.0},
              {"symbol":"BAD_NAN","displayTitle":"Bad","subtitle":"s","exchange":"BINANCE","feedMode":"live","assetClass":"crypto","price":NaN,"changePct":0.0,"decimals":2},
              {"symbol":"","displayTitle":"Blank","subtitle":"s","exchange":"BINANCE","feedMode":"live","assetClass":"crypto","price":100.0,"changePct":0.0,"decimals":2},
              {"symbol":"BTCUSDT","displayTitle":"Dup","subtitle":"s","exchange":"BINANCE","feedMode":"live","assetClass":"crypto","price":1.0,"changePct":0.0,"decimals":2},
              {"symbol":"ETHUSDT","displayTitle":"ETH","subtitle":"s","exchange":"BINANCE","feedMode":"live","assetClass":"crypto","price":3200.0,"changePct":-0.5,"decimals":2,"bid":3199.5,"ask":3200.5}
            ]
        """.trimIndent()
        val (wl, wlDropped) = LocalPrefsBackupCodec.decodeWatchlist(messyWatchlist)
        assertEquals(listOf("BTCUSDT", "ETHUSDT"), wl.map { it.symbol })
        assertEquals(3, wlDropped)
        assertNull(wl[0].ask, "Negative ask must be stripped while keeping valid BTCUSDT row")
        assertEquals(3199.5, wl[1].bid)

        val messyAlerts = """
            [
              {"id":"ok1","symbol":"BTCUSDT","condition":"above","targetPrice":100000.0,"note":"TP"},
              {"id":"badCond","symbol":"BTCUSDT","condition":"SIDEWAYS","targetPrice":100.0,"note":"bad"},
              {"id":"negPrice","symbol":"ETHUSDT","condition":"BELOW","targetPrice":-1.0,"note":"bad"},
              {"id":"ok1","symbol":"ETHUSDT","condition":"BELOW","targetPrice":2500.0,"note":"dupId"},
              {"id":"ok2","symbol":"XAUUSD","condition":"BELOW","targetPrice":2500.0,"note":"SL"}
            ]
        """.trimIndent()
        val (alerts, alertsDropped) = LocalPrefsBackupCodec.decodeAlerts(messyAlerts)
        assertEquals(listOf("ok1", "ok2"), alerts.map { it.id })
        assertEquals("ABOVE", alerts[0].condition)
        assertEquals(3, alertsDropped)

        val messyPines = """
            [
              {"id":"pine-a","name":"Good","fileName":"good.pine","source":"//@version=5"},
              {"id":"","name":"NoId","fileName":"bad.pine","source":"plot(close)"},
              {"id":"pine-empty","name":"EmptySrc","fileName":"e.pine","source":"   "},
              {"id":"pine-a","name":"Dup","fileName":"d.pine","source":"plot(1)"},
              {"id":"pine-b","name":"Second","fileName":"b.pine","source":"plot(close)"}
            ]
        """.trimIndent()
        val (pines, pinesDropped) = LocalPrefsBackupCodec.decodeCustomPineScripts(messyPines)
        assertEquals(listOf("pine-a", "pine-b"), pines.map { it.id })
        assertEquals(3, pinesDropped)

        val messyNotes = """
            {
              "BTCUSDT": {"tags":["SMC"],"note":"Valid note","updatedAtMs":100},
              "BAD": "not-an-object",
              "ETHUSDT": {"tags":["Range"],"note":"Also valid","updatedAtMs":200}
            }
        """.trimIndent()
        val (notes, notesDropped) = LocalPrefsBackupCodec.decodeWatchlistNotes(messyNotes)
        assertEquals(2, WatchlistNotesHelper.countAnnotatedSymbols(notes))
        assertEquals(1, notesDropped)
        assertEquals("Valid note", WatchlistNotesHelper.decodeNotes(messyNotes)["BTCUSDT"]?.note)

        // Partial corruption in risk_guardrails_v1 MUST NOT disarm killSwitchArmed or wipe valid caps!
        val partialGuardrails = """{"maxDailyLossUsd":1800.0,"maxPositionNotionalUsd":"corrupt","riskPerTradePct":NaN,"killSwitchArmed":true}"""
        val (cfg, degraded) = LocalPrefsBackupCodec.decodeRiskGuardrails(partialGuardrails)
        assertTrue(degraded)
        assertEquals(1_800.0, cfg.maxDailyLossUsd)
        assertEquals(RiskGuardrailsConfig().maxPositionNotionalUsd, cfg.maxPositionNotionalUsd)
        assertEquals(RiskGuardrailsConfig().riskPerTradePct, cfg.riskPerTradePct)
        assertTrue(cfg.killSwitchArmed, "Kill switch MUST remain armed on partial JSON corruption")
    }

    @Test
    fun corruptSnapshotSectionsDegradeIndependentlyAndSanitizePersona() {
        val mixedPayload = """
            {
              "schemaVersion": "unknown-v99",
              "gemini_api_key": "should-be-ignored",
              "appLang": "vi",
              "chartStyle": "invalid_style",
              "activeTimeframe": "999m",
              "alerts": "not-an-array",
              "riskGuardrails": {"maxDailyLossUsd":3000,"killSwitchArmed":true,"riskPerTradePct":"oops"},
              "persona": {"agentName":"Alpha\nInject","voiceName":"UnknownVoice","gender":"robot","politeness":"fancy","aiLanguage":"xx","tradingStyle":"  Swing 4h  ","riskRule":"Max 0.5%"},
              "watchlist": [{"symbol":"NVDA","displayTitle":"NVDA","subtitle":"US","exchange":"NASDAQ","feedMode":"live","assetClass":"equity","price":140.0,"changePct":1.5,"decimals":2}],
              "pinnedChatIds": ["p1", 123, "  ", "p2"],
              "promptTemplates": ["Valid {sym}", 42]
            }
        """.trimIndent()
        val result = LocalPrefsBackupCodec.decodeSnapshot(mixedPayload)
        assertEquals(1, result.report.ignoredSecretKeys)
        assertTrue("schemaVersion" in result.report.degradedSections)
        assertTrue("chartStyle" in result.report.degradedSections)
        assertTrue("activeTimeframe" in result.report.degradedSections)
        assertTrue("alerts" in result.report.degradedSections)
        assertTrue("riskGuardrails" in result.report.degradedSections)
        assertTrue("persona" in result.report.degradedSections)
        // Valid sibling sections survived untouched!
        assertEquals(AppLang.VI, result.snapshot.appLang)
        assertEquals(ChartStyle.CANDLES, result.snapshot.chartStyle)
        assertEquals("15m", result.snapshot.activeTimeframe)
        assertEquals(listOf("NVDA"), result.snapshot.watchlist.map { it.symbol })
        assertTrue(result.snapshot.alerts.isEmpty())
        assertEquals(3_000.0, result.snapshot.riskGuardrails.maxDailyLossUsd)
        assertTrue(result.snapshot.riskGuardrails.killSwitchArmed)
        assertEquals("Alpha Inject", result.snapshot.persona.agentName)
        assertEquals("Fola", result.snapshot.persona.voiceName)
        assertEquals("male", result.snapshot.persona.gender)
        assertEquals("khrap", result.snapshot.persona.politeness)
        assertEquals("auto", result.snapshot.persona.aiLanguage)
        assertEquals(setOf("p1", "p2"), result.snapshot.pinnedChatIds)
        assertEquals(listOf("Valid {sym}"), result.snapshot.promptTemplates)

        // Completely corrupt root payloads degrade safely
        for (bad in listOf("", "   ", "{not-json", "[1,2,3]")) {
            val res = LocalPrefsBackupCodec.decodeSnapshot(bad)
            assertTrue("root" in res.report.degradedSections)
            assertEquals(AppLang.TH, res.snapshot.appLang)
            assertEquals(LocalPrefsBackupCodec.DEFAULT_ACTIVE_INDICATORS, res.snapshot.activeIndicators)
        }
    }
}
