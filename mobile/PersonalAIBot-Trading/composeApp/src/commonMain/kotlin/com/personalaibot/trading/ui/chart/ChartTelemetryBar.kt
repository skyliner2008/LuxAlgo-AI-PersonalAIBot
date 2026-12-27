package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.CandleMomentumPattern
import com.personalaibot.trading.ui.screens.ChartAlertClusterHelper
import com.personalaibot.trading.ui.screens.ChartBodyMomentumHelper
import com.personalaibot.trading.ui.screens.ChartBodyMomentumState
import com.personalaibot.trading.ui.screens.ChartBreakoutProxHelper
import com.personalaibot.trading.ui.screens.ChartBreakoutZone
import com.personalaibot.trading.ui.screens.ChartBucketConfluenceHelper
import com.personalaibot.trading.ui.screens.ChartCandlePatternHelper
import com.personalaibot.trading.ui.screens.ChartCloseLocationHelper
import com.personalaibot.trading.ui.screens.ChartClvState
import com.personalaibot.trading.ui.screens.ChartEmaStretchHelper
import com.personalaibot.trading.ui.screens.ChartEmaStretchState
import com.personalaibot.trading.ui.screens.ChartGapImpulseHelper
import com.personalaibot.trading.ui.screens.ChartGapImpulseState
import com.personalaibot.trading.ui.screens.ChartHistoryDepthHelper
import com.personalaibot.trading.ui.screens.ChartHistoryDepthState
import com.personalaibot.trading.ui.screens.ChartMtfDivergenceHelper
import com.personalaibot.trading.ui.screens.ChartPsychLevelHelper
import com.personalaibot.trading.ui.screens.ChartRangePositionHelper
import com.personalaibot.trading.ui.screens.ChartSqueezeHelper
import com.personalaibot.trading.ui.screens.ChartSqueezeState
import com.personalaibot.trading.ui.screens.ChartVolumeSpikeHelper
import com.personalaibot.trading.ui.screens.ChartVolumeSpikeState
import com.personalaibot.trading.ui.screens.ChartWickPressureHelper
import com.personalaibot.trading.ui.screens.ChartWickPressureState
import com.personalaibot.trading.ui.screens.MtfDivergenceState
import com.personalaibot.trading.ui.screens.MtfTrendDirection
import com.personalaibot.trading.ui.screens.MtfTrendState
import com.personalaibot.trading.ui.screens.SmcRangeZone

