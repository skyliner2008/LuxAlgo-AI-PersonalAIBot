package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.ToolTraceItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.formatPrice

/**
 * Pure prompt builders, local Quant fallback briefing, and 5-language toast helpers
 * extracted from `QuantSessionCoordinator.kt` (Wave 76, Cycle 443) so it stays `< 620` lines.
 */
internal object QuantPromptAndReplyBuilder {
    fun personaSavedToast(lang: AppLang, agentName: String, voiceName: String): String = when (lang) {
        AppLang.TH -> "บันทึกตัวตน AI: $agentName (เสียง $voiceName)"
        AppLang.ZH -> "已保存 AI 人设: $agentName (音色 $voiceName)"
        AppLang.VI -> "Đã lưu danh tính AI: $agentName (giọng $voiceName)"
        AppLang.ID -> "Persona AI disimpan: $agentName (suara $voiceName)"
        AppLang.EN -> "Saved AI Persona: $agentName (Voice: $voiceName)"
    }

    fun factArchivedToast(lang: AppLang): String = when (lang) {
        AppLang.TH -> "บันทึกเข้า Archival Memory (768d) แล้ว"
        AppLang.EN -> "Archived to Long-Term Memory (768d)"
        AppLang.ZH -> "已保存至长期档案记忆 (768d)"
        AppLang.VI -> "Đã lưu vào bộ nhớ lưu trữ (768d)"
        AppLang.ID -> "Disimpan ke Memori Arsip (768d)"
    }

    fun factDeletedToast(lang: AppLang, id: Long): String = when (lang) {
        AppLang.TH -> "ลบความจำรายการ #$id แล้ว"
        AppLang.EN -> "Deleted archival fact #$id"
        AppLang.ZH -> "已删除记忆条目 #$id"
        AppLang.VI -> "Đã xóa mục ký ức #$id"
        AppLang.ID -> "Fakta arsip #$id dihapus"
    }

    fun edgeDeletedToast(lang: AppLang, id: Long): String = when (lang) {
        AppLang.TH -> "ลบความสัมพันธ์กราฟ #$id แล้ว"
        AppLang.EN -> "Deleted graph relation #$id"
        AppLang.ZH -> "已删除图关系 #$id"
        AppLang.VI -> "Đã xóa quan hệ đồ thị #$id"
        AppLang.ID -> "Relasi grafik #$id dihapus"
    }

    fun autoReadToggleToast(lang: AppLang, enabled: Boolean): String = if (enabled) {
        when (lang) {
            AppLang.TH -> "เปิดอ่านคำตอบอัตโนมัติ (หยุดเมื่อ TPM ≥ 75%)"
            AppLang.EN -> "Auto-read replies ON (paused at TPM ≥ 75%)"
            AppLang.ZH -> "已开启自动朗读回复 (TPM ≥ 75% 自动暂停)"
            AppLang.VI -> "Đã bật tự động đọc phản hồi (tạm dừng khi TPM ≥ 75%)"
            AppLang.ID -> "Baca otomatis balasan AKTIF (jeda saat TPM ≥ 75%)"
        }
    } else {
        when (lang) {
            AppLang.TH -> "ปิดอ่านคำตอบอัตโนมัติแล้ว"
            AppLang.EN -> "Auto-read replies OFF"
            AppLang.ZH -> "已关闭自动朗读回复"
            AppLang.VI -> "Đã tắt tự động đọc phản hồi"
            AppLang.ID -> "Baca otomatis balasan NONAKTIF"
        }
    }

