package com.personalaibot.trading.state

import com.personalaibot.trading.memory.MemoryCurationHelper
import com.personalaibot.trading.memory.MemorySearchHit
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.ui.screens.AlertLadderLevel
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Cycle 294: Verifies extracted `AlertMutationsCoordinator` and `MarketAndOfflineCoordinator`
 * plus offline/timeout resilience across cached watchlist, alerts, and 5-Layer Memory helpers.
 */
class OfflineResilienceAndCoordinatorTest {

    @Test
    fun alertMutationsCoordinatorHandlesCrudLadderAndOfflinePriceGaps() {
        val (afterAdd, created) = assertNotNull(
            AlertMutationsCoordinator.createAlert(
                existing = emptyList(),
                symbol = " btcusdt ",
                fallbackSymbol = "NVDA",
                condition = "above",
                targetPrice = 100_000.0,
                note = "",
                alertId = "al-1",
            ),
        )
        assertEquals("BTCUSDT", created.symbol)
        assertEquals("ABOVE", created.condition)
        assertEquals(1, afterAdd.size)

        // Invalid price rejected safely
        assertNull(
            AlertMutationsCoordinator.createAlert(afterAdd, "NVDA", "NVDA", "ABOVE", Double.NaN, "", "al-bad"),
        )

        var seq = 2
        val (afterLadder, addedLevels) = AlertMutationsCoordinator.createAlertLadder(
            existing = afterAdd,
            symbol = "nvda",
            fallbackSymbol = "BTCUSDT",
            levels = listOf(
                AlertLadderLevel("BELOW", 120.0, -2.0, "Support"),
                AlertLadderLevel("ABOVE", 150.0, 2.0, "Resistance"),
            ),
            idFactory = { "al-${seq++}" },
        )
        assertEquals(2, addedLevels.size)
        assertEquals(3, afterLadder.size)

        // Offline empty or NaN quote map must leave all alerts intact without crashing
        val offlineEval = AlertMutationsCoordinator.evaluateTriggers(afterLadder, emptyMap())
        assertNull(offlineEval.firedAlert)
        assertEquals(3, offlineEval.nextAlerts.count { it.active && !it.triggered })

        val nanEval = AlertMutationsCoordinator.evaluateTriggers(afterLadder, mapOf("BTCUSDT" to Double.NaN))
        assertNull(nanEval.firedAlert)

        // Valid live tick triggers BTCUSDT alert cleanly
        val hitEval = AlertMutationsCoordinator.evaluateTriggers(afterLadder, mapOf("BTCUSDT" to 100_500.0))
        assertEquals("al-1", hitEval.firedAlert?.id)
        val triggered = hitEval.nextAlerts.first { it.id == "al-1" }
        assertTrue(triggered.triggered && !triggered.active)

        // Rearm, edit, delete
        val (rearmedList, rearmed) = AlertMutationsCoordinator.rearmAlert(hitEval.nextAlerts, "al-1")
        assertNotNull(rearmed)
        assertTrue(rearmed.active && !rearmed.triggered)

        val (editedList, edited) = AlertMutationsCoordinator.updateAlert(rearmedList, "al-1", "BELOW", 95_000.0, "Support")
        assertNotNull(edited)
        assertEquals("BELOW", edited.condition)
        assertEquals(95_000.0, edited.targetPrice)

        val deleted = AlertMutationsCoordinator.deleteAlert(editedList, "al-1")
        assertEquals(2, deleted.size)
    }

