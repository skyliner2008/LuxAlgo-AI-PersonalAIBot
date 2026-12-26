package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs

enum class WatchlistCostRatioTier {
    EFFICIENT,
    MODERATE,
    HIGH_FRICTION,
}

data class WatchlistCostRatioEval(
    val spreadBps: Double,
    val spreadPct: Double,
    val absMovePct: Double,
    val costRatioPct: Double,
    val tier: WatchlistCostRatioTier,
)

/**
 * Pure KMP helper comparing live bid/ask spread `%` (`bps / 100`) against daily
 * `|changePct|` move proxy (since `WatchlistItem` omits intraday high/low) to flag
 * high-friction scalping symbols (`EFFICIENT <=5% / MODERATE <=15% / HIGH_FRICTION >15%`).
 * Reuses `WatchlistSpreadAuditHelper.computeSpreadBps` and `OrderSpreadCostHelper.formatFixed`;
 * zero new fields added to `Strings`.
 */
object WatchlistCostRatioHelper {
    const val MIN_MOVE_PCT: Double = 0.05
    const val EFFICIENT_MAX_PCT: Double = 5.0
    const val MODERATE_MAX_PCT: Double = 15.0

    fun evaluate(item: WatchlistItem): WatchlistCostRatioEval? {
        val bps = WatchlistSpreadAuditHelper.computeSpreadBps(item.bid, item.ask) ?: return null
        if (!item.changePct.isFinite()) return null
        val absMovePct = abs(item.changePct)
        if (absMovePct < MIN_MOVE_PCT) return null

        val spreadPct = bps / 100.0
        val costRatioPct = (spreadPct / absMovePct) * 100.0
        if (!costRatioPct.isFinite()) return null

        val tier = when {
            costRatioPct > MODERATE_MAX_PCT -> WatchlistCostRatioTier.HIGH_FRICTION
            costRatioPct > EFFICIENT_MAX_PCT -> WatchlistCostRatioTier.MODERATE
            else -> WatchlistCostRatioTier.EFFICIENT
        }

        return WatchlistCostRatioEval(
            spreadBps = bps,
            spreadPct = spreadPct,
            absMovePct = absMovePct,
            costRatioPct = costRatioPct,
            tier = tier,
        )
    }

    fun countHighFriction(items: List<WatchlistItem>): Int =
        items.count { evaluate(it)?.tier == WatchlistCostRatioTier.HIGH_FRICTION }

    fun badgeText(eval: WatchlistCostRatioEval, lang: AppLang): String {
        val pct = "${OrderSpreadCostHelper.formatFixed(eval.costRatioPct, 0)}%"
        return when (eval.tier) {
            WatchlistCostRatioTier.HIGH_FRICTION -> when (lang) {
                AppLang.TH -> "เสียดทาน $pct"
                AppLang.EN -> "FRIC $pct"
                AppLang.ZH -> "高耗 $pct"
                AppLang.VI -> "MA SÁT $pct"
                AppLang.ID -> "GESEK $pct"
            }
            WatchlistCostRatioTier.MODERATE -> when (lang) {
                AppLang.TH -> "ต้นทุน $pct"
                AppLang.EN -> "COST $pct"
                AppLang.ZH -> "成本 $pct"
                AppLang.VI -> "PHÍ $pct"
                AppLang.ID -> "BIAYA $pct"
            }
            WatchlistCostRatioTier.EFFICIENT -> when (lang) {
                AppLang.TH -> "คุ้ม $pct"
                AppLang.EN -> "EFF $pct"
                AppLang.ZH -> "低耗 $pct"
                AppLang.VI -> "GỌN $pct"
                AppLang.ID -> "EFIS $pct"
            }
        }
    }

    fun highFrictionCountLabel(count: Int, lang: AppLang): String = when (lang) {
        AppLang.TH -> "เสียดทาน $count"
        AppLang.EN -> "Fric $count"
        AppLang.ZH -> "高耗 $count"
        AppLang.VI -> "Ma sát $count"
        AppLang.ID -> "Gesek $count"
    }
}