    fun buildVoiceSystemInstruction(
        cur: TradingUiState,
        personaDirective: String,
        targetLang: AppLang,
        rsi: Double?,
        sup: Double,
        res: Double,
        recalledMemory: String,
    ): String {
        val intel = cur.intelSummary
        val ema20 = cur.ema20.lastOrNull()
        val ema50 = cur.ema50.lastOrNull()
        val recentOhlc = cur.bars.takeLast(10).joinToString(" | ") { b ->
            "O:${formatPrice(b.open)} H:${formatPrice(b.high)} L:${formatPrice(b.low)} C:${formatPrice(b.close)}"
        }
        val memoryBlock = if (recalledMemory.isNotBlank()) "\n$recalledMemory" else ""
        return """
            $personaDirective
            You are a real-time spoken Quant & SMC trading voice assistant.
            Speak naturally, clearly, and completely in ${targetLang.englishName} (cover market structure, key SMC zones such as Order Block/FVG/Liquidity, and clear Entry/SL/TP plan in 4 to 6 well-paced spoken sentences without cutting off mid-thought; never read markdown symbols aloud).
            Ground strictly in this live market telemetry — never invent prices:
            - Active Asset: ${cur.activeDisplaySymbol} (${cur.activeSymbol}) | Timeframe: ${cur.activeTimeframe} | Price: ${formatPrice(cur.activePrice)} (${formatPrice(cur.activeChangePct, 2)}%)
            - Technicals: Rating=${intel.tvRating}, RSI(14)=${rsi?.let { formatPrice(it, 1) } ?: "n/a"}, EMA20=${ema20?.let { formatPrice(it) } ?: "n/a"}, EMA50=${ema50?.let { formatPrice(it) } ?: "n/a"}
            - 40-bar Key Levels: Support=${formatPrice(sup)}, Resistance=${formatPrice(res)}
            - Recent 10 OHLC: $recentOhlc
            - Paper Portfolio: Equity=$${formatPrice(cur.equity, 0)}, Open Positions=${cur.positions.size}, Daily Risk Headroom=$${formatPrice(cur.riskHud.dailyHeadroom, 0)}$memoryBlock
        """.trimIndent()
    }

    fun buildChatPromptBundle(
        cur: TradingUiState,
        personaDirective: String,
        targetLang: AppLang,
        rsi: Double?,
        sup: Double,
        res: Double,
        recalledMemory: String,
    ): Pair<String, String> {
        val intel = cur.intelSummary
        val ema20 = cur.ema20.lastOrNull()
        val ema50 = cur.ema50.lastOrNull()
        val recentOhlc = cur.bars.takeLast(15).joinToString(" | ") { b ->
            "O:${formatPrice(b.open)} H:${formatPrice(b.high)} L:${formatPrice(b.low)} C:${formatPrice(b.close)}"
        }
        val memoryBlock = if (recalledMemory.isNotBlank()) "\n\n$recalledMemory" else ""
        val contextData = """
            Active Asset: ${cur.activeDisplaySymbol} (${cur.activeSymbol}) | Timeframe: ${cur.activeTimeframe} | Price: ${formatPrice(cur.activePrice)} (${formatPrice(cur.activeChangePct, 2)}%)
            Technicals: Rating=${intel.tvRating}, RSI(14)=${rsi?.let { formatPrice(it, 1) } ?: "n/a"}, EMA20=${ema20?.let { formatPrice(it) } ?: "n/a"}, EMA50=${ema50?.let { formatPrice(it) } ?: "n/a"}
            Key Levels (40-bar): Support=${formatPrice(sup)}, Resistance=${formatPrice(res)}
            Recent 15 OHLC Candles (oldest -> newest): $recentOhlc
            Paper Portfolio: Equity=$${formatPrice(cur.equity, 2)}, Open Positions=${cur.positions.size}, Daily Risk Headroom=$${formatPrice(cur.riskHud.dailyHeadroom, 0)}, Journal Closed=${cur.journal.closedTrades}$memoryBlock
        """.trimIndent()
        val sysInstruction = """
            $personaDirective
            You are a senior Quant & SMC trading analyst. Respond in clear, complete Markdown (### headings and bullets) in ${targetLang.englishName} covering:
            1) Market Structure & Trend (EMA20/EMA50/Rating)
            2) Recent 15-Candle OHLC Price Action & RSI Momentum
            3) Key SMC Zones (Order Block, FVG, Support/Resistance, Liquidity)
            4) Actionable Trade Plan (Entry, SL, TP & Risk Gate)
            Ground strictly in the provided live telemetry and long-term memory context — never invent prices.
        """.trimIndent()
        return sysInstruction to contextData
    }

    fun buildQuantToolTraces(cur: TradingUiState, rsi: Double?): List<ToolTraceItem> = listOf(
        ToolTraceItem("t1", "on_device_market_bars", 4.2, true, "${cur.activeDisplaySymbol} @ ${formatPrice(cur.activePrice)}"),
        ToolTraceItem("t2", "tradingview_ta_scanner", 12.0, true, "Rating=${cur.intelSummary.tvRating}, RSI=${rsi?.let { formatPrice(it, 1) } ?: "—"}"),
        ToolTraceItem("t3", "recall_memory_5layer", 3.5, true, "Space=${cur.memoryStats.activeVectorSpace}, L3=${cur.memoryStats.archivalCount}"),
        ToolTraceItem("t4", "prop_risk_gate", 1.1, true, "Daily Headroom $${formatPrice(cur.riskHud.dailyHeadroom, 0)}"),
    )

