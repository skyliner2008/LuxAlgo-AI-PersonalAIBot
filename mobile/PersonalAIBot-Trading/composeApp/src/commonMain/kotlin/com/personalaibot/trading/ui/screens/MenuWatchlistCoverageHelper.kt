package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.roundToInt

enum class WatchlistCoverageTier {
    SYNCED,
    PARTIAL,
    DEGRADED,
    EMPTY,
}

data class MenuWatchlistCoverage(
    val tier: WatchlistCoverageTier,
    val totalSymbols: Int,
    val liveQuotedCount: Int,
    val staleOrMissingCount: Int,
    val pinnedCount: Int,
    val alertedCount: Int,
    val ratedCount: Int,
    val livePct: Int,
    val alertCoveragePct: Int,
)

/**
 * Pure KMP watchlist quote-sync & alert-coverage readiness pill for `MenuScreen`.
 * Reuses [AlertGroupHelper.normalizeBare] for symbol matching; zero new fields added
 * to `Strings` (JVM 255-slot guard).
 */
object MenuWatchlistCoverageHelper {

    fun summarize(
        watchlist: List<WatchlistItem>,
        alerts: List<PriceAlertItem>,
    ): MenuWatchlistCoverage {
        if (watchlist.isEmpty()) {
            return MenuWatchlistCoverage(
                tier = WatchlistCoverageTier.EMPTY,
                totalSymbols = 0,
                liveQuotedCount = 0,
                staleOrMissingCount = 0,
                pinnedCount = 0,
                alertedCount = 0,
                ratedCount = 0,
                livePct = 0,
                alertCoveragePct = 0,
            )
        }

        val activeAlertSymbols = alerts
            .asSequence()
            .filter { it.active && !it.triggered }
            .map { AlertGroupHelper.normalizeBare(it.symbol) }
            .filter { it.isNotEmpty() }
            .toSet()

        var liveQuoted = 0
        var pinned = 0
        var alerted = 0
        var rated = 0

        for (item in watchlist) {
            if (item.price.isFinite() && item.price > 0.0) liveQuoted++
            if (item.pinned) pinned++
            if (!item.rating.isNullOrBlank()) rated++
            if (AlertGroupHelper.normalizeBare(item.symbol) in activeAlertSymbols) alerted++
        }

        val total = watchlist.size
        val stale = total - liveQuoted
        val livePct = ((liveQuoted.toDouble() / total.toDouble()) * 100.0).roundToInt()
        val alertPct = ((alerted.toDouble() / total.toDouble()) * 100.0).roundToInt()

        val tier = when {
            stale > 0 && livePct < 80 -> WatchlistCoverageTier.DEGRADED
            stale == 0 && alerted > 0 -> WatchlistCoverageTier.SYNCED
            else -> WatchlistCoverageTier.PARTIAL
        }

        return MenuWatchlistCoverage(
            tier = tier,
            totalSymbols = total,
            liveQuotedCount = liveQuoted,
            staleOrMissingCount = stale,
            pinnedCount = pinned,
            alertedCount = alerted,
            ratedCount = rated,
            livePct = livePct,
            alertCoveragePct = alertPct,
        )
    }

    fun badgeText(tier: WatchlistCoverageTier, lang: AppLang): String = when (tier) {
        WatchlistCoverageTier.SYNCED -> when (lang) {
            AppLang.TH -> "พร้อม"
            AppLang.EN -> "SYNCED"
            AppLang.ZH -> "已同步"
            AppLang.VI -> "ĐỦ DỮ LIỆU"
            AppLang.ID -> "SINKRON"
        }
        WatchlistCoverageTier.PARTIAL -> when (lang) {
            AppLang.TH -> "บางส่วน"
            AppLang.EN -> "PARTIAL"
            AppLang.ZH -> "部分就绪"
            AppLang.VI -> "MỘT PHẦN"
            AppLang.ID -> "SEBAGIAN"
        }
        WatchlistCoverageTier.DEGRADED -> when (lang) {
            AppLang.TH -> "ขาดราคา"
            AppLang.EN -> "STALE"
            AppLang.ZH -> "缺报价"
            AppLang.VI -> "THIẾU GIÁ"
            AppLang.ID -> "USANG"
        }
        WatchlistCoverageTier.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun pillText(cov: MenuWatchlistCoverage, lang: AppLang): String {
        val base = "${cov.liveQuotedCount}/${cov.totalSymbols}"
        return when (lang) {
            AppLang.TH -> "ราคา $base · ปักหมุด ${cov.pinnedCount} · เตือน ${cov.alertedCount}"
            AppLang.EN -> "Quotes $base · Pin ${cov.pinnedCount} · Alert ${cov.alertedCount}"
            AppLang.ZH -> "报价 $base · 置顶 ${cov.pinnedCount} · 提醒 ${cov.alertedCount}"
            AppLang.VI -> "Giá $base · Ghim ${cov.pinnedCount} · Báo ${cov.alertedCount}"
            AppLang.ID -> "Harga $base · Semat ${cov.pinnedCount} · Alarm ${cov.alertedCount}"
        }
    }
}
