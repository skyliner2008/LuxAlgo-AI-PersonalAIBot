package com.personalaibot.trading.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.roundToLong

object VelaColors {
    val ObsidianBg = Color(0xFF0D0F12)
    val ChartBg = Color(0xFF0B0D11)
    val SurfaceCard = Color(0xFF14171D)
    val SurfaceElevated = Color(0xFF1A1E26)
    val SurfacePill = Color(0xFF1E222B)
    val ActiveNavPill = Color(0xFF232833)
    val BorderSubtle = Color(0xFF232832)
    val BorderStrong = Color(0xFF2F3644)

    val AccentCyan = Color(0xFF2AD1D6)
    val AccentSky = Color(0xFF38BDF8)
    val BullGreen = Color(0xFF17A589)
    val BullBright = Color(0xFF2DD4BF)
    val BullPillBg = Color(0xFF0F2B25)
    val BullPriceTag = Color(0xFF129A7D)
    val BearRed = Color(0xFFE05252)
    val BearBright = Color(0xFFF87171)
    val BearPillBg = Color(0xFF2D151B)
    val WarnAmber = Color(0xFFF59E0B)
    val Gold = Color(0xFFEAB308)

    val TextPrimary = Color(0xFFF4F6FA)
    val TextSecondary = Color(0xFF8E98A8)
    val TextMuted = Color(0xFF5D6676)

    val LibraryGlowBrush = Brush.linearGradient(
        colors = listOf(Color(0xFF2AD1D6), Color(0xFF1E6E8C), Color(0xFF2AD1D6)),
    )

    val ComposerGlowBrush = Brush.horizontalGradient(
        colors = listOf(Color(0xFF232832), Color(0xFF2AD1D6), Color(0xFF232832)),
    )
}

private val VelaDarkScheme = darkColorScheme(
    primary = VelaColors.AccentCyan,
    onPrimary = Color(0xFF051316),
    secondary = VelaColors.BullGreen,
    onSecondary = Color(0xFF041411),
    background = VelaColors.ObsidianBg,
    onBackground = VelaColors.TextPrimary,
    surface = VelaColors.SurfaceCard,
    onSurface = VelaColors.TextPrimary,
    surfaceVariant = VelaColors.SurfaceElevated,
    onSurfaceVariant = VelaColors.TextSecondary,
    error = VelaColors.BearRed,
    onError = Color.White,
    outline = VelaColors.BorderSubtle,
)

private val VelaTypography = Typography(
    headlineLarge = TextStyle(
        fontSize = 30.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-0.5).sp,
        color = VelaColors.TextPrimary,
    ),
    headlineMedium = TextStyle(
        fontSize = 24.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-0.3).sp,
        color = VelaColors.TextPrimary,
    ),
    titleLarge = TextStyle(
        fontSize = 20.sp,
        fontWeight = FontWeight.Bold,
        color = VelaColors.TextPrimary,
    ),
    titleMedium = TextStyle(
        fontSize = 16.sp,
        fontWeight = FontWeight.SemiBold,
        color = VelaColors.TextPrimary,
    ),
    bodyLarge = TextStyle(
        fontSize = 15.sp,
        fontWeight = FontWeight.Normal,
        color = VelaColors.TextPrimary,
    ),
    bodyMedium = TextStyle(
        fontSize = 13.sp,
        fontWeight = FontWeight.Normal,
        color = VelaColors.TextSecondary,
    ),
    labelMedium = TextStyle(
        fontSize = 12.sp,
        fontWeight = FontWeight.Medium,
        fontFamily = FontFamily.SansSerif,
        color = VelaColors.TextSecondary,
    ),
    labelSmall = TextStyle(
        fontSize = 10.sp,
        fontWeight = FontWeight.Medium,
        color = VelaColors.TextMuted,
    ),
)

@Composable
fun PersonalAIBotTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = VelaDarkScheme,
        typography = VelaTypography,
        content = content,
    )
}

/** Pure Kotlin Multiplatform price formatter (works identically on Android & iOS). */
fun formatPrice(value: Double, decimals: Int = -1): String {
    val d = if (decimals >= 0) decimals else when {
        abs(value) >= 1000.0 -> 2
        abs(value) >= 50.0 -> 2
        abs(value) >= 5.0 -> 3
        else -> 5
    }
    val factor = 10.0.pow(d)
    val scaled = (abs(value) * factor).roundToLong()
    val whole = scaled / factor.toLong()
    val frac = scaled % factor.toLong()

    val wholeStr = whole.toString().reversed().chunked(3).joinToString(",").reversed()
    val sign = if (value < 0) "-" else ""
    if (d == 0) return "$sign$wholeStr"
    val fracStr = frac.toString().padStart(d, '0')
    return "$sign$wholeStr.$fracStr"
}

fun formatPercent(value: Double): String {
    val absVal = abs(value)
    val scaled = (absVal * 100.0).roundToLong()
    val whole = scaled / 100
    val frac = (scaled % 100).toString().padStart(2, '0')
    return "$whole.$frac%"
}

fun formatSignedMoney(value: Double): String {
    val prefix = if (value >= 0) "+" else "-"
    return "$prefix$${formatPrice(abs(value), 2)}"
}
