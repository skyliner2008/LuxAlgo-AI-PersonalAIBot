package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.roundToInt

enum class AlertHygieneTier {
    CLEAN,
    NEEDS_NOTES,
    CLUTTERED,
    EMPTY,
}

data class MenuAlertHygieneSummary(
    val tier: AlertHygieneTier,
    val totalAlerts: Int,
    val activeCount: Int,
    val triggeredCount: Int,
    val disabledCount: Int,
    val unNotedActiveCount: Int,
    val notedActivePct: Int,
    val inactiveSharePct: Int,
)

/**
 * Pure KMP alert-hygiene & un-noted active trigger audit pill for `MenuScreen`.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object MenuAlertHygieneHelper {
    const val CLUTTERED_INACTIVE_PCT = 50
    const val MIN_CLUTTERED_INACTIVE = 2
    const val MIN_ACTIVE_FOR_NOTE_AUDIT = 2

    fun summarize(alerts: List<PriceAlertItem>): MenuAlertHygieneSummary {
        if (alerts.isEmpty()) {
            return MenuAlertHygieneSummary(
                tier = AlertHygieneTier.EMPTY,
                totalAlerts = 0,
                activeCount = 0,
                triggeredCount = 0,
                disabledCount = 0,
                unNotedActiveCount = 0,
                notedActivePct = 0,
                inactiveSharePct = 0,
            )
        }

        var active = 0
        var triggered = 0
        var disabled = 0
        var unNotedActive = 0

        for (a in alerts) {
            when {
                a.triggered -> triggered++
                a.active -> {
                    active++
                    if (a.note.isBlank()) unNotedActive++
                }
                else -> disabled++
            }
        }

        val total = alerts.size
        val inactive = triggered + disabled
        val notedActivePct = if (active > 0) {
            (((active - unNotedActive).toDouble() / active.toDouble()) * 100.0).roundToInt()
        } else {
            0
        }
        val inactiveSharePct = ((inactive.toDouble() / total.toDouble()) * 100.0).roundToInt()

        val tier = when {
            inactive >= MIN_CLUTTERED_INACTIVE && inactiveSharePct >= CLUTTERED_INACTIVE_PCT ->
                AlertHygieneTier.CLUTTERED
            active >= MIN_ACTIVE_FOR_NOTE_AUDIT && notedActivePct < 50 ->
                AlertHygieneTier.NEEDS_NOTES
            else -> AlertHygieneTier.CLEAN
        }

        return MenuAlertHygieneSummary(
            tier = tier,
            totalAlerts = total,
            activeCount = active,
            triggeredCount = triggered,
            disabledCount = disabled,
            unNotedActiveCount = unNotedActive,
            notedActivePct = notedActivePct,
            inactiveSharePct = inactiveSharePct,
        )
    }

    fun badgeText(tier: AlertHygieneTier, lang: AppLang): String = when (tier) {
        AlertHygieneTier.CLEAN -> when (lang) {
            AppLang.TH -> "เรียบร้อย"
            AppLang.EN -> "CLEAN"
            AppLang.ZH -> "整洁"
            AppLang.VI -> "GỌN"
            AppLang.ID -> "RAPI"
        }
        AlertHygieneTier.NEEDS_NOTES -> when (lang) {
            AppLang.TH -> "ขาดโน้ต"
            AppLang.EN -> "NO NOTE"
            AppLang.ZH -> "缺备注"
            AppLang.VI -> "THIẾU GHI"
            AppLang.ID -> "TANPA CAT."
        }
        AlertHygieneTier.CLUTTERED -> when (lang) {
            AppLang.TH -> "ควรเคลียร์"
            AppLang.EN -> "TIDY UP"
            AppLang.ZH -> "待清理"
            AppLang.VI -> "CẦN DỌN"
            AppLang.ID -> "RAPIKAN"
        }
        AlertHygieneTier.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun pillText(summary: MenuAlertHygieneSummary, lang: AppLang): String {
        val a = summary.activeCount
        val t = summary.triggeredCount
        val d = summary.disabledCount
        val np = summary.notedActivePct
        return when (lang) {
            AppLang.TH -> "เตือน เปิด${a} · ยิงแล้ว${t} · ปิด${d} · โน้ต${np}%"
            AppLang.EN -> "Alerts ${a}A · ${t}T · ${d}Off · Note ${np}%"
            AppLang.ZH -> "提醒 开${a} · 触发${t} · 停${d} · 备注${np}%"
            AppLang.VI -> "Cảnh báo ${a}M · ${t}K · ${d}Tắt · Ghi ${np}%"
            AppLang.ID -> "Peringatan ${a}A · ${t}P · ${d}Mati · Cat ${np}%"
        }
    }
}
