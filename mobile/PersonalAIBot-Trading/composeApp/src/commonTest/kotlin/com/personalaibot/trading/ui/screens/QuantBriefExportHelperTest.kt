package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.RiskHudSnapshot
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class QuantBriefExportHelperTest {

    @Test
    fun redactsAllKnownApiKeysTokensAndSecretAssignments() {
        val dummyGoogleKey = "AIza" + "SyDummyKey1234567890ABCDEFGHIJ"
        val dummyAqToken = "AQ." + "Abcdefghijklmnopqrstuvwxyz123456"
        val dummyOpenAiKey = "sk-" + "proj1234567890abcdefghij"
        val sample = """
            gemini=$dummyGoogleKey
            token=$dummyAqToken
            openai=$dummyOpenAiKey
            auth: Bearer abcdefghijklmnopqrstuvwxyz.123456
            {"GEMINI_API_KEY": "supersecretvalue12345"}
        """.trimIndent()
        val clean = QuantBriefExportHelper.redactSecrets(sample)
        assertFalse(clean.contains("AIzaSyDummy"))
        assertFalse(clean.contains("AQ.Abcdef"))
        assertFalse(clean.contains("sk-proj12345"))
        assertFalse(clean.contains("abcdefghijklmnopqrstuvwxyz.123456"))
        assertFalse(clean.contains("supersecretvalue12345"))
        assertTrue(clean.contains("[REDACTED]"))
        assertTrue(clean.contains("Bearer [REDACTED]"))
    }

    @Test
    fun formatsMarkdownBriefWithRiskSnapshotPinnedTagsAndRedaction() {
        val dummyPromptKey = "AIza" + "SySecretKey9876543210XYZ"
        val msgs = listOf(
            ChatMessageItem(
                id = "m1",
                role = "user",
                content = "Check XAUUSD setup with key $dummyPromptKey",
                createdAt = "10:15",
            ),
            ChatMessageItem(
                id = "m2",
                role = "assistant",
                content = "Bullish OB near 2650, target 2680.",
                createdAt = "10:16",
                modelUsed = "gemini-2.5-flash",
            ),
        )
        val md = QuantBriefExportHelper.formatMarkdownBrief(
            messages = msgs,
            symbol = "FX:EURUSD",
            timeframe = "15m",
            price = 1.08452,
            equity = 101250.5,
            openPositionsCount = 2,
            riskHud = RiskHudSnapshot(dailyHeadroom = 4200.0, maxHeadroom = 8800.0, breached = "daily-loss"),
            killSwitchOn = true,
            agentName = "QuantBot",
            pinnedIds = setOf("m2"),
            lang = AppLang.EN,
        )
        assertTrue(md.contains("# Quant Trading Brief (Redacted)"))
        assertTrue(md.contains("FX:EURUSD (`15m`) @ $1.08452"))
        assertTrue(md.contains("Kill Switch:** ARMED"))
        assertTrue(md.contains("Breached:** daily-loss"))
        assertTrue(md.contains("**[PIN]**"))
        assertTrue(md.contains("gemini-2.5-flash"))
        assertFalse(md.contains(dummyPromptKey))
        assertTrue(md.contains("[REDACTED]"))
    }

    @Test
    fun providesDistinctFiveLanguageLabelsAndHandlesEmptyThread() {
        assertEquals(5, AppLang.entries.map { QuantBriefExportHelper.briefButtonCd(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { QuantBriefExportHelper.briefTitle(it) }.toSet().size)

        val emptyMd = QuantBriefExportHelper.formatMarkdownBrief(
            messages = emptyList(),
            symbol = "BTCUSDT",
            timeframe = "1h",
            price = Double.NaN,
            equity = 100000.0,
            openPositionsCount = 0,
            riskHud = RiskHudSnapshot(),
            killSwitchOn = false,
            agentName = "Quant",
            pinnedIds = emptySet(),
            lang = AppLang.TH,
        )
        assertTrue(emptyMd.contains("ยังไม่มีข้อความ"))
        assertTrue(emptyMd.contains("@ —"))
    }
}
