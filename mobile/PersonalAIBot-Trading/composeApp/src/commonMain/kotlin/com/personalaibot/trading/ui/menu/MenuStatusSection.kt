package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Face
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.screens.*
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateStatus
import com.personalaibot.trading.voice.GeminiLiveSpeechReader
import kotlinx.coroutines.delay

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MenuJournalStatusStrip(
    status: MenuJournalStatus,
    lang: AppLang,
    onClick: () -> Unit,
) {
    val wrColor = when {
        status.winRatePct == null -> VelaColors.TextMuted
        status.winRatePct >= 50.0 -> VelaColors.BullBright
        status.winRatePct < 45.0 -> VelaColors.BearBright
        else -> VelaColors.WarnAmber
    }
    val consistencyColor = when (status.consistency.status) {
        ConsistencyGateStatus.PASS -> VelaColors.BullBright
        ConsistencyGateStatus.WARN -> VelaColors.WarnAmber
        ConsistencyGateStatus.BREACH -> VelaColors.BearBright
        ConsistencyGateStatus.NO_PROFIT -> VelaColors.TextMuted
    }
    val bestDirText = MenuJournalSummaryHelper.bestDirectionLabel(status.bestDirection, lang)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 16.dp, bottom = 14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.tradesLabel(status.closedTrades, lang),
                textColor = VelaColors.TextPrimary,
                borderColor = VelaColors.BorderSubtle,
            )
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.winRateLabel(status.winRatePct),
                textColor = wrColor,
                borderColor = wrColor.copy(alpha = 0.35f),
            )
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.consistencyPillText(status.consistency, lang),
                textColor = consistencyColor,
                borderColor = consistencyColor.copy(alpha = 0.4f),
            )
            if (bestDirText != null) {
                MenuJournalMiniPill(
                    text = bestDirText,
                    textColor = VelaColors.AccentCyan,
                    borderColor = VelaColors.AccentCyan.copy(alpha = 0.35f),
                )
            }
        }
        if (
            status.consistency.status == ConsistencyGateStatus.WARN ||
            status.consistency.status == ConsistencyGateStatus.BREACH
        ) {
            Text(
                text = AutoBotConsistencyHelper.footerHint(status.consistency, lang),
                fontSize = 11.sp,
                color = consistencyColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun MenuJournalMiniPill(
    text: String,
    textColor: Color,
    borderColor: Color,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.8.dp, borderColor, RoundedCornerShape(10.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Text(
            text = text,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = textColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MenuRiskGuardStrip(
    summary: MenuRiskGuardSummary,
    lang: AppLang,
    onClick: () -> Unit,
) {
    val tierColor = when (summary.tier) {
        MenuRiskTier.SAFE -> VelaColors.BullBright
        MenuRiskTier.CAUTION -> VelaColors.WarnAmber
        MenuRiskTier.CRITICAL, MenuRiskTier.LOCKED -> VelaColors.BearBright
    }
    val killColor = if (summary.killSwitchOn) VelaColors.BearBright else VelaColors.AccentCyan
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 16.dp, bottom = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MenuJournalMiniPill(
            text = MenuRiskGuardHelper.tierLabel(summary.tier, lang),
            textColor = tierColor,
            borderColor = tierColor.copy(alpha = 0.45f),
        )
        MenuJournalMiniPill(
            text = MenuRiskGuardHelper.killBadgeLabel(summary.killSwitchOn, lang),
            textColor = killColor,
            borderColor = killColor.copy(alpha = 0.4f),
        )
        Spacer(Modifier.weight(1f))
        Text(
            text = MenuRiskGuardHelper.bufferLabel(summary, lang),
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = FontFamily.Monospace,
            color = tierColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MenuSessionPulseStrip(
    pulse: MenuSessionPulse,
    lang: AppLang,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = MenuSessionPulseHelper.headerLabel(lang),
            fontSize = 10.5.sp,
            fontWeight = FontWeight.SemiBold,
            color = VelaColors.TextMuted,
            maxLines = 1,
        )
        Spacer(Modifier.weight(1f))
        MenuJournalMiniPill(
            text = MenuSessionPulseHelper.openPillLabel(pulse.openCount, lang),
            textColor = if (pulse.hasOpen) VelaColors.BullBright else VelaColors.TextMuted,
            borderColor = (if (pulse.hasOpen) VelaColors.BullBright else VelaColors.BorderSubtle).copy(alpha = 0.45f),
        )
        if (pulse.extendedCount > 0) {
            MenuJournalMiniPill(
                text = MenuSessionPulseHelper.extendedPillLabel(pulse.extendedCount, lang),
                textColor = VelaColors.WarnAmber,
                borderColor = VelaColors.WarnAmber.copy(alpha = 0.45f),
            )
        }
        if (pulse.closedCount > 0) {
            MenuJournalMiniPill(
                text = MenuSessionPulseHelper.closedPillLabel(pulse.closedCount, lang),
                textColor = VelaColors.TextSecondary,
                borderColor = VelaColors.BorderStrong,
            )
        }
    }
}

@Composable
fun MenuNavRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.SurfaceElevated),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = VelaColors.TextPrimary, modifier = Modifier.size(19.dp))
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(title, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
            Text(subtitle, fontSize = 11.5.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = VelaColors.TextSecondary)
    }
}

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
