package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PromptTemplatesHelperTest {

    @Test
    fun codec_roundTripsAndFallsBackToLocalizedDefaults() {
        val defaults = PromptTemplatesHelper.loadOrDefault("", AppLang.TH)
        assertEquals(3, defaults.size)
        assertTrue(defaults[0].contains("{sym}"))

        val encoded = PromptTemplatesHelper.encodeTemplates(
            listOf("  Check {sym} RSI  ", "Check {sym} rsi", "", "Plan {tf}"),
        )
        val decoded = PromptTemplatesHelper.decodeTemplates(encoded)
        assertEquals(listOf("Check {sym} RSI", "Plan {tf}"), decoded)
    }

    @Test
    fun addAndRemove_enforceEmptyDuplicateAndMaxCap() {
        var list = emptyList<String>()
        val (_, errEmpty) = PromptTemplatesHelper.addTemplate(list, "   ")
        assertEquals("EMPTY", errEmpty)

        val (l1, err1) = PromptTemplatesHelper.addTemplate(list, "Scan {sym}")
        assertNull(err1)
        list = l1

        val (_, errDup) = PromptTemplatesHelper.addTemplate(list, "scan {sym}")
        assertEquals("DUPLICATE", errDup)

        for (i in 2..PromptTemplatesHelper.MAX_TEMPLATES) {
            val (next, err) = PromptTemplatesHelper.addTemplate(list, "Prompt #$i")
            assertNull(err)
            list = next
        }
        assertEquals(PromptTemplatesHelper.MAX_TEMPLATES, list.size)

        val (_, errCap) = PromptTemplatesHelper.addTemplate(list, "Overflow")
        assertEquals("LIMIT", errCap)

        val afterRm = PromptTemplatesHelper.removeTemplate(list, 0)
        assertEquals(PromptTemplatesHelper.MAX_TEMPLATES - 1, afterRm.size)
        assertEquals(list, PromptTemplatesHelper.removeTemplate(list, 99))
    }

    @Test
    fun resolveTemplate_expandsSymbolAndTimeframePlaceholders() {
        val out = PromptTemplatesHelper.resolveTemplate("Analyze {sym} on {tf}", "EURUSD", "4h")
        assertEquals("Analyze EURUSD on 4h", out)
    }
}
