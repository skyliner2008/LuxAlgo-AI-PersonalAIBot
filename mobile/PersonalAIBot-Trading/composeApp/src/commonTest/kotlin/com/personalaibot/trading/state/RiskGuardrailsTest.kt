package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.RiskGuardrailsConfig
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RiskGuardrailsTest {

    @Test
    fun sanitizeGuardrailsClampsInvalidAndNonFiniteInputs() {
        val messy = RiskGuardrailsConfig(
            maxDailyLossUsd = Double.NaN,
            maxPositionNotionalUsd = 10.0,
            riskPerTradePct = 12.0,
            killSwitchArmed = true,
        )
        val clean = QuantPaperEngine.sanitizeGuardrails(messy)
        assertEquals(QuantPaperEngine.DAILY_LOSS_LIMIT_USD, clean.maxDailyLossUsd)
        assertEquals(QuantPaperEngine.MIN_NOTIONAL_USD, clean.maxPositionNotionalUsd)
        assertEquals(5.0, clean.riskPerTradePct)
        assertTrue(clean.killSwitchArmed)

        val tooHigh = QuantPaperEngine.sanitizeGuardrails(
            RiskGuardrailsConfig(maxDailyLossUsd = 999_999.0, maxPositionNotionalUsd = 999_999.0, riskPerTradePct = 0.01),
        )
        assertEquals(50_000.0, tooHigh.maxDailyLossUsd)
        assertEquals(100_000.0, tooHigh.maxPositionNotionalUsd)
        assertEquals(0.1, tooHigh.riskPerTradePct)
    }

    @Test
    fun dailyLossLimitAndKillSwitchBlockOrdersCleanly() {
        val drawdownPortfolio = PaperPortfolioState(
            cash = 98_500.0,
            equity = 98_500.0,
            highWaterMark = 100_000.0,
            dailyStartEquity = 100_000.0, // -$1,500 daily loss
        )
        // Custom $1,000 daily loss limit already breached!
        val blockedDaily = QuantPaperEngine.submitPaperOrder(
            portfolio = drawdownPortfolio,
            killSwitchOn = false,
            displaySymbol = "BTC-USD",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 1_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "d1",
            dailyLossLimitUsd = 1_000.0,
        )
        assertFalse(blockedDaily.accepted)
        assertEquals("PROP_RISK_GATE", blockedDaily.rejectCode)
        assertEquals("DAILY_LOSS_LIMIT", blockedDaily.state.riskHud.breached)

        // Armed kill switch blocks even on a fresh portfolio
        val blockedKill = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = true,
            displaySymbol = "BTC-USD",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 1_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "k1",
        )
        assertFalse(blockedKill.accepted)
        assertEquals("KILL_SWITCH", blockedKill.rejectCode)
    }

    @Test
    fun customMaxPositionNotionalEnforcedAndRiskPctScalesSizing() {
        // Order above configured maxPositionNotionalUsd must be rejected explicitly
        val overCap = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "ETH-USD",
            action = "buy",
            price = 2_000.0,
            notionalUsd = 6_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "c1",
            maxPositionNotionalUsd = 5_000.0,
        )
        assertFalse(overCap.accepted)
        assertEquals("MAX_POSITION_NOTIONAL", overCap.rejectCode)

        // Confluence sizing respects riskPerTradePct and maxPositionNotionalUsd
        val bars = (0 until 60).map { i ->
            val p = 100.0 + i * 0.2
            MarketBar(1_704_067_200_000L + i * 900_000L, p, p + 0.4, p - 0.4, p + 0.1, 1000.0)
        }
        val closes = bars.map { it.close }
        val lowRisk = QuantPaperEngine.computeConfluence(
            bars, closes.last(), IndicatorMath.ema(closes, 20), IndicatorMath.ema(closes, 50),
            "BUY", 55.0, 100_000.0, riskPerTradePct = 0.25, maxPositionNotionalUsd = 15_000.0,
        )
        val highRisk = QuantPaperEngine.computeConfluence(
            bars, closes.last(), IndicatorMath.ema(closes, 20), IndicatorMath.ema(closes, 50),
            "BUY", 55.0, 100_000.0, riskPerTradePct = 1.5, maxPositionNotionalUsd = 15_000.0,
        )
        assertTrue(highRisk.notionalUsd >= lowRisk.notionalUsd, "Higher risk% must scale notional up")
        assertTrue(highRisk.notionalUsd <= 15_000.0, "Notional must obey custom cap $15,000")
    }
}
