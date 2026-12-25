package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.memory.MemoryStatsSnapshot
import com.personalaibot.trading.model.LiveSessionSnapshot
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TpmGovernorSnapshot
import com.personalaibot.trading.model.TradingUiState
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MobileDiagnosticsHelperTest {

    @Test
    fun summarize_reportsHealthyStateWhenKeyOnnxAndLowTpmPresent() {
        val state = TradingUiState(
            killSwitchOn = false,
            onnxLoaded = true,
            liveSession = LiveSessionSnapshot(
                hasApiKey = true,
                tpm = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 6_500),
            ),
            memoryStats = MemoryStatsSnapshot(
                coreCount = 4,
                workingCount = 12,
                archivalCount = 20,
                embeddedCount = 18,
                graphNodesCount = 8,
                graphEdgesCount = 10,
                activeVectorSpace = "gemma2-768d",
            ),
            alerts = listOf(
                PriceAlertItem("1", "BTCUSDT", "ABOVE", 95000.0, "", active = true, triggered = false),
                PriceAlertItem("2", "ETHUSDT", "BELOW", 3000.0, "", active = false, triggered = true),
            ),
            positions = listOf(
                PositionItem(id = "p1", symbol = "BTCUSDT", side = "long", quantity = 0.1, averageEntryPrice = 90000.0, currentPrice = 91000.0, unrealizedPnl = 100.0, unrealizedPnlPct = 1.1),
                PositionItem(id = "p2", symbol = "ETHUSDT", side = "long", quantity = 0.0, averageEntryPrice = 3000.0, currentPrice = 3000.0),
            ),
        )
        val diag = MobileDiagnosticsHelper.summarize(state)
        assertEquals(DiagSeverity.OK, diag.overallSeverity)
        assertEquals(6, diag.okChecks)
        assertEquals("KEY ••••", diag.apiKeyMasked)
        assertEquals(90, diag.embeddedCoveragePct)
        assertEquals(54, diag.totalMemoryItems)
        assertEquals(10, diag.tpmUtilizationPct)
        assertEquals(1, diag.activeAlertsCount)
        assertEquals(1, diag.triggeredAlertsCount)
        assertEquals(1, diag.openPositionsCount)
        assertTrue(diag.onnxReady)
    }

    @Test
    fun summarize_flagsKillSwitchAndHighTpmAsAlert() {
        val state = TradingUiState(
            killSwitchOn = true,
            onnxLoaded = false,
            liveSession = LiveSessionSnapshot(
                hasApiKey = false,
                tpm = TpmGovernorSnapshot(limitTpm = 10_000, usedTpm = 9_500),
            ),
            memoryStats = MemoryStatsSnapshot(archivalCount = 10, embeddedCount = 2),
        )
        val diag = MobileDiagnosticsHelper.summarize(state)
        assertEquals(DiagSeverity.ALERT, diag.overallSeverity)
        assertEquals("LOCAL", diag.apiKeyMasked)
        assertEquals(95, diag.tpmUtilizationPct)
        assertEquals(20, diag.embeddedCoveragePct)
        assertFalse(diag.onnxReady)
        assertEquals(DiagSeverity.ALERT, diag.items.first { it.id == "safety" }.severity)
        assertEquals(DiagSeverity.ALERT, diag.items.first { it.id == "tpm" }.severity)
        assertEquals(DiagSeverity.WARN, diag.items.first { it.id == "memory" }.severity)
    }

    @Test
    fun summarize_handlesZeroTpmLimitAndDownloadProgressSafely() {
        val state = TradingUiState(
            onnxLoaded = false,
            onnxDownloadProgress = 0.42f,
            liveSession = LiveSessionSnapshot(
                hasApiKey = false,
                tpm = TpmGovernorSnapshot(limitTpm = 0, usedTpm = 100, utilizationPct = Double.NaN),
            ),
            memoryStats = MemoryStatsSnapshot(archivalCount = 0, embeddedCount = 5),
        )
        val diag = MobileDiagnosticsHelper.summarize(state)
        assertEquals(0, diag.tpmUtilizationPct)
        assertEquals(0, diag.embeddedCoveragePct)
        assertEquals("DL 42%", diag.onnxLabel)
    }
}
