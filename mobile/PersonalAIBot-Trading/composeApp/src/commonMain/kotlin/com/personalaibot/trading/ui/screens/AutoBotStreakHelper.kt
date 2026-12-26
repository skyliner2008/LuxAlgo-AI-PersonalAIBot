package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord

enum class StreakDirection {
    WIN,
    LOSS,
    NONE,
}

enum class StreakTiltTier {
    NEUTRAL,
    HOT_RUN,
    COOL_DOWN,
    TILT_STOP,
}

data class AutoBotStreakSummary(
    val totalTrades: Int,
    val currentDirection: StreakDirection,
    val currentCount: Int,
    val maxWinStreak: Int,
    val maxLossStreak: Int,
    val currentStreakPnlUsd: Double,
    val tiltTier: StreakTiltTier,
)

/**
 * Pure KMP consecutive win/loss streak & tilt-guard helper for `QuantAutoBotView`.
 * `QuantPaperEngine.kt` stores `recentClosedTrades` newest-first (`listOf(record) + existing`).
 * Uses `1e-9` breakeven parity; breakeven trades reset active streaks.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AutoBotStreakHelper {
    private const val WIN_EPS = 1e-9
    const val COOL_DOWN_LOSS_COUNT = 2
    const val TILT_STOP_LOSS_COUNT = 4
    const val HOT_RUN_WIN_COUNT = 3

    fun analyze(trades: List<ClosedTradeRecord>): AutoBotStreakSummary {
        val valid = trades.filter { it.netPnlUsd.isFinite() }
        if (valid.isEmpty()) {
            return AutoBotStreakSummary(
                totalTrades = 0,
                currentDirection = StreakDirection.NONE,
                currentCount = 0,
                maxWinStreak = 0,
                maxLossStreak = 0,
                currentStreakPnlUsd = 0.0,
                tiltTier = StreakTiltTier.NEUTRAL,
            )
        }

        // Preserve newest-first order when timestamps are unset or tied.
        val newestFirst = if (valid.any { it.closedAtMs > 0L }) {
            valid.sortedByDescending { it.closedAtMs }
        } else {
            valid
        }

        fun dirOf(pnl: Double): StreakDirection = when {
            pnl > WIN_EPS -> StreakDirection.WIN
            pnl < -WIN_EPS -> StreakDirection.LOSS
            else -> StreakDirection.NONE
        }

        // Current streak from index 0 (newest)
        val firstDir = dirOf(newestFirst.first().netPnlUsd)
        var currentCount = 0
        var currentPnl = 0.0
        if (firstDir != StreakDirection.NONE) {
            for (tr in newestFirst) {
                if (dirOf(tr.netPnlUsd) == firstDir) {
                    currentCount += 1
                    currentPnl += tr.netPnlUsd
                } else {
                    break
                }
            }
        }

        // Max streaks across full history
        var maxWin = 0
        var maxLoss = 0
        var runWin = 0
        var runLoss = 0
        for (tr in newestFirst.asReversed()) {
            when (dirOf(tr.netPnlUsd)) {
                StreakDirection.WIN -> {
                    runWin += 1
                    runLoss = 0
                    if (runWin > maxWin) maxWin = runWin
                }
                StreakDirection.LOSS -> {
                    runLoss += 1
                    runWin = 0
                    if (runLoss > maxLoss) maxLoss = runLoss
                }
                StreakDirection.NONE -> {
                    runWin = 0
                    runLoss = 0
                }
            }
        }

        val tiltTier = when {
            firstDir == StreakDirection.LOSS && currentCount >= TILT_STOP_LOSS_COUNT -> StreakTiltTier.TILT_STOP
            firstDir == StreakDirection.LOSS && currentCount >= COOL_DOWN_LOSS_COUNT -> StreakTiltTier.COOL_DOWN
            firstDir == StreakDirection.WIN && currentCount >= HOT_RUN_WIN_COUNT -> StreakTiltTier.HOT_RUN
            else -> StreakTiltTier.NEUTRAL
        }

        return AutoBotStreakSummary(
            totalTrades = valid.size,
            currentDirection = firstDir,
            currentCount = currentCount,
            maxWinStreak = maxWin,
            maxLossStreak = maxLoss,
            currentStreakPnlUsd = currentPnl,
            tiltTier = tiltTier,
        )
    }

    fun formatCurrentCode(summary: AutoBotStreakSummary): String = when (summary.currentDirection) {
        StreakDirection.WIN -> "${summary.currentCount}W"
        StreakDirection.LOSS -> "${summary.currentCount}L"
        StreakDirection.NONE -> "—"
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สตรีคชนะ/แพ้ & ตัวกันอารมณ์"
        AppLang.EN -> "Win/Loss Streak & Tilt Guard"
        AppLang.ZH -> "连胜/连亏与冷静保护"
        AppLang.VI -> "Chuỗi thắng/thua & Cảnh báo"
        AppLang.ID -> "Rentetan Menang/Kalah & Rem"
    }

    fun tierBadge(tier: StreakTiltTier, lang: AppLang): String = when (tier) {
        StreakTiltTier.TILT_STOP -> when (lang) {
            AppLang.TH -> "หยุดพัก"
            AppLang.EN -> "TILT STOP"
            AppLang.ZH -> "暂停交易"
            AppLang.VI -> "TẠM DỪNG"
            AppLang.ID -> "STOP DULU"
        }
        StreakTiltTier.COOL_DOWN -> when (lang) {
            AppLang.TH -> "พักจังหวะ"
            AppLang.EN -> "COOLDOWN"
            AppLang.ZH -> "注意冷静"
            AppLang.VI -> "GIẢM NHỊP"
            AppLang.ID -> "PENDINGIN"
        }
        StreakTiltTier.HOT_RUN -> when (lang) {
            AppLang.TH -> "ฟอร์มร้อน"
            AppLang.EN -> "HOT RUN"
            AppLang.ZH -> "连胜态势"
            AppLang.VI -> "PHONG ĐỘ"
            AppLang.ID -> "ON FIRE"
        }
        StreakTiltTier.NEUTRAL -> when (lang) {
            AppLang.TH -> "ปกติ"
            AppLang.EN -> "STEADY"
            AppLang.ZH -> "平稳"
            AppLang.VI -> "ỔN ĐỊNH"
            AppLang.ID -> "STABIL"
        }
    }

    fun currentLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปัจจุบัน"
        AppLang.EN -> "Current"
        AppLang.ZH -> "当前"
        AppLang.VI -> "Hiện tại"
        AppLang.ID -> "Saat ini"
    }

    fun maxWinLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ชนะติดสูงสุด"
        AppLang.EN -> "Max Win"
        AppLang.ZH -> "最长连胜"
        AppLang.VI -> "Thắng max"
        AppLang.ID -> "Menang max"
    }

    fun maxLossLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "แพ้ติดสูงสุด"
        AppLang.EN -> "Max Loss"
        AppLang.ZH -> "最长连亏"
        AppLang.VI -> "Thua max"
        AppLang.ID -> "Kalah max"
    }
}
