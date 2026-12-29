package com.personalaibot.trading.ui.alerts

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AlertAuditHelper
import com.personalaibot.trading.ui.screens.AlertAuditSummary
import com.personalaibot.trading.ui.screens.AlertCoverageGapHelper
import com.personalaibot.trading.ui.screens.AlertCoverageGapState
import com.personalaibot.trading.ui.screens.AlertCoverageGapSummary
import com.personalaibot.trading.ui.screens.AlertDensityState
import com.personalaibot.trading.ui.screens.AlertDistanceBucketSummary
import com.personalaibot.trading.ui.screens.AlertFilterHealthHelper
import com.personalaibot.trading.ui.screens.AlertFilterHealthSummary
import com.personalaibot.trading.ui.screens.AlertHealthHelper
import com.personalaibot.trading.ui.screens.AlertPriorityMixHelper
import com.personalaibot.trading.ui.screens.AlertPriorityMixSummary
import com.personalaibot.trading.ui.screens.AlertPriorityState
import com.personalaibot.trading.ui.screens.AlertRearmSummary
import com.personalaibot.trading.ui.screens.AlertSideBalanceSummary
import com.personalaibot.trading.ui.screens.AlertStaleAgeSummary
import com.personalaibot.trading.ui.screens.AlertTargetDensityHelper
import com.personalaibot.trading.ui.screens.AlertTargetDensitySummary

/**
 * Collapsible health banner & progressive-disclosure diagnostic panel.
 * Detailed rows live in `AlertHealthDiagnosticRows.kt` (Wave 89, Cycle 509).
 */
