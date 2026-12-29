package com.personalaibot.trading.ui.alerts

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AlertAuditHelper
import com.personalaibot.trading.ui.screens.AlertAuditSummary
import com.personalaibot.trading.ui.screens.AlertBatchAuditHelper
import com.personalaibot.trading.ui.screens.AlertDistanceBucketHelper
import com.personalaibot.trading.ui.screens.AlertDistanceBucketSummary
import com.personalaibot.trading.ui.screens.AlertRearmReadyHelper
import com.personalaibot.trading.ui.screens.AlertRearmSummary
import com.personalaibot.trading.ui.screens.AlertSideBalanceHelper
import com.personalaibot.trading.ui.screens.AlertSideBalanceSummary
import com.personalaibot.trading.ui.screens.AlertSideBias
import com.personalaibot.trading.ui.screens.AlertStaleAgeHelper
import com.personalaibot.trading.ui.screens.AlertStaleAgeSummary

/**
 * Progressive-disclosure diagnostic rows extracted from `AlertHealthPanel.kt`
 * (Wave 89, Cycle 509) — zero visual drift, zero new Strings fields.
 */
@Composable
internal fun AlertsCompactBadgeRow(
    text: String,
    badgeLabel: String,
    badgeColor: Color,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = text,
            fontSize = 9.sp,
            fontWeight = FontWeight.Medium,
            fontFamily = FontFamily.Monospace,
            color = VelaColors.TextSecondary,
            maxLines = 1,
        )
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(5.dp))
                .background(badgeColor.copy(alpha = 0.14f))
                .padding(horizontal = 5.dp, vertical = 1.dp),
        ) {
            Text(
                text = badgeLabel,
                fontSize = 8.5.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = badgeColor,
                maxLines = 1,
            )
        }
    }
}

@Composable
internal fun AlertsSideBalanceRow(
    sideBalance: AlertSideBalanceSummary,
    lang: AppLang,
) {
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
                Box(modifier = Modifier.weight(sideBalance.aboveCount.toFloat()).height(4.dp).background(VelaColors.BullBright))
            }
            if (sideBalance.belowCount > 0) {
                Box(modifier = Modifier.weight(sideBalance.belowCount.toFloat()).height(4.dp).background(VelaColors.BearBright))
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
                    "${AlertSideBalanceHelper.biasBadgeLabel(sideBalance.bias, lang)} · ${AlertSideBalanceHelper.oneSidedHint(lang)}"
                } else {
                    AlertSideBalanceHelper.biasBadgeLabel(sideBalance.bias, lang)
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

@Composable
internal fun AlertsDistanceBucketsRow(
    distanceBuckets: AlertDistanceBucketSummary,
    lang: AppLang,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = AlertDistanceBucketHelper.sectionLabel(lang),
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
                    Box(modifier = Modifier.weight(distanceBuckets.crossedCount.toFloat()).height(4.dp).background(VelaColors.BearBright))
                }
                if (distanceBuckets.nearCount > 0) {
                    Box(modifier = Modifier.weight(distanceBuckets.nearCount.toFloat()).height(4.dp).background(VelaColors.WarnAmber))
                }
                if (distanceBuckets.midCount > 0) {
                    Box(modifier = Modifier.weight(distanceBuckets.midCount.toFloat()).height(4.dp).background(VelaColors.AccentCyan))
                }
                if (distanceBuckets.farCount > 0) {
                    Box(
                        modifier = Modifier.weight(distanceBuckets.farCount.toFloat()).height(4.dp)
                            .background(VelaColors.TextSecondary.copy(alpha = 0.45f)),
                    )
                }
            }
        }
        Text(
            text = AlertDistanceBucketHelper.compactCountsText(distanceBuckets, lang),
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
                    text = AlertDistanceBucketHelper.hotBadgeLabel(lang),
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

@Composable
internal fun AlertsStaleAndRearmRows(
    staleAge: AlertStaleAgeSummary,
    rearmSummary: AlertRearmSummary,
    lang: AppLang,
    onRearmAlert: (String) -> Unit,
) {
    if (staleAge.hasCleanupHints) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AlertStaleAgeHelper.bannerText(staleAge, lang),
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
                    text = AlertStaleAgeHelper.cleanupBadgeLabel(lang),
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
                text = AlertRearmReadyHelper.bannerText(rearmSummary, lang),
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
                        .clickable { rearmSummary.readyIds.forEach { onRearmAlert(it) } }
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = AlertRearmReadyHelper.rearmReadyLabel(rearmSummary.readyIds.size, lang),
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.BullBright,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
internal fun AlertsAuditIssuesRow(
    state: TradingUiState,
    audit: AlertAuditSummary,
    onToggleAlert: (String) -> Unit,
    onRequestClearStale: () -> Unit,
) {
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
                        .clickable { crossedPauseIds.forEach { onToggleAlert(it) } }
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
