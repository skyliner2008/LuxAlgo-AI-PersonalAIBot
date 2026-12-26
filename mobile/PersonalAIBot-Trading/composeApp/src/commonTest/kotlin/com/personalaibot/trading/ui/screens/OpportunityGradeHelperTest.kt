package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.SignalOpportunityItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class OpportunityGradeHelperTest {

    private fun opp(
        symbol: String = "BTCUSDT",
        assetClass: String = "crypto",
        bias: String = "long",
        score: Int = 80,
        confidence: Int = 85,
        tpPct: Double = 3.0,
        slPct: Double = 1.0,
    ): SignalOpportunityItem = SignalOpportunityItem(
        symbol = symbol,
        displaySymbol = symbol,
        assetClass = assetClass,
        timeframe = "15m",
        price = 50_000.0,
        decimals = 2,
        bias = bias,
        score = score,
        confidence = confidence,
        rsi = 55.0,
        atrPct = 1.2,
        tpPct = tpPct,
        slPct = slPct,
        notionalUsd = 5_000.0,
    )

    @Test
    fun assignsAPlusABAndCAccordingToConfluenceRrAndSessionBonus() {
        val aPlus = OpportunityGradeHelper.grade(opp(score = 90, confidence = 90, tpPct = 3.0, slPct = 1.0), sessionOpen = true)
        assertEquals(OpportunityGrade.A_PLUS, aPlus.grade)
        assertTrue(aPlus.compositeScore >= 80.0)

        val gradeA = OpportunityGradeHelper.grade(opp(score = 60, confidence = 70, tpPct = 2.0, slPct = 1.0), sessionOpen = true)
        assertEquals(OpportunityGrade.A, gradeA.grade)

        val gradeB = OpportunityGradeHelper.grade(opp(score = 40, confidence = 60, tpPct = 1.5, slPct = 1.0), sessionOpen = false)
        assertEquals(OpportunityGrade.B, gradeB.grade)

        val gradeC = OpportunityGradeHelper.grade(opp(score = 20, confidence = 30, tpPct = 0.8, slPct = 1.0), sessionOpen = false)
        assertEquals(OpportunityGrade.C, gradeC.grade)
    }

    @Test
    fun capsNeutralBiasAtCAndHandlesNonFiniteRr() {
        val neutralHigh = OpportunityGradeHelper.grade(
            opp(bias = "neutral", score = 100, confidence = 100, tpPct = 5.0, slPct = 1.0),
            sessionOpen = true,
        )
        assertEquals(OpportunityGrade.C, neutralHigh.grade)
        assertTrue(neutralHigh.compositeScore <= 49.0)

        val badRr = OpportunityGradeHelper.grade(
            opp(bias = "short", score = 50, confidence = 60, tpPct = Double.NaN, slPct = 0.0),
            sessionOpen = false,
        )
        assertEquals(0.0, badRr.rrRatio)
        assertTrue(badRr.compositeScore.isFinite())
    }

    @Test
    fun resolvesCryptoOpenAndProvidesAllFiveLanguageLabels() {
        val crypto = opp(symbol = "BTCUSDT", assetClass = "crypto")
        assertTrue(OpportunityGradeHelper.isSessionOpenForOpportunity(crypto, 1_766_500_000_000L))

        for (grade in OpportunityGrade.entries) {
            for (lang in AppLang.entries) {
                assertTrue(OpportunityGradeHelper.gradeTooltip(grade, lang).contains(grade.badge))
            }
        }
    }
}
