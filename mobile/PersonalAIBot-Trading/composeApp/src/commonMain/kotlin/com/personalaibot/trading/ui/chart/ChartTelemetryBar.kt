package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.UnfoldMore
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.ChartAlertClusterHelper
import com.personalaibot.trading.ui.screens.ChartBodyMomentumHelper
import com.personalaibot.trading.ui.screens.ChartBreakoutProxHelper
import com.personalaibot.trading.ui.screens.ChartBucketConfluenceHelper
import com.personalaibot.trading.ui.screens.ChartCandlePatternHelper
import com.personalaibot.trading.ui.screens.ChartCloseLocationHelper
import com.personalaibot.trading.ui.screens.ChartEmaStretchHelper
import com.personalaibot.trading.ui.screens.ChartGapImpulseHelper
import com.personalaibot.trading.ui.screens.ChartHistoryDepthHelper
import com.personalaibot.trading.ui.screens.ChartMtfDivergenceHelper
import com.personalaibot.trading.ui.screens.ChartPsychLevelHelper
import com.personalaibot.trading.ui.screens.ChartRangePositionHelper
import com.personalaibot.trading.ui.screens.ChartSqueezeHelper
import com.personalaibot.trading.ui.screens.ChartVolumeSpikeHelper
import com.personalaibot.trading.ui.screens.ChartWickPressureHelper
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
        ChartTelemetryDetailsDialog(
            sheetTitle = sheetTitle,
            flowSectionTitle = flowSectionTitle,
            signalsSectionTitle = signalsSectionTitle,
            lang = lang,
            bucketConfluence = bucketConfluence,
            alertCluster = alertCluster,
            psychLevel = psychLevel,
            candlePattern = candlePattern,
            squeezeEval = squeezeEval,
            breakoutProx = breakoutProx,
            volumeSpike = volumeSpike,
            historyDepth = historyDepth,
            emaStretch = emaStretch,
            wickPressure = wickPressure,
            gapImpulse = gapImpulse,
            bodyMomentum = bodyMomentum,
            closeLocation = closeLocation,
            onOpenQuickAlert = onOpenQuickAlert,
            onDismiss = { showDetailsSheet = false },
        )
    }
}
