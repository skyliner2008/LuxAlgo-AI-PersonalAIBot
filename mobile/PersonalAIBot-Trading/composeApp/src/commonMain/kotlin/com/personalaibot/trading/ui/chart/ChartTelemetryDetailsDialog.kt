package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.BucketConfluenceSummary
import com.personalaibot.trading.ui.screens.CandleMomentumPattern
import com.personalaibot.trading.ui.screens.ChartAlertClusterHelper
import com.personalaibot.trading.ui.screens.ChartAlertClusterSummary
import com.personalaibot.trading.ui.screens.ChartBodyMomentumEval
import com.personalaibot.trading.ui.screens.ChartBodyMomentumHelper
import com.personalaibot.trading.ui.screens.ChartBodyMomentumState
import com.personalaibot.trading.ui.screens.ChartBreakoutProxEval
import com.personalaibot.trading.ui.screens.ChartBreakoutProxHelper
import com.personalaibot.trading.ui.screens.ChartBreakoutZone
import com.personalaibot.trading.ui.screens.ChartBucketConfluenceHelper
import com.personalaibot.trading.ui.screens.ChartCandlePatternEval
import com.personalaibot.trading.ui.screens.ChartCandlePatternHelper
import com.personalaibot.trading.ui.screens.ChartCloseLocationEval
import com.personalaibot.trading.ui.screens.ChartCloseLocationHelper
import com.personalaibot.trading.ui.screens.ChartClvState
import com.personalaibot.trading.ui.screens.ChartEmaStretchEval
import com.personalaibot.trading.ui.screens.ChartEmaStretchHelper
import com.personalaibot.trading.ui.screens.ChartEmaStretchState
import com.personalaibot.trading.ui.screens.ChartGapImpulseEval
import com.personalaibot.trading.ui.screens.ChartGapImpulseHelper
import com.personalaibot.trading.ui.screens.ChartGapImpulseState
import com.personalaibot.trading.ui.screens.ChartHistoryDepthEval
import com.personalaibot.trading.ui.screens.ChartHistoryDepthHelper
import com.personalaibot.trading.ui.screens.ChartHistoryDepthState
import com.personalaibot.trading.ui.screens.ChartPsychLevelEval
import com.personalaibot.trading.ui.screens.ChartPsychLevelHelper
import com.personalaibot.trading.ui.screens.ChartSqueezeEval
import com.personalaibot.trading.ui.screens.ChartSqueezeHelper
import com.personalaibot.trading.ui.screens.ChartSqueezeState
import com.personalaibot.trading.ui.screens.ChartVolumeSpikeEval
import com.personalaibot.trading.ui.screens.ChartVolumeSpikeHelper
import com.personalaibot.trading.ui.screens.ChartVolumeSpikeState
import com.personalaibot.trading.ui.screens.ChartWickPressureEval
import com.personalaibot.trading.ui.screens.ChartWickPressureHelper
import com.personalaibot.trading.ui.screens.ChartWickPressureState
import com.personalaibot.trading.ui.screens.MtfTrendDirection

