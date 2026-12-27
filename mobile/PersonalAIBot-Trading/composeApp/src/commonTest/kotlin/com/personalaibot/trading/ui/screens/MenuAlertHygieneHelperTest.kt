package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MenuAlertHygieneHelperTest {

    private fun alert(
        id: String,
        active: Boolean = true,
        triggered: Boolean = false,
        note: String = "breakout",
    ) = PriceAlertItem(
        id = id,
        symbol = "BTCUSDT",
        condition = "ABOVE",
        targetPrice = 100_000.0,
        note = note,
        active = active,
        triggered = triggered,
    )

    @Test
    fun classifiesCleanNeedsNotesAndClutteredTiers() {
        val clean = MenuAlertHygieneHelper.summarize(
            listOf(
                alert("1", note = "TP1"),
                alert("2", note = "SL"),
                alert("3", triggered = true),
            ),
        )
        assertEquals(AlertHygieneTier.CLEAN, clean.tier)
        assertEquals(2, clean.activeCount)
        assertEquals(1, clean.triggeredCount)
        assertEquals(0, clean.disabledCount)
        assertEquals(100, clean.notedActivePct)

        val needsNotes = MenuAlertHygieneHelper.summarize(
            listOf(
                alert("1", note = ""),
                alert("2", note = "   "),
                alert("3", note = "entry"),
            ),
        )
        assertEquals(AlertHygieneTier.NEEDS_NOTES, needsNotes.tier)
        assertEquals(2, needsNotes.unNotedActiveCount)
        assertEquals(33, needsNotes.notedActivePct)

        val cluttered = MenuAlertHygieneHelper.summarize(
            listOf(
                alert("1", active = true, triggered = false),
                alert("2", active = true, triggered = true),
                alert("3", active = false, triggered = false),
                alert("4", active = false, triggered = true),
            ),
        )
        assertEquals(AlertHygieneTier.CLUTTERED, cluttered.tier)
        assertEquals(1, cluttered.activeCount)
        assertEquals(2, cluttered.triggeredCount)
        assertEquals(1, cluttered.disabledCount)
        assertEquals(75, cluttered.inactiveSharePct)
    }

    @Test
    fun handlesEmptyListGracefully() {
        val empty = MenuAlertHygieneHelper.summarize(emptyList())
        assertEquals(AlertHygieneTier.EMPTY, empty.tier)
        assertEquals(0, empty.totalAlerts)
        assertEquals(0, empty.activeCount)
        assertEquals(0, empty.notedActivePct)
        assertEquals(0, empty.inactiveSharePct)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryTier() {
        for (tier in AlertHygieneTier.entries) {
            val badges = AppLang.entries.map { MenuAlertHygieneHelper.badgeText(tier, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }
        val sample = MenuAlertHygieneHelper.summarize(
            listOf(alert("1"), alert("2", triggered = true), alert("3", active = false)),
        )
        val texts = AppLang.entries.map { MenuAlertHygieneHelper.pillText(sample, it) }
        assertTrue(texts.all { it.isNotBlank() })
        assertEquals(AppLang.entries.size, texts.toSet().size)
    }
}
