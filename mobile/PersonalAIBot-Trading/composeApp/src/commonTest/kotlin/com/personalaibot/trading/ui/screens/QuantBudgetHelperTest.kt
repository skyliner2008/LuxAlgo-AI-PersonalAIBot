package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.memory.ArchivalFactRow
import com.personalaibot.trading.memory.MemoryStatsSnapshot
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.TpmGovernorSnapshot
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class QuantBudgetHelperTest {

    @Test
    fun classifiesOkBusyNearCapAndHandlesThrottledOrZeroLimit() {
        val stats = MemoryStatsSnapshot()
        val ok = QuantBudgetHelper.evaluate(
            tpm = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 13_000, throttled = false),
            memoryStats = stats,
            coreIdentity = emptyMap(),
            archivalFacts = emptyList(),
            chatMessages = emptyList(),
        )
        assertEquals(QuantBudgetTier.OK, ok.tier)
        assertEquals(52_000, ok.remainingTpm)
        assertEquals("80%", QuantBudgetHelper.formatHeadroomPct(ok.headroomPct))

        val busy = QuantBudgetHelper.evaluate(
            tpm = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 39_000, throttled = false),
            memoryStats = stats,
            coreIdentity = emptyMap(),
            archivalFacts = emptyList(),
            chatMessages = emptyList(),
        )
        assertEquals(QuantBudgetTier.BUSY, busy.tier)

        val nearCap = QuantBudgetHelper.evaluate(
            tpm = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 49_000, throttled = false),
            memoryStats = stats,
            coreIdentity = emptyMap(),
            archivalFacts = emptyList(),
            chatMessages = emptyList(),
        )
        assertEquals(QuantBudgetTier.NEAR_CAP, nearCap.tier)

        val throttled = QuantBudgetHelper.evaluate(
            tpm = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 1_000, throttled = true),
            memoryStats = stats,
            coreIdentity = emptyMap(),
            archivalFacts = emptyList(),
            chatMessages = emptyList(),
        )
        assertEquals(QuantBudgetTier.NEAR_CAP, throttled.tier)

        val zeroLimit = QuantBudgetHelper.evaluate(
            tpm = TpmGovernorSnapshot(limitTpm = 0, usedTpm = 100),
            memoryStats = stats,
            coreIdentity = emptyMap(),
            archivalFacts = emptyList(),
            chatMessages = emptyList(),
        )
        assertEquals(QuantBudgetTier.NEAR_CAP, zeroLimit.tier)
        assertEquals(0, zeroLimit.remainingTpm)
        assertEquals(0.0, zeroLimit.headroomPct)
    }

    @Test
    fun computesMemoryCharFootprintAndEstimatedContextTokens() {
        val summary = QuantBudgetHelper.evaluate(
            tpm = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 0),
            memoryStats = MemoryStatsSnapshot(coreCount = 2, workingCount = 4, archivalCount = 5, graphEdgesCount = 3),
            coreIdentity = mapOf("role" to "quant"), // 4 + 5 = 9 chars
            archivalFacts = listOf(ArchivalFactRow(id = 1L, content = "1234567890")), // 10 chars
            chatMessages = listOf(
                ChatMessageItem(id = "m1", role = "user", content = "abcdef", createdAt = ""), // 6 chars
            ),
        )
        assertEquals(25, summary.memoryChars)
        assertEquals(7, summary.estimatedContextTokens) // ceil(25 / 4) = 7
        assertEquals(14, summary.memoryItemCount)
    }

    @Test
    fun formatsCompactCountsAndAllFiveLanguageLabels() {
        assertEquals("0", QuantBudgetHelper.formatCompactCount(0))
        assertEquals("850", QuantBudgetHelper.formatCompactCount(850))
        assertEquals("1.2K", QuantBudgetHelper.formatCompactCount(1_240))
        assertEquals("65K", QuantBudgetHelper.formatCompactCount(65_000))
        assertEquals("0%", QuantBudgetHelper.formatHeadroomPct(Double.NaN))

        for (lang in AppLang.entries) {
            for (tier in QuantBudgetTier.entries) {
                assertTrue(QuantBudgetHelper.tierLabel(tier, lang).isNotBlank())
            }
            assertTrue(QuantBudgetHelper.contextLabel(1_400, lang).contains("1.4K"))
            assertTrue(QuantBudgetHelper.headroomLabel(82.0, lang).contains("82%"))
        }
        assertEquals("NEAR CAP", QuantBudgetHelper.tierLabel(QuantBudgetTier.NEAR_CAP, AppLang.EN))
        assertEquals("ใกล้เต็ม", QuantBudgetHelper.tierLabel(QuantBudgetTier.NEAR_CAP, AppLang.TH))
        assertEquals("接近上限", QuantBudgetHelper.tierLabel(QuantBudgetTier.NEAR_CAP, AppLang.ZH))
        assertEquals("GẦN ĐẦY", QuantBudgetHelper.tierLabel(QuantBudgetTier.NEAR_CAP, AppLang.VI))
        assertEquals("HAMPIR PENUH", QuantBudgetHelper.tierLabel(QuantBudgetTier.NEAR_CAP, AppLang.ID))
    }
}
