package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * TIF/deleverage, trailing-DD/pyramiding, and walk-forward/OCO/ECMA replay audits extracted from
 * `DecisionPipelineReplayAuditTest.kt` (Wave 129, Cycle 711) to keep both test files cleanly
 * below 360 lines with zero test drop.
 */
class DecisionPipelineReplayExtTest {

    @Test
    fun tifForcedDeleverageAndClusterRebalanceReplayMatchesWeb() {
        // Stage A: TIF routing (FOK reject, IOC partial cancel, GTC partial rest)
        val fokRej = QuantPaperEngine.evaluateOrderFillAndTif(
            side = "buy", orderType = "limit", timeInForce = "FOK", requestedQty = 0.6, limitPrice = 50_000.0,
            barOpen = 50_500.0, barHigh = 50_800.0, barLow = 49_800.0, availableLiquidityQty = 0.4,
        )
        val iocPart = QuantPaperEngine.evaluateOrderFillAndTif(
            side = "buy", orderType = "limit", timeInForce = "IOC", requestedQty = 0.6, limitPrice = 50_000.0,
            barOpen = 50_500.0, barHigh = 50_800.0, barLow = 49_800.0, availableLiquidityQty = 0.4,
        )
        val gtcPart = QuantPaperEngine.evaluateOrderFillAndTif(
            side = "buy", orderType = "limit", timeInForce = "GTC", requestedQty = 10.0, limitPrice = 3_000.0,
            barOpen = 3_050.0, barHigh = 3_100.0, barLow = 2_990.0, availableLiquidityQty = 6.0,
        )
        val preFillBtc = iocPart.filledQty * (iocPart.fillPrice ?: 0.0)
        val preFillEth = gtcPart.filledQty * (gtcPart.fillPrice ?: 0.0)
        assertEquals("REJECTED_FOK", fokRej.status)
        assertEquals(0.0, fokRej.filledQty)
        assertTrue(abs(fokRej.canceledQty - 0.6) <= 1e-6)
        assertEquals("PARTIAL_CANCELED", iocPart.status)
        assertTrue(abs(iocPart.filledQty - 0.4) <= 1e-6)
        assertTrue(abs(iocPart.canceledQty - 0.2) <= 1e-6)
        assertTrue(abs(preFillBtc - 20_000.0) <= 1e-6)
        assertEquals("PARTIAL_RESTING", gtcPart.status)
        assertTrue(abs(gtcPart.filledQty - 6.0) <= 1e-6)
        assertTrue(abs(gtcPart.restingQty - 4.0) <= 1e-6)
        assertTrue(abs(preFillEth - 18_000.0) <= 1e-6)

        val fillClusterBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0, symbol = "SOLUSDT", side = "long", proposedNotionalUsd = 5_000.0,
            positions = listOf(
                PortfolioExposurePosition("BTCUSDT", "long", preFillBtc),
                PortfolioExposurePosition("ETHUSDT", "long", preFillEth),
            ),
        )
        assertFalse(fillClusterBlock.allowed)
        assertTrue(abs(fillClusterBlock.projectedNetDeltaUsd - 43_000.0) <= 1e-6)

        // Stage B: Forced-deleverage waterfall + trailing-DD floor check
        val book = listOf(
            DeleveragePositionInput("p1", "BTCUSDT", "long", 24_000.0, -1_800.0),
            DeleveragePositionInput("p2", "ETHUSDT", "long", 18_000.0, -600.0),
            DeleveragePositionInput("p3", "EURUSD", "short", 20_000.0, 150.0),
        )
        val delev = QuantPaperEngine.evaluateForcedDeleverageWaterfall(equity = 7_000.0, positions = book)
        assertEquals("DELEVERAGE_REQUIRED", delev.status)
        assertEquals("p1", delev.actions.joinToString(",") { it.positionId })
        assertEquals(2, delev.remainingPositionsCount)
        assertTrue(abs((delev.postDeleverageMarginRatioPct ?: 0.0) - 87.5) <= 1e-6)

