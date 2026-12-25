package com.personalaibot.trading.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.theme.VelaColors

/** Circular vector asset badges matching the Vela mobile watchlist aesthetic. */
@Composable
fun AssetEmblem(
    symbol: String,
    assetClass: String = "",
    size: Dp = 38.dp,
) {
    val clean = symbol.uppercase().substringAfter(":")
    when {
        clean.contains("XAU") -> {
            // Gold Bullion badge (Screenshot 1 XAUUSD)
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(Color(0xFFF5B700)),
                contentAlignment = Alignment.Center,
            ) {
                Canvas(modifier = Modifier.size(size * 0.62f)) {
                    val w = this.size.width
                    val h = this.size.height
                    // Top gold bar
                    drawRoundRect(
                        color = Color(0xFFFFF4CC),
                        topLeft = Offset(w * 0.30f, h * 0.22f),
                        size = Size(w * 0.40f, h * 0.24f),
                        cornerRadius = CornerRadius(3f, 3f),
                    )
                    // Bottom left gold bar
                    drawRoundRect(
                        color = Color(0xFFFFF4CC),
                        topLeft = Offset(w * 0.08f, h * 0.54f),
                        size = Size(w * 0.40f, h * 0.24f),
                        cornerRadius = CornerRadius(3f, 3f),
                    )
                    // Bottom right gold bar
                    drawRoundRect(
                        color = Color(0xFFFFF4CC),
                        topLeft = Offset(w * 0.52f, h * 0.54f),
                        size = Size(w * 0.40f, h * 0.24f),
                        cornerRadius = CornerRadius(3f, 3f),
                    )
                }
            }
        }
        clean.startsWith("BTC") -> {
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(Color(0xFFF7931A)),
                contentAlignment = Alignment.Center,
            ) {
                Text("₿", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = (size.value * 0.48f).sp)
            }
        }
        clean.startsWith("ETH") -> {
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(Color(0xFF627EEA)),
                contentAlignment = Alignment.Center,
            ) {
                Text("Ξ", color = Color.White, fontWeight = FontWeight.Bold, fontSize = (size.value * 0.48f).sp)
            }
        }
        clean.startsWith("SOL") -> {
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(Color(0xFF14F195)),
                contentAlignment = Alignment.Center,
            ) {
                Text("S", color = Color(0xFF0A1412), fontWeight = FontWeight.ExtraBold, fontSize = (size.value * 0.44f).sp)
            }
        }
        clean == "EURUSD" || clean == "GBPUSD" || clean == "USDJPY" || clean == "AUDUSD" || clean == "USDCAD" || assetClass == "forex" -> {
            val (leftColor, rightColor, accent) = when (clean) {
                "EURUSD" -> Triple(Color(0xFF0052B4), Color(0xFFD80027), Color(0xFFFFDA44))
                "GBPUSD" -> Triple(Color(0xFF00247D), Color(0xFFCF142B), Color.White)
                "USDJPY" -> Triple(Color(0xFF0052B4), Color(0xFFF5F5F5), Color(0xFFBC002D))
                "AUDUSD" -> Triple(Color(0xFF00247D), Color(0xFFD80027), Color.White)
                "USDCAD" -> Triple(Color(0xFF0052B4), Color(0xFFD80027), Color.White)
                else -> Triple(Color(0xFF1D4ED8), Color(0xFF0F766E), Color.White)
            }
            Box(modifier = Modifier.size(size).clip(CircleShape)) {
                Canvas(modifier = Modifier.size(size)) {
                    val w = this.size.width
                    val h = this.size.height
                    drawRect(color = leftColor, size = Size(w * 0.5f, h))
                    drawRect(color = rightColor, topLeft = Offset(w * 0.5f, 0f), size = Size(w * 0.5f, h))
                    // Subtle stripe motif
                    for (i in 1..3) {
                        val y = h * (i * 0.22f)
                        drawRect(
                            color = Color.White.copy(alpha = 0.85f),
                            topLeft = Offset(w * 0.5f, y),
                            size = Size(w * 0.5f, h * 0.08f),
                        )
                    }
                    // Accent dot/crest
                    drawCircle(
                        color = accent,
                        radius = w * 0.14f,
                        center = Offset(w * 0.26f, h * 0.5f),
                    )
                }
            }
        }
        symbol.startsWith("SET:") -> {
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(Color(0xFF1C2E4A)),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    clean.take(3),
                    color = VelaColors.AccentCyan,
                    fontWeight = FontWeight.Bold,
                    fontSize = (size.value * 0.28f).sp,
                )
            }
        }
        else -> {
            val bg = when (clean.take(1)) {
                "N" -> Color(0xFF1A3A24)
                "A" -> Color(0xFF262A34)
                "T" -> Color(0xFF3A1A20)
                else -> Color(0xFF1C2433)
            }
            Box(
                modifier = Modifier.size(size).clip(CircleShape).background(bg),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    clean.take(2),
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = (size.value * 0.34f).sp,
                )
            }
        }
    }
}

/** Sharp geometric Vela-inspired V-mark emblem for Chart watermark & Quant Hero. */
@Composable
fun PersonalBotEmblem(modifier: Modifier = Modifier, color: Color = Color.White) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val vPath = Path().apply {
            moveTo(w * 0.08f, h * 0.10f)
            lineTo(w * 0.30f, h * 0.10f)
            lineTo(w * 0.50f, h * 0.64f)
            lineTo(w * 0.70f, h * 0.10f)
            lineTo(w * 0.92f, h * 0.10f)
            lineTo(w * 0.57f, h * 0.92f)
            lineTo(w * 0.43f, h * 0.92f)
            close()
        }
        drawPath(vPath, color = color)

        // Small cyan AI diamond spark inside top notch
        val spark = Path().apply {
            moveTo(w * 0.50f, h * 0.05f)
            lineTo(w * 0.58f, h * 0.20f)
            lineTo(w * 0.50f, h * 0.35f)
            lineTo(w * 0.42f, h * 0.20f)
            close()
        }
        drawPath(spark, color = VelaColors.AccentCyan)
    }
}