@Composable
fun AlertsHealthBannerCard(
    state: TradingUiState,
    audit: AlertAuditSummary,
    filterHealth: AlertFilterHealthSummary,
    rearmSummary: AlertRearmSummary,
    sideBalance: AlertSideBalanceSummary,
    priorityMix: AlertPriorityMixSummary,
    targetDensity: AlertTargetDensitySummary,
    coverageGap: AlertCoverageGapSummary,
    distanceBuckets: AlertDistanceBucketSummary,
    staleAge: AlertStaleAgeSummary,
    healthDetailsExpanded: Boolean,
    onToggleExpanded: () -> Unit,
    onRearmAlert: (String) -> Unit,
    onToggleAlert: (String) -> Unit,
    onRequestClearStale: () -> Unit,
) {
    val health = remember(
        state.alerts,
        state.activeSymbol,
        state.activeDisplaySymbol,
        state.activePrice,
        state.watchlist,
    ) {
        AlertHealthHelper.summarize(state.alerts) { sym ->
            AlertAuditHelper.resolveMatchedPrice(sym, state)
        }
    }
    val near = health.nearest
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, if (audit.hasIssues) VelaColors.WarnAmber.copy(alpha = 0.45f) else VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
            .padding(horizontal = 11.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "${when (state.lang) {
                        AppLang.TH -> "ใช้งาน"
                        AppLang.EN -> "ACT"
                        AppLang.ZH -> "生效"
                        AppLang.VI -> "BẬT"
                        AppLang.ID -> "AKT"
                    }} ${health.active}",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BullBright,
                )
                Text(
                    text = "${when (state.lang) {
                        AppLang.TH -> "ถึงเป้า"
                        AppLang.EN -> "HIT"
                        AppLang.ZH -> "触发"
                        AppLang.VI -> "CHẠM"
                        AppLang.ID -> "PICU"
                    }} ${health.triggered}",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.WarnAmber,
                )
                if (health.duplicateTargetCount > 0) {
                    Text(
                        text = "${when (state.lang) {
                            AppLang.TH -> "ซ้ำ"
                            AppLang.EN -> "DUP"
                            AppLang.ZH -> "重复"
                            AppLang.VI -> "TRÙNG"
                            AppLang.ID -> "DUP"
                        }} ${health.duplicateTargetCount}",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.BearBright,
                    )
                }
                if (filterHealth.totalNearCount > 0) {
                    Text(
                        text = AlertFilterHealthHelper.nearPillText(filterHealth.totalNearCount, state.lang),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.AccentCyan,
                    )
                }
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (near != null) {
                    val arrow = if (near.condition == "ABOVE") "▲" else "▼"
                    val nearColor = if (near.condition == "ABOVE") VelaColors.WarnAmber else VelaColors.AccentCyan
                    Text(
                        text = "$arrow ${near.symbol.take(8)} ${AlertHealthHelper.formatDistancePct(near.distancePct)}",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = nearColor,
                        maxLines = 1,
                    )
                }
                val alertToggleLabel = when (state.lang) {
                    AppLang.TH -> if (healthDetailsExpanded) "ซ่อน ▲" else "รายละเอียด ▼"
                    AppLang.EN -> if (healthDetailsExpanded) "Hide ▲" else "Details ▼"
                    AppLang.ZH -> if (healthDetailsExpanded) "收起 ▲" else "详情 ▼"
                    AppLang.VI -> if (healthDetailsExpanded) "Ẩn ▲" else "Chi tiết ▼"
                    AppLang.ID -> if (healthDetailsExpanded) "Tutup ▲" else "Detail ▼"
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(if (healthDetailsExpanded) VelaColors.AccentCyan.copy(alpha = 0.14f) else VelaColors.SurfaceElevated)
                        .border(
                            0.7.dp,
                            if (healthDetailsExpanded) VelaColors.AccentCyan.copy(alpha = 0.55f) else VelaColors.BorderSubtle,
                            RoundedCornerShape(6.dp),
                        )
                        .clickable(onClick = onToggleExpanded)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = alertToggleLabel,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (healthDetailsExpanded) VelaColors.AccentCyan else VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                }
            }
        }
        if (healthDetailsExpanded) {
            if (sideBalance.totalActive > 0) AlertsSideBalanceRow(sideBalance, state.lang)
            if (priorityMix.totalActive > 0) {
                val mixColor = when (priorityMix.state) {
                    AlertPriorityState.CONCENTRATED -> VelaColors.WarnAmber
                    AlertPriorityState.SINGLE_SIDED -> VelaColors.AccentCyan
                    AlertPriorityState.DIVERSIFIED, AlertPriorityState.EMPTY -> VelaColors.TextSecondary
                }
                AlertsCompactBadgeRow(
                    text = AlertPriorityMixHelper.compactText(priorityMix, state.lang),
                    badgeLabel = AlertPriorityMixHelper.badgeLabel(priorityMix.state, state.lang),
                    badgeColor = mixColor,
                )
            }
            if (targetDensity.totalActive >= 2) {
                val densColor = when (targetDensity.state) {
                    AlertDensityState.REDUNDANT -> VelaColors.BearBright
                    AlertDensityState.COMPACT -> VelaColors.WarnAmber
                    AlertDensityState.CLEAN, AlertDensityState.EMPTY -> VelaColors.BullBright
                }
                AlertsCompactBadgeRow(
                    text = AlertTargetDensityHelper.compactText(targetDensity, state.lang),
                    badgeLabel = AlertTargetDensityHelper.badgeLabel(targetDensity.state, state.lang),
                    badgeColor = densColor,
                )
            }
            if (coverageGap.state != AlertCoverageGapState.EMPTY) {
                val gapColor = when (coverageGap.state) {
                    AlertCoverageGapState.WATCH_GAP -> VelaColors.WarnAmber
                    AlertCoverageGapState.COVERED, AlertCoverageGapState.EMPTY -> VelaColors.BullBright
                }
                AlertsCompactBadgeRow(
                    text = AlertCoverageGapHelper.compactText(coverageGap, state.lang),
                    badgeLabel = AlertCoverageGapHelper.badgeLabel(coverageGap.state, state.lang),
                    badgeColor = gapColor,
                )
            }
            if (distanceBuckets.totalActive > 0) AlertsDistanceBucketsRow(distanceBuckets, state.lang)
            AlertsStaleAndRearmRows(staleAge, rearmSummary, state.lang, onRearmAlert)
            if (audit.hasIssues) AlertsAuditIssuesRow(state, audit, onToggleAlert, onRequestClearStale)
        }
    }
}
