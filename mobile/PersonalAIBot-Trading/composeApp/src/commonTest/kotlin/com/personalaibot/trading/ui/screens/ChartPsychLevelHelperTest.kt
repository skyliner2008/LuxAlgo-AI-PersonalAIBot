package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartPsychLevelHelperTest {

    @Test
    fun scalesStepAcrossCryptoGoldEquityAndFx() {
        val btc = ChartPsychLevelHelper.evaluate(96_420.0)
        assertNotNull(btc)
        assertEquals(1_000.0, btc.step)
        assertEquals(96_000.0, btc.nearestLevel, 1e-6)
        assertEquals(96_000.0, btc.supportLevel, 1e-6)
        assertEquals(97_000.0, btc.resistanceLevel, 1e-6)
        assertFalse(btc.isNearMagnet)

        val gold = ChartPsychLevelHelper.evaluate(2_648.0)
        assertNotNull(gold)
        assertEquals(50.0, gold.step)
        assertEquals(2_650.0, gold.nearestLevel, 1e-6)
        assertTrue(gold.isNearMagnet) // ~0.075% away <= 0.2%

        val fx = ChartPsychLevelHelper.evaluate(1.0842)
        assertNotNull(fx)
        assertEquals(0.01, fx.step, 1e-6)
        assertEquals(2, fx.decimals)
        assertEquals(1.08, fx.nearestLevel, 1e-6)
        assertEquals(1.09, fx.resistanceLevel, 1e-6)
    }

    @Test
    fun handlesInvalidPriceAndExactRoundLevel() {
        assertNull(ChartPsychLevelHelper.evaluate(0.0))
        assertNull(ChartPsychLevelHelper.evaluate(-10.0))
        assertNull(ChartPsychLevelHelper.evaluate(Double.NaN))

        val exact = ChartPsychLevelHelper.evaluate(2_650.0)
        assertNotNull(exact)
        assertEquals(2_650.0, exact.nearestLevel, 1e-6)
        assertEquals(2_600.0, exact.supportLevel, 1e-6)
        assertEquals(2_700.0, exact.resistanceLevel, 1e-6)
        assertEquals(0.0, exact.distToNearestPct, 1e-6)
        assertTrue(exact.isNearMagnet)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val eval = ChartPsychLevelHelper.evaluate(2_648.0)!!
        val labels = AppLang.entries.map { ChartPsychLevelHelper.pillText(eval, it) }.toSet()
        assertEquals(5, labels.size)
        assertTrue(ChartPsychLevelHelper.pillText(eval, AppLang.EN).contains("◆ RN 2650 (+0.1%)"))
    }
}
