package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AlertHygieneTier
import com.personalaibot.trading.ui.screens.MenuAlertHygieneSummary
import com.personalaibot.trading.ui.screens.MenuSessionPulse
import com.personalaibot.trading.ui.screens.MenuWatchlistCoverage
import com.personalaibot.trading.ui.screens.WatchlistCoverageTier

/**
 * Unified compact 3-metric status bar consolidating `sessionPulse`, `wlCoverage`,
 * and `alertHygiene` into one sleek row (replacing 3 stacked strips in `MenuScreen`).
 * Zero new fields added to `Strings`.
 */
@Composable
fun MenuUnifiedStatusStrip(
    pulse: MenuSessionPulse,
    wlCoverage: MenuWatchlistCoverage,
    alertHygiene: MenuAlertHygieneSummary,
    lang: AppLang,
    modifier: Modifier = Modifier,
) {
    if (pulse.total == 0 && wlCoverage.totalSymbols == 0 && alertHygiene.totalAlerts == 0) return

    val sessionLabel = when (lang) {
        AppLang.TH -> "ตลาด"
        AppLang.EN -> "Markets"
        AppLang.ZH -> "市场"
        AppLang.VI -> "TT"
        AppLang.ID -> "Pasar"
    }
    val quotesLabel = when (lang) {
        AppLang.TH -> "ราคา"
        AppLang.EN -> "Quotes"
        AppLang.ZH -> "报价"
        AppLang.VI -> "Giá"
        AppLang.ID -> "Harga"
    }
    val alertsLabel = when (lang) {
        AppLang.TH -> "เตือน"
        AppLang.EN -> "Alerts"
        AppLang.ZH -> "提醒"
        AppLang.VI -> "Báo"
        AppLang.ID -> "Alarm"
    }

    val sessionCol = when {
        pulse.allClosed -> VelaColors.TextMuted
        pulse.hasOpen -> VelaColors.BullBright
        else -> VelaColors.WarnAmber
    }
    val covCol = when (wlCoverage.tier) {
        WatchlistCoverageTier.SYNCED -> VelaColors.BullBright
        WatchlistCoverageTier.DEGRADED -> VelaColors.BearBright
        WatchlistCoverageTier.PARTIAL -> VelaColors.WarnAmber
        WatchlistCoverageTier.EMPTY -> VelaColors.TextMuted
    }
    val hygCol = when (alertHygiene.tier) {
        AlertHygieneTier.CLEAN -> VelaColors.BullBright
        AlertHygieneTier.CLUTTERED -> VelaColors.BearBright
        AlertHygieneTier.NEEDS_NOTES -> VelaColors.WarnAmber
        AlertHygieneTier.EMPTY -> VelaColors.TextMuted
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 8.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        UnifiedStatusMetricCell(
            label = sessionLabel,
            value = if (pulse.total > 0) "${pulse.openCount}/${pulse.total}" else "—",
            accent = sessionCol,
            modifier = Modifier.weight(1f),
        )
        Box(modifier = Modifier.width(0.6.dp).height(20.dp).background(VelaColors.BorderSubtle))
        UnifiedStatusMetricCell(
            label = quotesLabel,
            value = if (wlCoverage.totalSymbols > 0) "${wlCoverage.liveQuotedCount}/${wlCoverage.totalSymbols}" else "—",
            accent = covCol,
            modifier = Modifier.weight(1f),
        )
        Box(modifier = Modifier.width(0.6.dp).height(20.dp).background(VelaColors.BorderSubtle))
        UnifiedStatusMetricCell(
            label = alertsLabel,
            value = if (alertHygiene.totalAlerts > 0) "${alertHygiene.activeCount}/${alertHygiene.totalAlerts}" else "0",
            accent = hygCol,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun UnifiedStatusMetricCell(
    label: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Text(
            text = label,
            fontSize = 8.5.sp,
            fontWeight = FontWeight.Medium,
            color = VelaColors.TextMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            text = value,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = accent,
            maxLines = 1,
        )
    }
}
