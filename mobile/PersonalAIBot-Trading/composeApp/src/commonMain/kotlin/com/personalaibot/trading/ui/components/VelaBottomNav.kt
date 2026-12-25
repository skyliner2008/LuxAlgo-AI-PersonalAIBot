package com.personalaibot.trading.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.FormatListBulleted
import androidx.compose.material.icons.outlined.CandlestickChart
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material3.Icon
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.BottomTab
import com.personalaibot.trading.theme.VelaColors

/**
 * Floating OLED glass pill Bottom Navigation matching the Vela mobile screenshots:
 * 5 tabs: เฝ้าดู (Watchlist) | กราฟ (Chart) | Quant (glowing cyan sparkles) | การแจ้งเตือน (Alerts) | เมนู (Menu)
 */
@Composable
fun VelaFloatingBottomNav(
    activeTab: BottomTab,
    strings: Strings,
    alertBadgeCount: Int,
    onSelect: (BottomTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 14.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(66.dp)
                .clip(RoundedCornerShape(33.dp))
                .background(
                    Brush.verticalGradient(
                        listOf(Color(0xFF171B22), Color(0xFF111419)),
                    ),
                )
                .border(1.dp, Color(0xFF262C38), RoundedCornerShape(33.dp))
                .padding(horizontal = 6.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            NavPillItem(
                label = strings.navWatchlist,
                selected = activeTab == BottomTab.WATCHLIST,
                modifier = Modifier.weight(1f),
                onClick = { onSelect(BottomTab.WATCHLIST) },
            ) { tint ->
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.FormatListBulleted,
                    contentDescription = strings.navWatchlist,
                    tint = tint,
                    modifier = Modifier.size(21.dp),
                )
            }

            NavPillItem(
                label = strings.navChart,
                selected = activeTab == BottomTab.CHART,
                modifier = Modifier.weight(1f),
                onClick = { onSelect(BottomTab.CHART) },
            ) { tint ->
                Icon(
                    imageVector = Icons.Outlined.CandlestickChart,
                    contentDescription = strings.navChart,
                    tint = tint,
                    modifier = Modifier.size(21.dp),
                )
            }

            NavPillItem(
                label = strings.navQuant,
                selected = activeTab == BottomTab.QUANT,
                modifier = Modifier.weight(1f),
                onClick = { onSelect(BottomTab.QUANT) },
            ) { _ ->
                QuantSparkleIcon(
                    glowing = activeTab == BottomTab.QUANT,
                    modifier = Modifier.size(22.dp),
                )
            }

            NavPillItem(
                label = strings.navAlerts,
                selected = activeTab == BottomTab.ALERTS,
                badgeCount = alertBadgeCount,
                modifier = Modifier.weight(1f),
                onClick = { onSelect(BottomTab.ALERTS) },
            ) { tint ->
                Icon(
                    imageVector = if (activeTab == BottomTab.ALERTS) Icons.Rounded.Notifications else Icons.Outlined.Notifications,
                    contentDescription = strings.navAlerts,
                    tint = if (activeTab == BottomTab.ALERTS) Color(0xFFE2EEFF) else tint,
                    modifier = Modifier.size(21.dp),
                )
            }

            NavPillItem(
                label = strings.navMenu,
                selected = activeTab == BottomTab.MENU,
                modifier = Modifier.weight(1f),
                onClick = { onSelect(BottomTab.MENU) },
            ) { tint ->
                Icon(
                    imageVector = Icons.Outlined.Menu,
                    contentDescription = strings.navMenu,
                    tint = tint,
                    modifier = Modifier.size(21.dp),
                )
            }
        }
    }
}

@Composable
private fun NavPillItem(
    label: String,
    selected: Boolean,
    badgeCount: Int = 0,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
    icon: @Composable (Color) -> Unit,
) {
    val tint = if (selected) VelaColors.TextPrimary else VelaColors.TextSecondary
    Box(
        modifier = modifier
            .height(58.dp)
            .clip(RoundedCornerShape(29.dp))
            .background(if (selected) VelaColors.ActiveNavPill else Color.Transparent)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Box(contentAlignment = Alignment.TopEnd) {
                icon(tint)
                if (badgeCount > 0) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(VelaColors.AccentCyan),
                    )
                }
            }
            Spacer(Modifier.height(2.dp))
            Text(
                text = label,
                fontSize = 9.5.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                color = tint,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 2.dp),
            )
        }
    }
}

/** Signature glowing cyan 4-point twin-sparkle icon for the Quant AI tab. */
@Composable
fun QuantSparkleIcon(glowing: Boolean, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val mainColor = if (glowing) Color(0xFF4BF3F8) else VelaColors.AccentCyan

        if (glowing) {
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(Color(0x552AD1D6), Color.Transparent),
                    center = Offset(w * 0.45f, h * 0.55f),
                    radius = w * 0.6f,
                ),
                radius = w * 0.6f,
                center = Offset(w * 0.45f, h * 0.55f),
            )
        }

        // Large 4-point star
        val cx = w * 0.44f
        val cy = h * 0.54f
        val r = w * 0.34f
        val inner = r * 0.28f
        val p1 = Path().apply {
            moveTo(cx, cy - r)
            quadraticTo(cx + inner, cy - inner, cx + r, cy)
            quadraticTo(cx + inner, cy + inner, cx, cy + r)
            quadraticTo(cx - inner, cy + inner, cx - r, cy)
            quadraticTo(cx - inner, cy - inner, cx, cy - r)
            close()
        }
        drawPath(p1, color = mainColor)

        // Small upper-right star
        val sx = w * 0.78f
        val sy = h * 0.24f
        val sr = w * 0.16f
        val si = sr * 0.3f
        val p2 = Path().apply {
            moveTo(sx, sy - sr)
            quadraticTo(sx + si, sy - si, sx + sr, sy)
            quadraticTo(sx + si, sy + si, sx, sy + sr)
            quadraticTo(sx - si, sy + si, sx - sr, sy)
            quadraticTo(sx - si, sy - si, sx, sy - sr)
            close()
        }
        drawPath(p2, color = Color(0xFF8AF7FA))
    }
}
