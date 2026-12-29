package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorDefinition
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.indicators.IndicatorPlacement
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs

enum class MtfTrendDirection {
    BULL,
    BEAR,
    NEUTRAL,
    ;

    companion object {
        fun fromCode(raw: String?): MtfTrendDirection = when (raw?.uppercase()) {
            "BULL" -> BULL
            "BEAR" -> BEAR
            else -> NEUTRAL
        }
    }
}

data class MtfTrendState(
    val timeframe: String,
    val direction: MtfTrendDirection,
    val emaSpreadPct: Double,
)

data class AtrOrderPreview(
    val atr14: Double,
    val atrPct: Double,
    val slPct: Double,
    val tpPct: Double,
    val riskUsd: Double,
    val notionalUsd: Double,
    val riskReward: Double,
)

/**
 * Pure KMP Multi-Timeframe EMA(20/50) trend classifier & Wilder ATR(14) position-sizing preview helper.
 */
object ChartMtfHelper {
    val HTF_TIMEFRAMES: List<String> = listOf("15m", "1h", "4h", "1d")

    fun classifyTrend(timeframe: String, bars: List<MarketBar>): MtfTrendState {
        if (bars.size < 20) return MtfTrendState(timeframe, MtfTrendDirection.NEUTRAL, 0.0)
        val closes = bars.map { it.close }
        val lastClose = closes.lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            ?: return MtfTrendState(timeframe, MtfTrendDirection.NEUTRAL, 0.0)
        val ema20 = IndicatorMath.ema(closes, 20).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            ?: return MtfTrendState(timeframe, MtfTrendDirection.NEUTRAL, 0.0)
        val ema50 = if (bars.size >= 50) {
            IndicatorMath.ema(closes, 50).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: ema20
        } else {
            ema20
        }
        val spreadPct = if (ema50 > 0.0) ((ema20 - ema50) / ema50) * 100.0 else 0.0
        val dir = when {
            lastClose > ema20 && ema20 > ema50 -> MtfTrendDirection.BULL
            lastClose < ema20 && ema20 < ema50 -> MtfTrendDirection.BEAR
            bars.size < 50 && lastClose > ema20 * 1.001 -> MtfTrendDirection.BULL
            bars.size < 50 && lastClose < ema20 * 0.999 -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }
        return MtfTrendState(timeframe, dir, if (spreadPct.isFinite()) spreadPct else 0.0)
    }

    fun summarizeConfluence(trends: List<MtfTrendState>): MtfTrendDirection {
        val bull = trends.count { it.direction == MtfTrendDirection.BULL }
        val bear = trends.count { it.direction == MtfTrendDirection.BEAR }
        return when {
            bull >= 3 && bear == 0 -> MtfTrendDirection.BULL
            bear >= 3 && bull == 0 -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }
    }

    fun computeAtrOrderPreview(
        bars: List<MarketBar>,
        activePrice: Double,
        equity: Double,
        riskPct: Double = 0.75,
    ): AtrOrderPreview {
        val price = activePrice.takeIf { it.isFinite() && it > 0.0 } ?: 1.0
        val wilderAtr = IndicatorMath.atr(bars, 14).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
        val atr14 = wilderAtr ?: run {
            val trs = mutableListOf<Double>()
            for (i in 1 until bars.size) {
                val h = bars[i].high
                val l = bars[i].low
                val pc = bars[i - 1].close
                if (h.isFinite() && l.isFinite() && pc.isFinite()) {
                    trs += maxOf(h - l, abs(h - pc), abs(l - pc))
                }
            }
            if (trs.isNotEmpty()) trs.takeLast(14).average() else price * 0.01
        }
        val atrPct = ((atr14 / price) * 100.0).coerceIn(0.25, 4.0)
        val slPct = (atrPct * 1.5).coerceIn(0.5, 2.8)
        val tpPct = (slPct * 2.0).coerceIn(1.0, 5.6)

        val safeEquity = equity.takeIf { it.isFinite() && it > 0.0 }?.coerceAtLeast(1_000.0) ?: 100_000.0
        val safeRiskPct = riskPct.coerceIn(0.1, 2.5)
        val riskBudget = safeEquity * (safeRiskPct / 100.0)
        val rawNotional = riskBudget / (slPct / 100.0)
        val maxCap = minOf(safeEquity * 0.25, 20_000.0).coerceAtLeast(500.0)
        val notionalUsd = ((rawNotional.coerceIn(500.0, maxCap) / 50.0).toInt() * 50.0).coerceAtLeast(500.0)
        val actualRiskUsd = notionalUsd * (slPct / 100.0)
        return AtrOrderPreview(
            atr14 = atr14,
            atrPct = atrPct,
            slPct = slPct,
            tpPct = tpPct,
            riskUsd = actualRiskUsd,
            notionalUsd = notionalUsd,
            riskReward = tpPct / slPct,
        )
    }
}

data class ActiveIndicatorChip(
    val id: String,
    val label: String,
    val accentHex: Long,
    val isSubPane: Boolean,
)

/**
 * Pure KMP helper resolving active chart indicator IDs into ordered chip models
 * (overlays first, sub-panes second) while silently dropping stale/deleted IDs.
 */
object ActiveIndicatorChipHelper {
    fun resolveChips(
        activeIds: Set<String>,
        catalog: List<IndicatorDefinition>,
        customScripts: List<CustomPineScript>,
    ): List<ActiveIndicatorChip> {
        if (activeIds.isEmpty()) return emptyList()
        val chips = mutableListOf<ActiveIndicatorChip>()
        for (s in customScripts) {
            if (s.id in activeIds) {
                chips += ActiveIndicatorChip(
                    id = s.id,
                    label = s.name.take(14).trimEnd(),
                    accentHex = 0xFF00E5FF,
                    isSubPane = !s.overlay,
                )
            }
        }
        for (ind in catalog) {
            if (ind.id in activeIds) {
                chips += ActiveIndicatorChip(
                    id = ind.id,
                    label = ind.shortName,
                    accentHex = ind.accentHex,
                    isSubPane = ind.placement == IndicatorPlacement.SUBPANE,
                )
            }
        }
        return chips.sortedBy { if (it.isSubPane) 1 else 0 }
    }
}