/**
 * Decluttered chart telemetry bar extracted from `ChartScreen.kt`.
 * Keeps the inline viewport bar strictly to **3 essential live pills**
 * (`Flow`, `Regime`, `MTF Trend`) plus a compact **1-tap `Details +N` sheet**
 * housing all secondary telemetry (`CLV`, `Gap`, `Body`, `Wick`, `EMA Stretch`,
 * `History Depth`, `Volume Spike`, `Breakout`, `Squeeze`, `Pattern`, `Psych`,
 * `Alert Cluster`). Zero new fields added to `Strings`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ChartTelemetryBar(
    bars: List<MarketBar>,
    activePrice: Double,
    mtfStates: List<MtfTrendState>,
    activeSymbolAlerts: List<PriceAlertItem>,
    lang: AppLang,
    onOpenQuickAlert: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val bucketConfluence = remember(bars) {
        if (bars.size >= 20) ChartBucketConfluenceHelper.evaluate(bars) else null
    }
    val rangePosition = remember(bars, activePrice) {
        ChartRangePositionHelper.evaluate(bars, activePrice)
    }
    val mtfDiv = remember(bars, mtfStates) {
        ChartMtfDivergenceHelper.evaluate(bars, mtfStates)
    }
    val alertCluster = remember(activeSymbolAlerts) {
        ChartAlertClusterHelper.detect(activeSymbolAlerts)
    }
    val psychLevel = remember(activePrice) {
        ChartPsychLevelHelper.evaluate(activePrice)
    }
    val candlePattern = remember(bars) {
        ChartCandlePatternHelper.evaluateLatest(bars)
    }
    val squeezeEval = remember(bars) {
        ChartSqueezeHelper.evaluate(bars)
    }
    val breakoutProx = remember(bars, activePrice) {
        ChartBreakoutProxHelper.evaluate(bars, activePrice)
    }
    val volumeSpike = remember(bars) {
        ChartVolumeSpikeHelper.evaluate(bars)
    }
    val historyDepth = remember(bars) {
        ChartHistoryDepthHelper.evaluate(bars)
    }
    val emaStretch = remember(bars, activePrice) {
        ChartEmaStretchHelper.evaluate(bars, activePrice)
    }
    val wickPressure = remember(bars) {
        ChartWickPressureHelper.evaluate(bars)
    }
    val gapImpulse = remember(bars) {
        ChartGapImpulseHelper.evaluate(bars)
    }
    val bodyMomentum = remember(bars) {
        ChartBodyMomentumHelper.evaluate(bars)
    }
    val closeLocation = remember(bars) {
        ChartCloseLocationHelper.evaluate(bars)
    }

    val secondaryCount = listOf(
        alertCluster.hasClusters,
        psychLevel != null,
        candlePattern != null,
        squeezeEval != null,
        breakoutProx != null,
        volumeSpike != null,
        historyDepth != null,
        emaStretch != null,
        wickPressure != null,
        gapImpulse != null,
        bodyMomentum != null,
        closeLocation != null,
    ).count { it } + (bucketConfluence?.buckets?.size ?: 0)

    val hasAny = bucketConfluence != null || rangePosition != null || mtfDiv != null || secondaryCount > 0
    if (!hasAny) return

    var showDetailsSheet by remember { mutableStateOf(false) }

    val detailsChipLabel = when (lang) {
        AppLang.TH -> "รายละเอียด +$secondaryCount"
        AppLang.EN -> "Details +$secondaryCount"
        AppLang.ZH -> "详情 +$secondaryCount"
        AppLang.VI -> "Chi tiết +$secondaryCount"
        AppLang.ID -> "Detail +$secondaryCount"
    }
    val sheetTitle = when (lang) {
        AppLang.TH -> "ข้อมูลกราฟเชิงลึก"
        AppLang.EN -> "Chart Telemetry Details"
        AppLang.ZH -> "图表指标详情"
        AppLang.VI -> "Chi tiết dữ liệu biểu đồ"
        AppLang.ID -> "Detail Telemetri Grafik"
    }
    val flowSectionTitle = when (lang) {
        AppLang.TH -> "ความสอดคล้องหลายช่วง (1x / 4x / 16x)"
        AppLang.EN -> "Multi-Period Buckets (1x / 4x / 16x)"
        AppLang.ZH -> "多周期共振 (1x / 4x / 16x)"
        AppLang.VI -> "Đa chu kỳ (1x / 4x / 16x)"
        AppLang.ID -> "Bucket Multi-Periode (1x / 4x / 16x)"
    }
    val signalsSectionTitle = when (lang) {
        AppLang.TH -> "สัญญาณโครงสร้าง & โมเมนตัม"
        AppLang.EN -> "Structure & Momentum Signals"
        AppLang.ZH -> "结构与动量信号"
        AppLang.VI -> "Tín hiệu cấu trúc & Động lượng"
        AppLang.ID -> "Sinyal Struktur & Momentum"
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 12.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        // Essential Pill 1: Flow (Bucket Confluence)
        if (bucketConfluence != null) {
            val flowCol = when (bucketConfluence.alignedDirection) {
                MtfTrendDirection.BULL -> VelaColors.BullBright
                MtfTrendDirection.BEAR -> VelaColors.BearBright
                MtfTrendDirection.NEUTRAL -> VelaColors.TextMuted
            }
            TelemetryPill(
                text = "${ChartBucketConfluenceHelper.headerLabel(lang)} ${ChartBucketConfluenceHelper.alignedLabel(bucketConfluence, lang)}",
                color = flowCol,
                emphasized = true,
            )
        }
        // Essential Pill 2: Regime (SMC Range Zone)
        if (rangePosition != null) {
            val zoneColor = when (rangePosition.zone) {
                SmcRangeZone.PREMIUM -> VelaColors.BearBright
                SmcRangeZone.DISCOUNT -> VelaColors.BullBright
                SmcRangeZone.EQUILIBRIUM -> VelaColors.WarnAmber
            }
            TelemetryPill(
                text = ChartRangePositionHelper.pillText(rangePosition, lang),
                color = zoneColor,
                emphasized = true,
            )
        }
        // Essential Pill 3: MTF Trend / Divergence
        if (mtfDiv != null) {
            val mtfDivColor = when (mtfDiv.state) {
                MtfDivergenceState.ALIGNED_BULL -> VelaColors.BullBright
                MtfDivergenceState.ALIGNED_BEAR -> VelaColors.BearBright
                MtfDivergenceState.DIVERGENT -> VelaColors.WarnAmber
                MtfDivergenceState.NEUTRAL -> VelaColors.TextSecondary
            }
            TelemetryPill(
                text = ChartMtfDivergenceHelper.pillText(mtfDiv, lang),
                color = mtfDivColor,
                emphasized = mtfDiv.state != MtfDivergenceState.NEUTRAL,
            )
        }
        // 1-tap expandable Details sheet trigger
        if (secondaryCount > 0) {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(5.dp))
                    .background(VelaColors.SurfaceElevated)
                    .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(5.dp))
                    .clickable { showDetailsSheet = true }
                    .padding(horizontal = 6.dp, vertical = 1.5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = detailsChipLabel,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                )
                Icon(
                    imageVector = Icons.Rounded.UnfoldMore,
                    contentDescription = sheetTitle,
                    tint = VelaColors.AccentCyan,
                    modifier = Modifier.size(11.dp),
                )
            }
        }
    }

    if (showDetailsSheet) {
        Dialog(onDismissRequest = { showDetailsSheet = false }) {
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
                            .clickable { showDetailsSheet = false },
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
                                showDetailsSheet = false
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
}

@Composable
private fun TelemetryPill(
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
