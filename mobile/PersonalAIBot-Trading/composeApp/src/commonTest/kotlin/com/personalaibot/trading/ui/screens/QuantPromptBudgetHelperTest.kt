package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.TpmGovernorSnapshot
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class QuantPromptBudgetHelperTest {
    @Test
    fun weightsNonAsciiScriptsHigherThanAscii() {
        assertEquals(0, QuantPromptBudgetHelper.estimateTokens(""))
        val ascii = QuantPromptBudgetHelper.estimateTokens("12345678") // 8/4 = 2
        val thai = QuantPromptBudgetHelper.estimateTokens("วิเคราะห์") // non-ASCII -> ~2 chars/tok
        assertEquals(2, ascii)
        assertTrue(thai >= 4, "Expected Thai text token estimate >= 4, got $thai")
    }

    @Test
    fun classifiesFitTightAndOverAgainstRemainingTpm() {
        val plenty = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 5_000)
        val fit = QuantPromptBudgetHelper.check("Analyze BTCUSDT 15m setup", plenty, contextOverheadTokens = 1_000)
        assertEquals(PromptBudgetFitTier.FIT, fit.tier)
        assertEquals(60_000, fit.remainingTpm)

        val tightTpm = TpmGovernorSnapshot(limitTpm = 1_000, usedTpm = 0)
        val tight = QuantPromptBudgetHelper.check("Check XAUUSD", tightTpm, contextOverheadTokens = 300) // >25%
        assertEquals(PromptBudgetFitTier.TIGHT, tight.tier)

        val overTpm = TpmGovernorSnapshot(limitTpm = 1_000, usedTpm = 900)
        val over = QuantPromptBudgetHelper.check("Deep audit", overTpm, contextOverheadTokens = 200) // 203 > 100
        assertEquals(PromptBudgetFitTier.OVER, over.tier)

        val throttled = TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 60_000, throttled = true)
        assertEquals(PromptBudgetFitTier.OVER, QuantPromptBudgetHelper.check("Hi", throttled).tier)
    }

    @Test
    fun providesDistinctFiveLanguageTierAndBadgeLabels() {
        PromptBudgetFitTier.entries.forEach { tier ->
            val set = AppLang.entries.map { QuantPromptBudgetHelper.tierLabel(tier, it) }.toSet()
            assertEquals(5, set.size, "Expected 5 distinct labels for $tier, got $set")
        }
        val check = QuantPromptBudgetHelper.check("BTCUSDT", TpmGovernorSnapshot(limitTpm = 65_000, usedTpm = 0))
        val en = QuantPromptBudgetHelper.badgeText(check, AppLang.EN)
        assertTrue(en.contains("FIT"), "Unexpected badge: $en")
    }
}
