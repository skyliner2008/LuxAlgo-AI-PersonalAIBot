package com.personalaibot.trading.ui.alerts

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.runtime.remember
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
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AlertAuditHelper
import com.personalaibot.trading.ui.screens.AlertAuditSummary
import com.personalaibot.trading.ui.screens.AlertBatchAuditHelper
import com.personalaibot.trading.ui.screens.AlertCoverageGapHelper
import com.personalaibot.trading.ui.screens.AlertCoverageGapState
import com.personalaibot.trading.ui.screens.AlertCoverageGapSummary
import com.personalaibot.trading.ui.screens.AlertDensityState
import com.personalaibot.trading.ui.screens.AlertDistanceBucketHelper
import com.personalaibot.trading.ui.screens.AlertDistanceBucketSummary
import com.personalaibot.trading.ui.screens.AlertFilterHealthSummary
import com.personalaibot.trading.ui.screens.AlertFilterHealthHelper
import com.personalaibot.trading.ui.screens.AlertHealthHelper
import com.personalaibot.trading.ui.screens.AlertPriorityMixHelper
import com.personalaibot.trading.ui.screens.AlertPriorityMixSummary
import com.personalaibot.trading.ui.screens.AlertPriorityState
import com.personalaibot.trading.ui.screens.AlertRearmReadyHelper
import com.personalaibot.trading.ui.screens.AlertRearmSummary
import com.personalaibot.trading.ui.screens.AlertSideBalanceHelper
import com.personalaibot.trading.ui.screens.AlertSideBalanceSummary
import com.personalaibot.trading.ui.screens.AlertSideBias
import com.personalaibot.trading.ui.screens.AlertStaleAgeHelper
import com.personalaibot.trading.ui.screens.AlertStaleAgeSummary
import com.personalaibot.trading.ui.screens.AlertTargetDensityHelper
import com.personalaibot.trading.ui.screens.AlertTargetDensitySummary