        val ddOpen = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 20_000.0, maxLossAmount = 14_000.0,
            dailyLossLimitUsd = 14_000.0, equity = 7_000.0, dailyStartEquity = 20_000.0,
        )
        val ddBreach = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 20_000.0, maxLossAmount = 14_000.0,
            dailyLossLimitUsd = 14_000.0, equity = 5_900.0, dailyStartEquity = 20_000.0,
        )
        assertFalse(ddOpen.breached)
        assertTrue(ddOpen.allowNewEntries)
        assertTrue(abs(ddOpen.headroomUsd - 1_000.0) <= 1e-6)
        assertTrue(ddBreach.breached)
        assertFalse(ddBreach.allowNewEntries)
        assertTrue(ddBreach.allowReduceOnly)

        // Stage C: Post-deleverage cluster-delta rebalancing
        val surviving = listOf(
            PortfolioExposurePosition("ETHUSDT", "long", 18_000.0),
            PortfolioExposurePosition("EURUSD", "short", 20_000.0),
        )
        val preDelevSolBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 60_000.0, symbol = "SOLUSDT", side = "long", proposedNotionalUsd = 3_000.0,
            positions = book.map { PortfolioExposurePosition(it.symbol, it.side, it.notionalUsd) },
        )
        val postDelevSolFit = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "SOLUSDT", "long", 3_000.0, surviving)
        val postDelevSolOver = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "SOLUSDT", "long", 4_000.0, surviving)
        val postDelevEthHedge = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "ETHUSDT", "short", 5_000.0, surviving)
        val fxDeRisk = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "USDJPY", "short", 5_000.0, surviving)

        assertFalse(preDelevSolBlock.allowed)
        assertTrue(abs(preDelevSolBlock.headroomUsd) <= 1e-6)
        assertTrue(postDelevSolFit.allowed)
        assertTrue(abs(postDelevSolFit.projectedNetDeltaUsd - 21_000.0) <= 1e-6)
        assertFalse(postDelevSolOver.allowed)
        assertTrue(abs(postDelevSolOver.headroomUsd - 3_000.0) <= 1e-6)
        assertTrue(postDelevEthHedge.allowed)
        assertTrue(postDelevEthHedge.isRiskReducing)
        assertTrue(abs(postDelevEthHedge.projectedNetDeltaUsd - 13_000.0) <= 1e-6)
        assertTrue(fxDeRisk.allowed)
        assertTrue(fxDeRisk.isRiskReducing)
        assertEquals("FX_USD", fxDeRisk.deltaCluster)
        assertTrue(abs(fxDeRisk.projectedNetDeltaUsd - 15_000.0) <= 1e-6)
    }

    @Test
    fun trailingDdPyramidingAndPipSizingReplayMatchesWeb() {
        val btcBase = QuantPaperEngine.computeMultiCurrencyPipSizing("BINANCE:BTCUSDT", 100_000.0, 0.5, 50_000.0, 49_000.0)
        val jpyBase = QuantPaperEngine.computeMultiCurrencyPipSizing("USDJPY", 100_000.0, 0.5, 150.0, 149.25)
        val xauBase = QuantPaperEngine.computeMultiCurrencyPipSizing("OANDA:XAUUSD", 100_000.0, 0.5, 2_600.0, 2_580.0)
        assertTrue(btcBase.valid && abs(btcBase.positionNotionalUsd - 25_000.0) <= 1e-6)
        assertTrue(jpyBase.valid && abs(jpyBase.recommendedLots - 1.0) <= 1e-6)
        assertTrue(xauBase.valid && abs(xauBase.recommendedLots - 0.25) <= 1e-6 && abs(xauBase.verifiedRiskUsd - 500.0) <= 1e-6)

        val ddLock = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 100_000.0, maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0, equity = 112_000.0, dailyStartEquity = 100_000.0,
        )
        assertTrue(ddLock.floorLocked && abs(ddLock.maxFloor - 100_000.0) <= 1e-6 && abs(ddLock.headroomUsd - 12_000.0) <= 1e-6)

        val pyrLose = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 50_000.0, 49_600.0, 49_000.0, 49_000.0, btcBase.positionNotionalUsd, 5_000.0)
        val pyrOk = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 50_000.0, 51_500.0, 49_000.0, 50_000.0, btcBase.positionNotionalUsd, 12_500.0, existingScaleInLegs = 0)
        val pyrCap = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 50_000.0, 51_500.0, 49_000.0, 50_000.0, btcBase.positionNotionalUsd, 15_000.0, existingScaleInLegs = 0)
        assertFalse(pyrLose.allowed)
        assertEquals("ANTI_MARTINGALE_LOSING_POSITION", pyrLose.reason)
        assertTrue(pyrOk.allowed && pyrOk.nextScaleInLeg == 1 && abs(pyrOk.unrealizedR - 1.5) <= 1e-6)
        assertFalse(pyrCap.allowed)
        assertEquals("PYRAMID_SIZE_CAP_EXCEEDED", pyrCap.reason)
        assertTrue(abs(pyrCap.recommendedAddNotionalUsd - 12_500.0) <= 1e-6)

        val ddHit = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 100_000.0, maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0, equity = 100_000.0, priorPeakEquity = ddLock.peakEquity,
            priorMaxFloor = ddLock.maxFloor, dailyStartEquity = 104_000.0,
        )
        assertTrue(ddHit.breached && ddHit.maxBreached && !ddHit.allowNewEntries && ddHit.allowReduceOnly)
        assertEquals("max-loss", ddHit.breachReason)
    }

    @Test
    fun walkForwardOcoEcmaAndConfidenceReplayMatchesWeb() {
        fun pairs(w: Double, l: Double, n: Int): List<Double> = buildList { repeat(n) { add(w); add(l) } }

        val wf = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = pairs(2.0, -1.0, 10),
            outOfSampleRMultiples = pairs(1.4, -1.0, 5),
        )
        assertEquals("OVERFIT_DECAY_TAPER", wf.reason)
        assertTrue(abs(wf.riskMultiplier - 0.5) <= 1e-6)

        val ecmaDown = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(104_000.0, 103_000.0, 102_000.0, 101_000.0, 99_000.0),
            windowTrades = 5,
            baseRiskMultiplier = wf.riskMultiplier,
        )
        assertEquals("BELOW_ECMA_TAPER", ecmaDown.regime)
        assertTrue(abs(ecmaDown.riskMultiplier - 0.25) <= 1e-6)

        val confTap = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = 0.65,
            votes = listOf(
                AgentVoteInput("analyst", "long"),
                AgentVoteInput("regime", "long"),
                AgentVoteInput("mtf", "long"),
                AgentVoteInput("risk", "neutral"),
            ),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        val confBlk = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = 0.72,
            votes = listOf(
                AgentVoteInput("analyst", "long"),
                AgentVoteInput("regime", "long"),
                AgentVoteInput("mtf", "short"),
                AgentVoteInput("risk", "short"),
            ),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        assertEquals("TAPERED_BAND", confTap.band)
        assertTrue(abs(ecmaDown.riskMultiplier * confTap.riskMultiplier - 0.15) <= 1e-6)
        assertEquals("BELOW_MIN_BLOCK", confBlk.band)
        assertFalse(confBlk.allowAutoEntry)

        val brkOk = QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 50_000.0, 1.0, 51_000.0, 49_500.0)
        val slWiden = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 49_200.0, 52_000.0)
        val slTighten = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 50_040.0, 52_000.0)
        val tp1Part = QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 51_000.0, 1.0, 51_000.0, 49_500.0, triggeredLeg = "tp", triggeredFillQty = 0.5)
        val tp2Full = QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 52_000.0, 0.5, 52_000.0, 50_040.0, triggeredLeg = "tp", triggeredFillQty = 0.5)
        val ecmaRec = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(99_000.0, 100_000.0, 100_500.0, 101_000.0, 102_000.0),
            windowTrades = 5,
            priorBelowMa = true,
        )

        assertTrue(brkOk.valid && abs((brkOk.rewardToRisk ?: 0.0) - 2.0) <= 1e-6)
        assertFalse(slWiden.allowed)
        assertEquals("STOP_WIDENING_FORBIDDEN", slWiden.reason)
        assertTrue(slTighten.allowed && abs(slTighten.improvementUsdPerUnit - 540.0) <= 1e-6)
        assertFalse(tp1Part.shouldCancelSibling)
        assertTrue(abs(tp1Part.siblingNextQty - 0.5) <= 1e-6)
        assertTrue(tp2Full.shouldCancelSibling && abs(tp2Full.siblingNextQty) <= 1e-6)
        assertEquals("RECLAIMED_NORMAL", ecmaRec.regime)
        assertTrue(ecmaRec.reclaimed && abs(ecmaRec.riskMultiplier - 1.0) <= 1e-6)
    }
}
