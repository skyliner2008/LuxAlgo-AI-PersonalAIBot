package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OrderFillTifParityTest {

    @Test
    fun partialFillAndTifModesMatchWebGoldenVectors() {
        val gapImprove = QuantPaperEngine.evaluateOrderFillAndTif("buy", "limit", "GTC", 10.0, 100.0, 99.0, 102.0, 98.0, 10.0)
        assertEquals("FILLED", gapImprove.status)
        assertTrue(abs((gapImprove.fillPrice ?: 0.0) - 99.0) <= 1e-6)
        assertEquals(10.0, gapImprove.filledQty)

        val gtcPart = QuantPaperEngine.evaluateOrderFillAndTif("buy", "limit", "GTC", 10.0, 100.0, 101.0, 103.0, 99.0, 4.0)
        assertEquals("PARTIAL_RESTING", gtcPart.status)
        assertEquals(4.0, gtcPart.filledQty)
        assertEquals(6.0, gtcPart.restingQty)
        assertEquals(0.0, gtcPart.canceledQty)
        assertTrue(abs(gtcPart.fillRatio - 0.4) <= 1e-6)

        val iocPart = QuantPaperEngine.evaluateOrderFillAndTif("buy", "limit", "IOC", 10.0, 100.0, 101.0, 103.0, 99.0, 4.0)
        assertEquals("PARTIAL_CANCELED", iocPart.status)
        assertEquals(4.0, iocPart.filledQty)
        assertEquals(0.0, iocPart.restingQty)
        assertEquals(6.0, iocPart.canceledQty)

        val fokReject = QuantPaperEngine.evaluateOrderFillAndTif("buy", "limit", "FOK", 10.0, 100.0, 101.0, 103.0, 99.0, 4.0)
        assertEquals("REJECTED_FOK", fokReject.status)
        assertEquals(0.0, fokReject.filledQty)
        assertEquals(10.0, fokReject.canceledQty)
        assertNull(fokReject.fillPrice)

        val missGtc = QuantPaperEngine.evaluateOrderFillAndTif("sell", "limit", "GTC", 10.0, 105.0, 100.0, 104.0, 99.0)
        assertEquals("UNFILLED_RESTING", missGtc.status)
        assertEquals(10.0, missGtc.restingQty)

        val missIoc = QuantPaperEngine.evaluateOrderFillAndTif("sell", "limit", "IOC", 10.0, 105.0, 100.0, 104.0, 99.0)
        assertEquals("UNFILLED_CANCELED", missIoc.status)
        assertEquals(10.0, missIoc.canceledQty)

        val missFok = QuantPaperEngine.evaluateOrderFillAndTif("sell", "limit", "FOK", 10.0, 105.0, 100.0, 104.0, 99.0)
        assertEquals("REJECTED_FOK", missFok.status)
        assertEquals(10.0, missFok.canceledQty)

        val stopGap = QuantPaperEngine.evaluateOrderFillAndTif("sell", "stop", "IOC", 5.0, 95.0, 92.0, 96.0, 90.0, 10.0)
        assertEquals("FILLED", stopGap.status)
        assertTrue(abs((stopGap.fillPrice ?: 0.0) - 92.0) <= 1e-6)

        val badOrder = QuantPaperEngine.evaluateOrderFillAndTif("buy", "limit", "GTC", -1.0, 100.0, 100.0, 101.0, 99.0)
        assertEquals("INVALID_ORDER", badOrder.status)
    }
}
