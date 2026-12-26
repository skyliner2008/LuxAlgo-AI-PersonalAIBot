package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs

enum class OpportunityGrade(val badge: String) {
    A_PLUS("A+"),
    A("A"),
    B("B"),
    C("C"),
}

data class OpportunityGradeResult(
    val grade: OpportunityGrade,
    val compositeScore: Double,
    val rrRatio: Double,
    val sessionOpen: Boolean,
)

/**
 * Pure KMP risk-adjusted setup grader for WatchlistScannerCard opportunities.
 * Combines confluence confidence (55%), R:R ratio (30%), signal strength (10%), and session-open bonus (5%).
 */
object OpportunityGradeHelper {

    fun isSessionOpenForOpportunity(op: SignalOpportunityItem, nowUtcMs: Long): Boolean {
        val sym = op.symbol.trim().uppercase()
        val feedMode = when {
            op.assetClass.equals("crypto", ignoreCase = true) || sym.endsWith("USDT") -> "crypto"
            sym.startsWith("SET:") -> "thailand"
            op.assetClass.equals("forex", ignoreCase = true) || sym.startsWith("FX:") || sym.startsWith("OANDA:") -> "forex"
            else -> "america"
        }
        val exchange = sym.substringBefore(':', missingDelimiterValue = "")
        val item = WatchlistItem(
            symbol = op.symbol,
            displayTitle = op.displaySymbol,
            subtitle = "",
            exchange = exchange,
            feedMode = feedMode,
            assetClass = op.assetClass,
            price = op.price,
            changePct = 0.0,
            decimals = op.decimals,
        )
        return when (WatchlistSessionHelper.resolveSession(item, nowUtcMs)) {
            MarketSessionKind.CRYPTO_24_7,
            MarketSessionKind.FOREX_OPEN,
            MarketSessionKind.US_OPEN,
            MarketSessionKind.SET_OPEN,
            -> true
            MarketSessionKind.US_EXTENDED,
            MarketSessionKind.FOREX_CLOSED,
            MarketSessionKind.US_CLOSED,
            MarketSessionKind.SET_CLOSED,
            -> false
        }
    }

    fun grade(op: SignalOpportunityItem, sessionOpen: Boolean): OpportunityGradeResult {
        val rr = OpportunityFilterHelper.rewardRiskRatio(op)
        val confNorm = op.confidence.coerceIn(0, 100).toDouble()
        val rrNorm = (rr.coerceIn(0.0, 3.0) / 3.0) * 100.0
        val strengthNorm = abs(op.score).coerceIn(0, 100).toDouble()
        val sessionBonus = if (sessionOpen) 5.0 else 0.0

        val raw = confNorm * 0.55 + rrNorm * 0.30 + strengthNorm * 0.10 + sessionBonus
        val actionable = op.bias.equals("long", ignoreCase = true) || op.bias.equals("short", ignoreCase = true)
        val composite = (if (actionable) raw else minOf(raw, 49.0)).coerceIn(0.0, 100.0)

        val grade = when {
            composite >= 80.0 -> OpportunityGrade.A_PLUS
            composite >= 65.0 -> OpportunityGrade.A
            composite >= 50.0 -> OpportunityGrade.B
            else -> OpportunityGrade.C
        }

        return OpportunityGradeResult(
            grade = grade,
            compositeScore = composite,
            rrRatio = rr,
            sessionOpen = sessionOpen,
        )
    }

    fun gradeTooltip(grade: OpportunityGrade, lang: AppLang): String = when (grade) {
        OpportunityGrade.A_PLUS -> when (lang) {
            AppLang.TH -> "เกรด A+ · โอกาสเด่นมาก"
            AppLang.EN -> "Grade A+ · High-conviction"
            AppLang.ZH -> "A+ 级 · 高确定性"
            AppLang.VI -> "Hạng A+ · Tin cậy cao"
            AppLang.ID -> "Grade A+ · Keyakinan tinggi"
        }
        OpportunityGrade.A -> when (lang) {
            AppLang.TH -> "เกรด A · น่าสนใจ"
            AppLang.EN -> "Grade A · Strong setup"
            AppLang.ZH -> "A 级 · 强势形态"
            AppLang.VI -> "Hạng A · Setup mạnh"
            AppLang.ID -> "Grade A · Setup kuat"
        }
        OpportunityGrade.B -> when (lang) {
            AppLang.TH -> "เกรด B · พอใช้"
            AppLang.EN -> "Grade B · Moderate"
            AppLang.ZH -> "B 级 · 中等"
            AppLang.VI -> "Hạng B · Trung bình"
            AppLang.ID -> "Grade B · Moderat"
        }
        OpportunityGrade.C -> when (lang) {
            AppLang.TH -> "เกรด C · รอสัญญาณชัด"
            AppLang.EN -> "Grade C · Wait"
            AppLang.ZH -> "C 级 · 观望"
            AppLang.VI -> "Hạng C · Chờ"
            AppLang.ID -> "Grade C · Tunggu"
        }
    }
}