/**
 * Expandable Chart Telemetry Details Dialog & shared [TelemetryPill] composable
 * extracted from `ChartTelemetryBar.kt` (Wave 96 Cycle 546).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ChartTelemetryDetailsDialog(
    sheetTitle: String,
    flowSectionTitle: String,
    signalsSectionTitle: String,
    lang: AppLang,
    bucketConfluence: BucketConfluenceSummary?,
    alertCluster: ChartAlertClusterSummary,
    psychLevel: ChartPsychLevelEval?,
    candlePattern: ChartCandlePatternEval?,
    squeezeEval: ChartSqueezeEval?,
    breakoutProx: ChartBreakoutProxEval?,
    volumeSpike: ChartVolumeSpikeEval?,
    historyDepth: ChartHistoryDepthEval?,
    emaStretch: ChartEmaStretchEval?,
    wickPressure: ChartWickPressureEval?,
    gapImpulse: ChartGapImpulseEval?,
    bodyMomentum: ChartBodyMomentumEval?,
    closeLocation: ChartCloseLocationEval?,
    onOpenQuickAlert: () -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = sheetTitle,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                )
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = sheetTitle,
                    tint = VelaColors.TextSecondary,
                    modifier = Modifier
                        .size(20.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { onDismiss() },
                )
            }

            if (bucketConfluence != null && bucketConfluence.buckets.isNotEmpty()) {
                Text(
                    text = flowSectionTitle,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextMuted,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    bucketConfluence.buckets.forEach { b ->
                        val bCol = when {
                            !b.sufficient -> VelaColors.TextMuted
                            b.direction == MtfTrendDirection.BULL -> VelaColors.BullBright
                            b.direction == MtfTrendDirection.BEAR -> VelaColors.BearBright
                            else -> VelaColors.TextSecondary
                        }
                        val glyph = when {
                            !b.sufficient -> "·"
                            b.direction == MtfTrendDirection.BULL -> "▲"
                            b.direction == MtfTrendDirection.BEAR -> "▼"
                            else -> "–"
                        }
                        val rsiSuffix = b.rsi?.let { " R${ChartBucketConfluenceHelper.formatRsiShort(it)}" } ?: ""
                        TelemetryPill(
                            text = "${b.label} $glyph$rsiSuffix",
                            color = bCol,
                            emphasized = b.sufficient && b.direction != MtfTrendDirection.NEUTRAL,
                        )
                    }
                }
                HorizontalDivider(color = VelaColors.BorderSubtle.copy(alpha = 0.6f))
            }

            Text(
                text = signalsSectionTitle,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextMuted,
            )
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (alertCluster.hasClusters) {
                    val clColor = if (alertCluster.hasOverlapConflict) VelaColors.BearBright else VelaColors.WarnAmber
                    TelemetryPill(
                        text = ChartAlertClusterHelper.badgeText(alertCluster, lang),
                        color = clColor,
                        emphasized = true,
                        onClick = {
                            onDismiss()
                            onOpenQuickAlert()
                        },
                    )
                }
                if (psychLevel != null) {
                    val rnColor = if (psychLevel.isNearMagnet) VelaColors.AccentCyan else VelaColors.TextSecondary
                    TelemetryPill(
                        text = ChartPsychLevelHelper.pillText(psychLevel, lang),
                        color = rnColor,
                        emphasized = psychLevel.isNearMagnet,
                    )
                }
                if (candlePattern != null) {
                    val patColor = when (candlePattern.pattern) {
                        CandleMomentumPattern.IMPULSE_BULL, CandleMomentumPattern.PIN_BULL -> VelaColors.BullBright
                        CandleMomentumPattern.IMPULSE_BEAR, CandleMomentumPattern.PIN_BEAR -> VelaColors.BearBright
                        CandleMomentumPattern.DOJI -> VelaColors.WarnAmber
                        CandleMomentumPattern.NORMAL -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartCandlePatternHelper.pillText(candlePattern, lang),
                        color = patColor,
                        emphasized = candlePattern.pattern != CandleMomentumPattern.NORMAL,
                    )
                }
                if (squeezeEval != null) {
                    val sqzColor = when (squeezeEval.state) {
                        ChartSqueezeState.SQUEEZE -> VelaColors.AccentCyan
                        ChartSqueezeState.EXPANSION -> VelaColors.WarnAmber
                        ChartSqueezeState.NORMAL -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartSqueezeHelper.pillText(squeezeEval, lang),
                        color = sqzColor,
                        emphasized = squeezeEval.state != ChartSqueezeState.NORMAL,
                    )
                }
                if (breakoutProx != null) {
                    val brkColor = when (breakoutProx.zone) {
                        ChartBreakoutZone.AT_HIGH -> VelaColors.BullBright
                        ChartBreakoutZone.AT_LOW -> VelaColors.BearBright
                        ChartBreakoutZone.MID_RANGE -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartBreakoutProxHelper.pillText(breakoutProx, lang),
                        color = brkColor,
                        emphasized = breakoutProx.zone != ChartBreakoutZone.MID_RANGE,
                    )
                }
                if (volumeSpike != null) {
                    val volColor = when (volumeSpike.state) {
                        ChartVolumeSpikeState.CLIMAX -> VelaColors.WarnAmber
                        ChartVolumeSpikeState.ELEVATED -> VelaColors.BullBright
                        ChartVolumeSpikeState.NORMAL, ChartVolumeSpikeState.DRY -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartVolumeSpikeHelper.pillText(volumeSpike, lang),
                        color = volColor,
                        emphasized = volumeSpike.state == ChartVolumeSpikeState.CLIMAX || volumeSpike.state == ChartVolumeSpikeState.ELEVATED,
                    )
                }
                if (historyDepth != null) {
                    val depthColor = when (historyDepth.state) {
                        ChartHistoryDepthState.CAPPED -> VelaColors.AccentCyan
                        ChartHistoryDepthState.EXPANDED -> VelaColors.BullBright
                        ChartHistoryDepthState.SHALLOW -> VelaColors.WarnAmber
                        ChartHistoryDepthState.STANDARD -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartHistoryDepthHelper.pillText(historyDepth, lang),
                        color = depthColor,
                        emphasized = historyDepth.state != ChartHistoryDepthState.STANDARD,
                    )
                }
                if (emaStretch != null) {
                    val stretchColor = when (emaStretch.state) {
                        ChartEmaStretchState.EXTENDED_HIGH -> VelaColors.WarnAmber
                        ChartEmaStretchState.EXTENDED_LOW -> VelaColors.AccentCyan
                        ChartEmaStretchState.BALANCED -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartEmaStretchHelper.pillText(emaStretch, lang),
                        color = stretchColor,
                        emphasized = emaStretch.state != ChartEmaStretchState.BALANCED,
                    )
                }
                if (wickPressure != null) {
                    val wickColor = when (wickPressure.state) {
                        ChartWickPressureState.BUY_REJECTION -> VelaColors.BullBright
                        ChartWickPressureState.SELL_REJECTION -> VelaColors.BearBright
                        ChartWickPressureState.INDECISION -> VelaColors.WarnAmber
                        ChartWickPressureState.BALANCED -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartWickPressureHelper.pillText(wickPressure, lang),
                        color = wickColor,
                        emphasized = wickPressure.state != ChartWickPressureState.BALANCED,
                    )
                }
                if (gapImpulse != null) {
                    val gapColor = when (gapImpulse.state) {
                        ChartGapImpulseState.GAP_UP -> VelaColors.BullBright
                        ChartGapImpulseState.GAP_DOWN -> VelaColors.BearBright
                        ChartGapImpulseState.FLAT -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartGapImpulseHelper.pillText(gapImpulse, lang),
                        color = gapColor,
                        emphasized = gapImpulse.state != ChartGapImpulseState.FLAT,
                    )
                }
                if (bodyMomentum != null) {
                    val momColor = when (bodyMomentum.state) {
                        ChartBodyMomentumState.BULL_IMPULSE -> VelaColors.BullBright
                        ChartBodyMomentumState.BEAR_IMPULSE -> VelaColors.BearBright
                        ChartBodyMomentumState.CHOPPY -> VelaColors.WarnAmber
                        ChartBodyMomentumState.NEUTRAL -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartBodyMomentumHelper.pillText(bodyMomentum, lang),
                        color = momColor,
                        emphasized = bodyMomentum.state != ChartBodyMomentumState.NEUTRAL,
                    )
                }
                if (closeLocation != null) {
                    val clvColor = when (closeLocation.state) {
                        ChartClvState.ACCUMULATION -> VelaColors.BullBright
                        ChartClvState.DISTRIBUTION -> VelaColors.BearBright
                        ChartClvState.BALANCED -> VelaColors.TextSecondary
                    }
                    TelemetryPill(
                        text = ChartCloseLocationHelper.pillText(closeLocation, lang),
                        color = clvColor,
                        emphasized = closeLocation.state != ChartClvState.BALANCED,
                    )
                }
            }
        }
    }
}

@Composable
internal fun TelemetryPill(
    text: String,
    color: Color,
    emphasized: Boolean,
    onClick: (() -> Unit)? = null,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(5.dp))
            .background(color.copy(alpha = if (emphasized) 0.14f else 0.08f))
            .border(0.6.dp, color.copy(alpha = if (emphasized) 0.48f else 0.30f), RoundedCornerShape(5.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    ) {
        Text(
            text = text,
            fontSize = 9.sp,
            fontWeight = if (emphasized) FontWeight.Bold else FontWeight.Medium,
            fontFamily = FontFamily.Monospace,
            color = color,
            maxLines = 1,
        )
    }
}
