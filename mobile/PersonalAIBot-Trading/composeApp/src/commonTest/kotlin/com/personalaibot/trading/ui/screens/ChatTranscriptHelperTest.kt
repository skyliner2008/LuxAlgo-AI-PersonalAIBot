package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.ToolTraceItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ChatTranscriptHelperTest {

    private fun sampleMessages(): List<ChatMessageItem> = listOf(
        ChatMessageItem("m1", "user", "Analyze BTCUSDT 15m breakout", "2026-12-25 10:00"),
        ChatMessageItem(
            id = "m2",
            role = "assistant",
            content = "EMA 20 > EMA 50 bullish structure. Wait for pullback.",
            createdAt = "2026-12-25 10:01",
            modelUsed = "gemini-live-1",
            toolCalls = listOf(ToolTraceItem("t1", "market_get_snapshot", 12.0, true, "ok")),
        ),
        ChatMessageItem("m3", "user", "Check OANDA:XAUUSD risk", "2026-12-25 10:05"),
    )

    @Test
    fun filtersByMultiTokenSearchAndPinnedOnly() {
        val msgs = sampleMessages()
        val pinned = setOf("m2")

        val byTokens = ChatTranscriptHelper.filterMessages(msgs, "ema bullish", pinned, pinnedOnly = false)
        assertEquals(listOf("m2"), byTokens.map { it.id })

        val byTool = ChatTranscriptHelper.filterMessages(msgs, "snapshot", pinned, pinnedOnly = false)
        assertEquals(listOf("m2"), byTool.map { it.id })

        val pinnedOnly = ChatTranscriptHelper.filterMessages(msgs, "", pinned, pinnedOnly = true)
        assertEquals(listOf("m2"), pinnedOnly.map { it.id })

        val mismatch = ChatTranscriptHelper.filterMessages(msgs, "xauusd", pinned, pinnedOnly = true)
        assertTrue(mismatch.isEmpty())
    }

    @Test
    fun togglesPrunesAndRoundTripsPinnedIds() {
        val msgs = sampleMessages()
        var pins = ChatTranscriptHelper.togglePinnedId(emptySet(), "m1")
        pins = ChatTranscriptHelper.togglePinnedId(pins, "m3")
        assertEquals(setOf("m1", "m3"), pins)

        val encoded = ChatTranscriptHelper.encodePinnedIds(pins)
        assertEquals(pins, ChatTranscriptHelper.decodePinnedIds(encoded))

        val toggledOff = ChatTranscriptHelper.togglePinnedId(pins, "m1")
        assertEquals(setOf("m3"), toggledOff)

        val pruned = ChatTranscriptHelper.prunePinnedIds(setOf("m2", "stale-id"), msgs)
        assertEquals(setOf("m2"), pruned)
    }

    @Test
    fun formatsTranscriptExportWithPinMarkersAndModelMetadata() {
        val text = ChatTranscriptHelper.formatTranscriptExport(
            messages = sampleMessages(),
            agentName = "Jarvis",
            pinnedIds = setOf("m2"),
            symbol = "BTC-USD",
        )
        assertTrue(text.contains("Symbol: BTC-USD | Messages: 3 | Pinned: 1"))
        assertTrue(text.contains("[USER] · 2026-12-25 10:00"))
        assertTrue(text.contains("[Jarvis (gemini-live-1)] [PIN] · 2026-12-25 10:01"))
        assertTrue(text.contains("EMA 20 > EMA 50 bullish structure."))
    }
}
