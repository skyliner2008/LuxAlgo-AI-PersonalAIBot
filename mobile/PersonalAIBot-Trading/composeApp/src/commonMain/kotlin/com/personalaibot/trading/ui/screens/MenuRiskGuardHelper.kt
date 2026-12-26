package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.RiskHudSnapshot
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.round

enum class MenuRiskTier {
    SAFE,
    CAUTION,
    CRITICAL,
    LOCKED,
}

data class MenuRiskGuardSummary(
    val tier: MenuRiskTier,
    val headroomPct: Double,
    val usedPct: Double,
    val remainingUsd: Double,
    val killSwitchOn: Boolean,
    val breachedReason: String?,
)

/**
 * Pure KMP daily drawdown headroom & kill-switch guard summary for the Menu hub.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object MenuRiskGuardHelper {

    fun evaluate(
        riskHud: RiskHudSnapshot,
        killSwitchOn: Boolean,
        maxDailyLossUsd: Double = 5_000.0,
    ): MenuRiskGuardSummary {
        val breached = riskHud.breached?.trim()?.takeIf { it.isNotEmpty() }
        val remainingUsd = if (riskHud.dailyHeadroom.isFinite()) {
            riskHud.dailyHeadroom.coerceAtLeast(0.0)
        } else {
            0.0
        }

        val usedPct = when {
            riskHud.dailyLossPctUsed.isFinite() && riskHud.dailyLossPctUsed > 0.0 ->
                riskHud.dailyLossPctUsed.coerceIn(0.0, 100.0)
            maxDailyLossUsd.isFinite() && maxDailyLossUsd > 0.0 && riskHud.dailyHeadroom.isFinite() ->
                (((maxDailyLossUsd - riskHud.dailyHeadroom) / maxDailyLossUsd) * 100.0).coerceIn(0.0, 100.0)
            else -> 0.0
        }
        val headroomPct = (100.0 - usedPct).coerceIn(0.0, 100.0)

        val tier = when {
            killSwitchOn || breached != null -> MenuRiskTier.LOCKED
            headroomPct <= 25.0 || remainingUsd <= 0.0 -> MenuRiskTier.CRITICAL
            headroomPct <= 55.0 -> MenuRiskTier.CAUTION
            else -> MenuRiskTier.SAFE
        }

        return MenuRiskGuardSummary(
            tier = tier,
            headroomPct = headroomPct,
            usedPct = usedPct,
            remainingUsd = remainingUsd,
            killSwitchOn = killSwitchOn,
            breachedReason = breached,
        )
    }

    fun tierLabel(tier: MenuRiskTier, lang: AppLang): String = when (tier) {
        MenuRiskTier.SAFE -> when (lang) {
            AppLang.TH -> "ปลอดภัย"
            AppLang.EN -> "SAFE"
            AppLang.ZH -> "安全"
            AppLang.VI -> "AN TOÀN"
            AppLang.ID -> "AMAN"
        }
        MenuRiskTier.CAUTION -> when (lang) {
            AppLang.TH -> "ระวัง"
            AppLang.EN -> "CAUTION"
            AppLang.ZH -> "警戒"
            AppLang.VI -> "CẨN TRỌNG"
            AppLang.ID -> "WASPADA"
        }
        MenuRiskTier.CRITICAL -> when (lang) {
            AppLang.TH -> "วิกฤต"
            AppLang.EN -> "CRITICAL"
            AppLang.ZH -> "危急"
            AppLang.VI -> "NGUY KỊCH"
            AppLang.ID -> "KRITIS"
        }
        MenuRiskTier.LOCKED -> when (lang) {
            AppLang.TH -> "ล็อกแล้ว"
            AppLang.EN -> "LOCKED"
            AppLang.ZH -> "已锁定"
            AppLang.VI -> "ĐÃ KHÓA"
            AppLang.ID -> "TERKUNCI"
        }
    }

    fun killBadgeLabel(killSwitchOn: Boolean, lang: AppLang): String = if (killSwitchOn) {
        when (lang) {
            AppLang.TH -> "Kill: เปิด"
            AppLang.EN -> "Kill: ARMED"
            AppLang.ZH -> "熔断: 开"
            AppLang.VI -> "Ngắt: BẬT"
            AppLang.ID -> "Rem: AKTIF"
        }
    } else {
        when (lang) {
            AppLang.TH -> "Guard พร้อม"
            AppLang.EN -> "Guard OK"
            AppLang.ZH -> "风控就绪"
            AppLang.VI -> "Bảo vệ OK"
            AppLang.ID -> "Proteksi OK"
        }
    }

    fun bufferLabel(summary: MenuRiskGuardSummary, lang: AppLang): String {
        val usd = "$${formatPrice(summary.remainingUsd, 0)}"
        val pct = "${round(summary.headroomPct).toInt()}%"
        return when (lang) {
            AppLang.TH -> "เหลือ $usd ($pct)"
            AppLang.EN -> "$usd left ($pct)"
            AppLang.ZH -> "剩余 $usd ($pct)"
            AppLang.VI -> "Còn $usd ($pct)"
            AppLang.ID -> "Sisa $usd ($pct)"
        }
    }
}
