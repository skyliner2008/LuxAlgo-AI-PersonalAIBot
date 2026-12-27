package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.screens.*

private val EquityBaselineDash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)
private val EquityLineStroke = Stroke(width = 2.4f, cap = StrokeCap.Round, join = StrokeJoin.Round)

@Composable
fun PortfolioEquitySparklineCard(
    summary: PortfolioEquitySummary,
    lang: AppLang,
) {
    val lineColor = if (summary.deltaUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val statusColor = when (summary.status) {
        PortfolioRecoveryStatus.AT_PEAK -> VelaColors.BullBright
        PortfolioRecoveryStatus.RECOVERING -> VelaColors.WarnAmber
        PortfolioRecoveryStatus.UNDERWATER -> VelaColors.BearBright
        PortfolioRecoveryStatus.NO_TRADES -> VelaColors.TextMuted
    }
    val title = when (lang) {
        AppLang.TH -> "กราฟพอร์ต & ดรอว์ดาวน์"
        AppLang.EN -> "Equity & Drawdown"
        AppLang.ZH -> "净值曲线与回撤"
        AppLang.VI -> "Vốn & Sụt giảm"
        AppLang.ID -> "Ekuitas & Drawdown"
    }
    val eqPath = remember { Path() }
    val ddPath = remember { Path() }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = title,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(5.dp))
                    .background(statusColor.copy(alpha = 0.14f))
                    .padding(horizontal = 5.dp, vertical = 1.dp),
            ) {
                Text(
                    text = PortfolioEquityHelper.statusLabel(summary.status, lang),
                    fontSize = 8.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = statusColor,
                    maxLines = 1,
                )
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp),
            contentAlignment = Alignment.Center,
        ) {
            if (summary.normalizedPoints.size < 2) {
                Text(
                    text = PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.NO_TRADES, lang),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
            } else {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val w = size.width
                    val h = size.height
                    val padX = 3f
                    val eqTop = 4f
                    val eqBottom = h * 0.70f
                    val eqH = (eqBottom - eqTop).coerceAtLeast(1f)
                    val ddTop = h * 0.74f
                    val ddH = (h - ddTop - 2f).coerceAtLeast(1f)
                    val usableW = (w - padX * 2f).coerceAtLeast(1f)
                    val pts = summary.normalizedPoints
                    val dds = summary.drawdownSeries
                    val stepX = usableW / (pts.size - 1).toFloat()

                    // Upper equity sparkline
                    eqPath.reset()
                    var peakIdx = 0
                    var peakNorm = pts[0]
                    for (i in pts.indices) {
                        val x = padX + i * stepX
                        val y = eqTop + eqH * (1f - pts[i])
                        if (i == 0) eqPath.moveTo(x, y) else eqPath.lineTo(x, y)
                        if (pts[i] >= peakNorm) {
                            peakNorm = pts[i]
                            peakIdx = i
                        }
                    }
                    drawPath(
                        path = eqPath,
                        color = lineColor,
                        style = Stroke(width = 2.2f, cap = StrokeCap.Round, join = StrokeJoin.Round),
                    )
                    drawCircle(
                        color = VelaColors.WarnAmber,
                        radius = 3f,
                        center = Offset(padX + peakIdx * stepX, eqTop + eqH * (1f - peakNorm)),
                    )
                    drawCircle(
                        color = lineColor,
                        radius = 3.5f,
                        center = Offset(padX + (pts.size - 1) * stepX, eqTop + eqH * (1f - pts.last())),
                    )

                    // Lower underwater drawdown ribbon
                    if (summary.maxDrawdownUsd > 1e-6 && dds.size >= 2) {
                        ddPath.reset()
                        ddPath.moveTo(padX, ddTop)
                        for (i in dds.indices) {
                            val x = padX + i * stepX
                            val y = ddTop + ddH * dds[i]
                            ddPath.lineTo(x, y)
                        }
                        ddPath.lineTo(padX + (dds.size - 1) * stepX, ddTop)
                        ddPath.close()
                        drawPath(path = ddPath, color = VelaColors.BearBright.copy(alpha = 0.28f))
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Max DD -$${formatPrice(summary.maxDrawdownUsd, 0)} (${formatPrice(summary.maxDrawdownPct, 1)}%)",
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = if (summary.maxDrawdownUsd > 1e-6) VelaColors.BearBright else VelaColors.TextMuted,
            )
            if (summary.recoveryNeededPct > 0.01) {
                val pctStr = formatPrice(summary.recoveryNeededPct, 1)
                val recLabel = when (lang) {
                    AppLang.TH -> "+$pctStr% คืนพีค"
                    AppLang.EN -> "+$pctStr% to peak"
                    AppLang.ZH -> "+$pctStr% 回高"
                    AppLang.VI -> "+$pctStr% về đỉnh"
                    AppLang.ID -> "+$pctStr% ke puncak"
                }
                Text(
                    text = recLabel,
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.WarnAmber,
                )
            } else {
                Text(
                    text = "${summary.tradeCount}T",
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
    }
}

@Composable
fun MiniEquityCurveCard(
    curve: EquityCurveModel,
    title: String,
    emptyLabel: String,
) {
    val lineColor = if (curve.deltaUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val linePath = remember { Path() }
    val fillPath = remember { Path() }
    val fillBrush = remember(lineColor) {
        Brush.verticalGradient(
            listOf(lineColor.copy(alpha = 0.28f), lineColor.copy(alpha = 0.02f)),
        )
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                title,
                fontSize = 10.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                "${formatSignedMoney(curve.deltaUsd)} · ${curve.tradeCount}T",
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = lineColor,
            )
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(84.dp),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val w = size.width
                val h = size.height
                val padX = 4f
                val padY = 8f
                val usableW = (w - padX * 2f).coerceAtLeast(1f)
                val usableH = (h - padY * 2f).coerceAtLeast(1f)

                val rawRange = curve.maxVal - curve.minVal
                val yFor: (Double) -> Float = { v ->
                    if (rawRange <= 1e-6) {
                        h / 2f
                    } else {
                        val norm = ((v - curve.minVal) / rawRange).toFloat().coerceIn(0f, 1f)
                        padY + usableH * (1f - norm)
                    }
                }

                val baseY = yFor(curve.startEquity)
                drawLine(
                    color = Color(0x5594A3B8),
                    start = Offset(padX, baseY),
                    end = Offset(w - padX, baseY),
                    strokeWidth = 1.2f,
                    pathEffect = EquityBaselineDash,
                )

                val pts = curve.points
                if (pts.size >= 2) {
                    val stepX = usableW / (pts.size - 1).toFloat()
                    linePath.reset()
                    fillPath.reset()

                    var peakIdx = 0
                    var peakVal = pts[0]
                    for (i in pts.indices) {
                        val x = padX + i * stepX
                        val y = yFor(pts[i])
                        if (i == 0) {
                            linePath.moveTo(x, y)
                            fillPath.moveTo(x, baseY)
                            fillPath.lineTo(x, y)
                        } else {
                            linePath.lineTo(x, y)
                            fillPath.lineTo(x, y)
                        }
                        if (pts[i] >= peakVal) {
                            peakVal = pts[i]
                            peakIdx = i
                        }
                    }
                    val lastX = padX + (pts.size - 1) * stepX
                    val lastY = yFor(pts.last())
                    fillPath.lineTo(lastX, baseY)
                    fillPath.close()

                    drawPath(path = fillPath, brush = fillBrush)
                    drawPath(path = linePath, color = lineColor, style = EquityLineStroke)

                    if (peakIdx in 1 until pts.lastIndex && peakVal > curve.startEquity) {
                        val px = padX + peakIdx * stepX
                        val py = yFor(peakVal)
                        drawCircle(color = VelaColors.WarnAmber, radius = 3.5f, center = Offset(px, py))
                    }
                    drawCircle(color = lineColor, radius = 4.2f, center = Offset(lastX, lastY))
                }
            }

            if (curve.tradeCount == 0) {
                Text(
                    emptyLabel,
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                "$${formatPrice(curve.startEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
            Text(
                "Peak $${formatPrice(curve.peakEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.WarnAmber.copy(alpha = 0.85f),
            )
            Text(
                "$${formatPrice(curve.endEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = lineColor,
            )
        }
    }
}