/**
 * Collapsible health banner & progressive-disclosure diagnostic panel extracted from `AlertsScreen.kt`.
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
            if (sideBalance.totalActive > 0) {
                val biasColor = when (sideBalance.bias) {
                    AlertSideBias.UPSIDE_HEAVY -> VelaColors.BullBright
                    AlertSideBias.DOWNSIDE_HEAVY -> VelaColors.BearBright
                    else -> VelaColors.TextSecondary
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertSideBalanceHelper.ratioText(sideBalance),
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .height(4.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(VelaColors.SurfaceElevated),
                    ) {
                        if (sideBalance.aboveCount > 0) {
                            Box(
                                modifier = Modifier
                                    .weight(sideBalance.aboveCount.toFloat())
                                    .height(4.dp)
                                    .background(VelaColors.BullBright),
                            )
                        }
                        if (sideBalance.belowCount > 0) {
                            Box(
                                modifier = Modifier
                                    .weight(sideBalance.belowCount.toFloat())
                                    .height(4.dp)
                                    .background(VelaColors.BearBright),
                            )
                        }
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(biasColor.copy(alpha = 0.14f))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = if (sideBalance.isOneSided) {
                                "${AlertSideBalanceHelper.biasBadgeLabel(sideBalance.bias, state.lang)} · ${AlertSideBalanceHelper.oneSidedHint(state.lang)}"
                            } else {
                                AlertSideBalanceHelper.biasBadgeLabel(sideBalance.bias, state.lang)
                            },
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = biasColor,
                            maxLines = 1,
                        )
                    }
                }
            }
            if (priorityMix.totalActive > 0) {
                val mixColor = when (priorityMix.state) {
                    AlertPriorityState.CONCENTRATED -> VelaColors.WarnAmber
                    AlertPriorityState.SINGLE_SIDED -> VelaColors.AccentCyan
                    AlertPriorityState.DIVERSIFIED, AlertPriorityState.EMPTY -> VelaColors.TextSecondary
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertPriorityMixHelper.compactText(priorityMix, state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Medium,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(mixColor.copy(alpha = 0.14f))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = AlertPriorityMixHelper.badgeLabel(priorityMix.state, state.lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = mixColor,
                            maxLines = 1,
                        )
                    }
                }
            }
            if (targetDensity.totalActive >= 2) {
                val densColor = when (targetDensity.state) {
                    AlertDensityState.REDUNDANT -> VelaColors.BearBright
                    AlertDensityState.COMPACT -> VelaColors.WarnAmber
                    AlertDensityState.CLEAN, AlertDensityState.EMPTY -> VelaColors.BullBright
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertTargetDensityHelper.compactText(targetDensity, state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Medium,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(densColor.copy(alpha = 0.14f))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = AlertTargetDensityHelper.badgeLabel(targetDensity.state, state.lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = densColor,
                            maxLines = 1,
                        )
                    }
                }
            }
            if (coverageGap.state != AlertCoverageGapState.EMPTY) {
                val gapColor = when (coverageGap.state) {
                    AlertCoverageGapState.WATCH_GAP -> VelaColors.WarnAmber
                    AlertCoverageGapState.COVERED, AlertCoverageGapState.EMPTY -> VelaColors.BullBright
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertCoverageGapHelper.compactText(coverageGap, state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Medium,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(gapColor.copy(alpha = 0.14f))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = AlertCoverageGapHelper.badgeLabel(coverageGap.state, state.lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = gapColor,
                            maxLines = 1,
                        )
                    }
                }
            }
            if (distanceBuckets.totalActive > 0) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertDistanceBucketHelper.sectionLabel(state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                    if (distanceBuckets.pricedTotal > 0) {
                        Row(
                            modifier = Modifier
                                .width(44.dp)
                                .height(4.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(VelaColors.SurfaceElevated),
                        ) {
                            if (distanceBuckets.crossedCount > 0) {
                                Box(
                                    modifier = Modifier
                                        .weight(distanceBuckets.crossedCount.toFloat())
                                        .height(4.dp)
                                        .background(VelaColors.BearBright),
                                )
                            }
                            if (distanceBuckets.nearCount > 0) {
                                Box(
                                    modifier = Modifier
                                        .weight(distanceBuckets.nearCount.toFloat())
                                        .height(4.dp)
                                        .background(VelaColors.WarnAmber),
                                )
                            }
                            if (distanceBuckets.midCount > 0) {
                                Box(
                                    modifier = Modifier
                                        .weight(distanceBuckets.midCount.toFloat())
                                        .height(4.dp)
                                        .background(VelaColors.AccentCyan),
                                )
                            }
                            if (distanceBuckets.farCount > 0) {
                                Box(
                                    modifier = Modifier
                                        .weight(distanceBuckets.farCount.toFloat())
                                        .height(4.dp)
                                        .background(VelaColors.TextSecondary.copy(alpha = 0.45f)),
                                )
                            }
                        }
                    }
                    Text(
                        text = AlertDistanceBucketHelper.compactCountsText(distanceBuckets, state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = if (distanceBuckets.isHotCluster) VelaColors.WarnAmber else VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (distanceBuckets.isHotCluster) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(5.dp))
                                .background(VelaColors.WarnAmber.copy(alpha = 0.16f))
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = AlertDistanceBucketHelper.hotBadgeLabel(state.lang),
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.WarnAmber,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
            if (staleAge.hasCleanupHints) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertStaleAgeHelper.bannerText(staleAge, state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.WarnAmber,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(VelaColors.WarnAmber.copy(alpha = 0.14f))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = AlertStaleAgeHelper.cleanupBadgeLabel(state.lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.WarnAmber,
                            maxLines = 1,
                        )
                    }
                }
            }
            if (rearmSummary.triggeredCount > 0) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertRearmReadyHelper.bannerText(rearmSummary, state.lang),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = when {
                            rearmSummary.willRefireCount > 0 -> VelaColors.BearBright
                            rearmSummary.readyCount > 0 -> VelaColors.BullBright
                            else -> VelaColors.TextSecondary
                        },
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (rearmSummary.readyIds.isNotEmpty()) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(VelaColors.BullPillBg)
                                .border(0.6.dp, VelaColors.BullBright.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                                .clickable {
                                    rearmSummary.readyIds.forEach { onRearmAlert(it) }
                                }
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = AlertRearmReadyHelper.rearmReadyLabel(rearmSummary.readyIds.size, state.lang),
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.BullBright,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
            if (audit.hasIssues) {
                val crossedPauseIds = AlertBatchAuditHelper.crossedIdsToPause(state.alerts, audit)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = AlertAuditHelper.bannerText(audit, state.lang),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = if (audit.crossedCount > 0) VelaColors.BearBright else VelaColors.WarnAmber,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (crossedPauseIds.isNotEmpty()) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color(0x28F59E0B))
                                    .clickable {
                                        crossedPauseIds.forEach { onToggleAlert(it) }
                                    }
                                    .padding(horizontal = 7.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = AlertBatchAuditHelper.pauseCrossedLabel(crossedPauseIds.size, state.lang),
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.WarnAmber,
                                    maxLines = 1,
                                )
                            }
                        }
                        if (audit.staleTriggeredCount > 0) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(VelaColors.BearPillBg)
                                    .clickable(onClick = onRequestClearStale)
                                    .padding(horizontal = 7.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = AlertAuditHelper.clearStaleLabel(state.lang),
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.BearBright,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