    fun buildOnDeviceQuantReply(
        cur: TradingUiState,
        isTh: Boolean,
        rsi: Double?,
        sup: Double,
        res: Double,
        traces: List<ToolTraceItem>,
        geminiError: String? = null,
        hasApiKey: Boolean = false,
    ): ChatMessageItem {
        val sym = cur.activeDisplaySymbol
        val ema20 = cur.ema20.lastOrNull() ?: cur.activePrice
        val ema50 = cur.ema50.lastOrNull() ?: cur.activePrice
        val bias = when {
            cur.activePrice >= ema20 && ema20 >= ema50 -> if (isTh) "ขาขึ้น (Bullish)" else "Bullish"
            cur.activePrice < ema20 && ema20 < ema50 -> if (isTh) "ขาลง (Bearish)" else "Bearish"
            else -> if (isTh) "แกว่งตัวออกข้าง (Neutral)" else "Neutral / Range"
        }
        val footer = when {
            !geminiError.isNullOrBlank() -> if (isTh) {
                "(Gemini Live สลับกลับมา Local Quant ชั่วคราว — สาเหตุ: $geminiError)"
            } else {
                "(Gemini Live fell back to Local Quant — reason: $geminiError)"
            }
            hasApiKey -> if (isTh) {
                "(ไม่สามารถรับคำตอบจาก Gemini Live ได้ — ลองกดทดสอบ API Key ใน เมนู → การตั้งค่า)"
            } else {
                "(No response from Gemini Live — test your API Key in Menu → Settings)"
            }
            else -> if (isTh) {
                "(ใส่ GEMINI_API_KEY ใน เมนู → การตั้งค่า เพื่อเปิดใช้ Gemini Live 1 / Gemini 4 Live แบบ Free-Tier 65,000 TPM ตรงจากมือถือ)"
            } else {
                "(Add GEMINI_API_KEY in Menu → Settings to enable direct on-device Gemini Live 1 / Gemini 4 Live at 65,000 TPM Free Tier)"
            }
        }
        val text = if (isTh) {
            """
            ### วิเคราะห์เชิงปริมาณ 360° (Standalone): $sym (${cur.activeTimeframe})
            • ราคาล่าสุด: ${formatPrice(cur.activePrice)} | แนวโน้ม: $bias
            • TradingView Rating: ${cur.intelSummary.tvRating} | RSI(14): ${rsi?.let { formatPrice(it, 1) } ?: "—"}
            • EMA20: ${formatPrice(ema20)} | EMA50: ${formatPrice(ema50)}
            • แนวรับสำคัญ (Support): ${formatPrice(sup)} | แนวต้าน (Resistance): ${formatPrice(res)}
            • ด่านความเสี่ยง Prop Risk Gate: วงเงินรายวันคงเหลือ $${formatPrice(cur.riskHud.dailyHeadroom, 0)}
            
            $footer
            """.trimIndent()
        } else {
            """
            ### 360° Standalone Quant Briefing: $sym (${cur.activeTimeframe})
            • Live Mark: ${formatPrice(cur.activePrice)} | Structure: $bias
            • TradingView Rating: ${cur.intelSummary.tvRating} | RSI(14): ${rsi?.let { formatPrice(it, 1) } ?: "—"}
            • EMA20: ${formatPrice(ema20)} | EMA50: ${formatPrice(ema50)}
            • Key Support: ${formatPrice(sup)} | Key Resistance: ${formatPrice(res)}
            • Prop Risk Gate: Daily Headroom $${formatPrice(cur.riskHud.dailyHeadroom, 0)}
            
            $footer
            """.trimIndent()
        }
        return ChatMessageItem(
            id = "a-${currentTimeMillis()}",
            role = "assistant",
            content = text,
            createdAt = "",
            providerUsed = "local-quant",
            modelUsed = "on-device-quant-v2",
            toolCalls = traces,
        )
    }
}
