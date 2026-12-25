package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.RiskGuardrailsConfig
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RiskGuardrailPresetsHelperTest {

    @Test
    fun presetsMatchAndHaveDistinct5LanguageLabels() {
        assertEquals(3, RiskGuardrailPresetsHelper.PRESETS.size)
        assertEquals("prop-standard", RiskGuardrailPresetsHelper.matchingPresetId("5,000", "25,000", "0.75"))
        assertNull(RiskGuardrailPresetsHelper.matchingPresetId("3500", "15000", "1.0"))
        for (preset in RiskGuardrailPresetsHelper.PRESETS) {
            for (lang in AppLang.entries) {
                assertTrue(RiskGuardrailPresetsHelper.presetLabel(preset, lang).isNotBlank())
            }
        }
    }

    @Test
    fun validationCatchesEmptyOutOfRangeAndSoftWarnings() {
        val empty = RiskGuardrailPresetsHelper.validateDraft("", "25000", "0.75", false)
        assertFalse(empty.isValid)
        assertEquals(GuardrailIssue.EMPTY_OR_NAN, empty.dailyError)
        assertNull(empty.maxPosError)

        val outOfRange = RiskGuardrailPresetsHelper.validateDraft("50", "500000", "9.5", false)
        assertFalse(outOfRange.isValid)
        assertEquals(GuardrailIssue.OUT_OF_RANGE, outOfRange.dailyError)
        assertEquals(GuardrailIssue.OUT_OF_RANGE, outOfRange.maxPosError)
        assertEquals(GuardrailIssue.OUT_OF_RANGE, outOfRange.riskPctError)

        val highDaily = RiskGuardrailPresetsHelper.validateDraft("8000", "25000", "1.0", false, 100_000.0)
        assertTrue(highDaily.isValid)
        assertEquals(GuardrailIssue.HIGH_DAILY_LOSS_WARN, highDaily.warning)
        assertNotNull(highDaily.parsed)

        val highRisk = RiskGuardrailPresetsHelper.validateDraft("5000", "25000", "3.0", false, 100_000.0)
        assertTrue(highRisk.isValid)
        assertEquals(GuardrailIssue.HIGH_RISK_PCT_WARN, highRisk.warning)
    }

    @Test
    fun dirtyCheckIgnoresCommasAndDetectsChanges() {
        val current = RiskGuardrailsConfig(5_000.0, 25_000.0, 0.75, false)
        assertFalse(RiskGuardrailPresetsHelper.isDirty(current, "5,000", "25,000", "0.75", false))
        assertTrue(RiskGuardrailPresetsHelper.isDirty(current, "5,000", "25,000", "0.75", true))
        assertTrue(RiskGuardrailPresetsHelper.isDirty(current, "4000", "25000", "0.75", false))
    }
}
