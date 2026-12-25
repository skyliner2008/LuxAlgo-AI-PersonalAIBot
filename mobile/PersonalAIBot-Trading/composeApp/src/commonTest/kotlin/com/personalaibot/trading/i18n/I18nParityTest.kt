package com.personalaibot.trading.i18n

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class I18nParityTest {

    @Test
    fun all5LanguagesHaveCompleteNonBlankStrings() {
        assertEquals(setOf("th", "en", "zh", "vi", "id"), AppLang.entries.map { it.code }.toSet())
        for (lang in AppLang.entries) {
            val s = stringsFor(lang)
            val fields = listOf(
                s.navAlerts,
                s.alertsTitle,
                s.alertsNewBtn,
                s.alertsCreate,
                s.alertsCancel,
                s.chartQuickAlertTitle,
                s.chartAlertAbove,
                s.chartAlertBelow,
                s.chartAlertNoteHint,
                s.journalHistoryTitle,
                s.journalEmptyHistory,
                s.journalWinRate,
                s.journalProfitFactor,
                s.journalMaxDd,
            )
            assertTrue(fields.all { it.isNotBlank() }, "Blank localized string detected for ${lang.code}")
        }
    }
}
