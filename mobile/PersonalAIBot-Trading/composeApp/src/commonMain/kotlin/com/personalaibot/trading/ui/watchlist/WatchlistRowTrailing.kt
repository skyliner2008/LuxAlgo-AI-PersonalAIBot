package com.personalaibot.trading.ui.watchlist

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.*

@Composable
internal fun WatchlistRowTrailing(
    item: WatchlistItem,
    strings: Strings,
    lang: AppLang,
    spreadText: String?,
    arrow: String,
    pillBg: Color,
    pillFg: Color,
    editMode: Boolean,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    removeLabel: String,
    onEditNote: () -> Unit,
    onTogglePin: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onDelete: () -> Unit,
) {
    if (editMode) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(28.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = 0.15f))
                    .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
                    .clickable(onClick = onEditNote),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Edit,
                    contentDescription = WatchlistNotesHelper.editNoteCd(lang),
                    tint = VelaColors.AccentCyan,
                    modifier = Modifier.size(14.dp),
                )
            }
            Box(
                modifier = Modifier
                    .size(28.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (item.pinned) VelaColors.WarnAmber.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                    .border(
                        0.8.dp,
                        if (item.pinned) VelaColors.WarnAmber.copy(alpha = 0.6f) else VelaColors.BorderSubtle,
                        RoundedCornerShape(8.dp),
                    )
                    .clickable(onClick = onTogglePin),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (item.pinned) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                    contentDescription = if (item.pinned) strings.wlUnpin else strings.wlPin,
                    tint = if (item.pinned) VelaColors.WarnAmber else VelaColors.TextSecondary,
                    modifier = Modifier.size(16.dp),
                )
            }
            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.SurfaceElevated)
                    .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                    .clickable(enabled = canMoveUp, onClick = onMoveUp),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.KeyboardArrowUp,
                    contentDescription = strings.wlMoveUp,
                    tint = if (canMoveUp) VelaColors.TextPrimary else VelaColors.TextMuted.copy(alpha = 0.35f),
                    modifier = Modifier.size(18.dp),
                )
            }
            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.SurfaceElevated)
                    .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                    .clickable(enabled = canMoveDown, onClick = onMoveDown),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.KeyboardArrowDown,
                    contentDescription = strings.wlMoveDown,
                    tint = if (canMoveDown) VelaColors.TextPrimary else VelaColors.TextMuted.copy(alpha = 0.35f),
                    modifier = Modifier.size(18.dp),
                )
            }
            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.BearPillBg)
                    .border(0.8.dp, VelaColors.BearRed.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                    .clickable(onClick = onDelete),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.DeleteOutline,
                    contentDescription = removeLabel,
                    tint = VelaColors.BearBright,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
    } else {
        Column(horizontalAlignment = Alignment.End) {
            val priceHighlight = if (item.changePct > 0.05 || item.displayTitle == "XAUUSD") {
                Color(0xFF102822)
            } else {
                Color.Transparent
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(priceHighlight)
                    .padding(horizontal = 6.dp, vertical = 1.dp),
            ) {
                Text(
                    text = formatPrice(item.price, item.decimals),
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextPrimary,
                )
            }
            Spacer(Modifier.height(4.dp))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                if (spreadText != null) {
                    val isWide = WatchlistSpreadAuditHelper.isWideSpread(item)
                    val costRatio = remember(item.bid, item.ask, item.changePct) {
                        WatchlistCostRatioHelper.evaluate(item)
                    }
                    if (isWide) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(VelaColors.BearPillBg)
                                .padding(horizontal = 4.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = WatchlistSpreadAuditHelper.wideBadgeLabel(lang),
                                fontSize = 8.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BearBright,
                                maxLines = 1,
                            )
                        }
                    }
                    if (costRatio != null && costRatio.tier != WatchlistCostRatioTier.EFFICIENT) {
                        val fricColor = if (costRatio.tier == WatchlistCostRatioTier.HIGH_FRICTION) VelaColors.BearBright else VelaColors.WarnAmber
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(fricColor.copy(alpha = 0.14f))
                                .padding(horizontal = 4.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = WatchlistCostRatioHelper.badgeText(costRatio, lang),
                                fontSize = 8.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = fricColor,
                                maxLines = 1,
                            )
                        }
                    }
                    Text(
                        text = spreadText,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = if (isWide) VelaColors.BearBright else VelaColors.TextMuted,
                    )
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(pillBg)
                        .padding(horizontal = 8.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "$arrow ${formatPercent(item.changePct)}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = pillFg,
                    )
                }
            }
        }
    }
}