    @Test
    fun marketAndOfflineCoordinatorPreservesCacheAndComputesBackoff() {
        assertEquals(8_000L, MarketAndOfflineCoordinator.nextMarketPollDelayMs(0))
        assertEquals(16_000L, MarketAndOfflineCoordinator.nextMarketPollDelayMs(1))
        assertEquals(32_000L, MarketAndOfflineCoordinator.nextMarketPollDelayMs(2))
        assertEquals(60_000L, MarketAndOfflineCoordinator.nextMarketPollDelayMs(3))
        assertEquals(60_000L, MarketAndOfflineCoordinator.nextMarketPollDelayMs(10))

        val cached = listOf(
            WatchlistItem(
                symbol = "BINANCE:BTCUSDT",
                displayTitle = "BTCUSDT",
                subtitle = "Bitcoin",
                exchange = "BINANCE",
                feedMode = "crypto",
                assetClass = "crypto",
                price = 98_500.0,
                changePct = 1.2,
                decimals = 2,
            ),
            WatchlistItem(
                symbol = "NASDAQ:NVDA",
                displayTitle = "NVDA",
                subtitle = "NVIDIA",
                exchange = "NASDAQ",
                feedMode = "tradingview",
                assetClass = "equity",
                price = 135.0,
                changePct = -0.5,
                decimals = 2,
            ),
        )

        // Offline empty updates keep cache verbatim
        assertEquals(cached, MarketAndOfflineCoordinator.mergeQuoteUpdates(cached, emptyMap()))

        // Partial/corrupt quote preserves NVDA and rejects NaN changePct cleanly
        val merged = MarketAndOfflineCoordinator.mergeQuoteUpdates(
            cached,
            mapOf(
                "BTCUSDT" to StandaloneMarketClient.LiveQuoteUpdate(price = 99_100.0, changePct = Double.NaN, rating = "BUY"),
                "NVDA" to StandaloneMarketClient.LiveQuoteUpdate(price = -1.0, changePct = 2.0),
            ),
        )
        assertEquals(99_100.0, merged[0].price)
        assertEquals(1.2, merged[0].changePct)
        assertEquals("BUY", merged[0].rating)
        assertEquals(135.0, merged[1].price)

        // Historical bar dedup + sort
        val hist = MarketAndOfflineCoordinator.mergeHistoricalBars(
            older = listOf(
                MarketBar(2000L, 10.0, 11.0, 9.0, 10.5, 1.0),
                MarketBar(1000L, 9.0, 10.0, 8.5, Double.NaN, 1.0),
                MarketBar(1000L, 9.0, 10.0, 8.5, 9.5, 1.0),
            ),
            current = listOf(MarketBar(2000L, 10.0, 11.0, 9.0, 10.5, 1.0), MarketBar(3000L, 10.5, 12.0, 10.0, 11.5, 2.0)),
        )
        assertEquals(listOf(1000L, 2000L, 3000L), hist.map { it.time })

        // Search mapping + Pine compaction keep //@version header and drop comment lines
        val item = MarketAndOfflineCoordinator.buildWatchlistItemFromSearch(
            TradingViewSearchResult(symbol = "SET:PTT", ticker = "PTT", description = "PTT PCL", exchange = "SET", market = "thailand", close = 34.25, changePct = 0.7),
        )
        assertEquals("SET:PTT", item.symbol)
        assertEquals("equity", item.assetClass)

        val compacted = MarketAndOfflineCoordinator.compactPineForStorage("//@version=6\n// comment\nplot(close) // inline\n\n")
        assertTrue(compacted.startsWith("//@version=6"))
        assertTrue(!compacted.contains("// comment") && compacted.contains("plot(close)"))
    }

    @Test
    fun offlineMemoryHelpersRemainResponsiveWithoutEmbeddings() {
        // Simulates offline keyword-only retrieval when cloud/ONNX embedding providers are unavailable
        val kwHits = listOf(
            MemorySearchHit(id = 1L, content = "Risk max 1% per trade in choppy range", score = 0.8f, sourceRole = "playbook", vectorSpace = null, semantic = false),
            MemorySearchHit(id = 2L, content = "Risk max 1% per trade in choppy range!", score = 0.7f, sourceRole = "playbook", vectorSpace = null, semantic = false),
            MemorySearchHit(id = 3L, content = "Avoid counter-trend entries against HTF trend", score = 0.6f, sourceRole = "lesson", vectorSpace = null, semantic = false),
        )
        val merged = MemoryCurationHelper.mergeSemanticAndKeyword(emptyList(), kwHits, limit = 5)
        assertEquals(2, merged.size)
        assertEquals(1L, merged[0].id)
        assertEquals(3L, merged[1].id)
    }
}
