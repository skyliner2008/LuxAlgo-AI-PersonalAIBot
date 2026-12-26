package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LocalStorageAuditHelperTest {

    @Test
    fun classifiesLeanNormalAndHeavyFootprintsAndHeaviestCategory() {
        val lean = LocalStorageAuditHelper.summarizeCounts(
            watchlistCount = 10,
            alertsCount = 2,
            pineScriptsCount = 1,
            chatMessagesCount = 5,
            pinnedChatCount = 1,
            closedTradesCount = 4,
            memoryItemsCount = 10,
            embeddedVectorsCount = 2,
        )
        assertEquals(StorageFootprintTier.LEAN, lean.tier)
        assertEquals(32, lean.totalItems)
        assertEquals("memory", lean.heaviestId)

        val normal = LocalStorageAuditHelper.summarizeCounts(
            watchlistCount = 20,
            alertsCount = 10,
            pineScriptsCount = 4,
            chatMessagesCount = 40,
            pinnedChatCount = 5,
            closedTradesCount = 20,
            memoryItemsCount = 120,
            embeddedVectorsCount = 80,
        )
        assertEquals(StorageFootprintTier.NORMAL, normal.tier)

        val heavy = LocalStorageAuditHelper.summarizeCounts(
            watchlistCount = 30,
            alertsCount = 20,
            pineScriptsCount = 10,
            chatMessagesCount = 100,
            pinnedChatCount = 10,
            closedTradesCount = 50,
            memoryItemsCount = 600,
            embeddedVectorsCount = 600,
        )
        assertEquals(StorageFootprintTier.HEAVY, heavy.tier)
        assertEquals("memory", heavy.heaviestId)
    }

    @Test
    fun guardsNegativeCountsAndFormatsByteUnits() {
        val zero = LocalStorageAuditHelper.summarizeCounts(
            watchlistCount = -5,
            alertsCount = -1,
            pineScriptsCount = 0,
            chatMessagesCount = 0,
            pinnedChatCount = 0,
            closedTradesCount = 0,
            memoryItemsCount = 0,
            embeddedVectorsCount = 0,
        )
        assertEquals(0, zero.totalItems)
        assertEquals(0L, zero.estTotalBytes)
        assertNull(zero.heaviestId)
        assertEquals("512 B", LocalStorageAuditHelper.formatBytes(512L))
        assertEquals("1.5 KB", LocalStorageAuditHelper.formatBytes(1_536L))
        assertEquals("2.00 MB", LocalStorageAuditHelper.formatBytes(2_097_152L))
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { LocalStorageAuditHelper.headerLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { LocalStorageAuditHelper.tierLabel(StorageFootprintTier.LEAN, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { LocalStorageAuditHelper.rowLabel("memory", it) }.toSet().size)
        assertTrue(LocalStorageAuditHelper.formatBytes(-10L) == "0 B")
    }
}
