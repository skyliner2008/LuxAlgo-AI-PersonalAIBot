package com.personalaibot.trading.ui.watchlist

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.ui.screens.*

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun WatchlistAssetRow(
    item: WatchlistItem,
    strings: Strings,
    lang: AppLang,
    note: WatchlistSymbolNote? = null,
    nowUtcMs: Long,
    maxAbsMove: Double,
    rangeMetrics: WatchlistRangeMetrics? = null,
    editMode: Boolean,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    removeLabel: String,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
    onEditNote: () -> Unit = {},
    onTogglePin: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onDelete: () -> Unit,
) {
    val isUp = item.changePct >= 0.0
    val arrow = if (isUp) "▲" else "▼"
    val pillBg = if (isUp) VelaColors.BullPillBg else VelaColors.BearPillBg
    val pillFg = if (isUp) VelaColors.BullBright else VelaColors.BearBright
    val session = remember(item.symbol, item.exchange, item.assetClass, item.feedMode, nowUtcMs / 60_000L) {
        WatchlistSessionHelper.resolveSession(item, nowUtcMs)
    }
    val sColor = sessionColor(session)
    val spreadText = remember(item.bid, item.ask, strings.wlSpreadLabel) {
        WatchlistSessionHelper.formatSpread(item.bid, item.ask, strings.wlSpreadLabel)
    }
    val momentumBar = remember(item.changePct, item.bid, item.ask, item.assetClass, maxAbsMove) {
        WatchlistFilterHelper.computeMomentumBar(item, maxAbsMove)
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .combinedClickable(onClick = onClick, onLongClick = onLongClick)
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.weight(1f),
        ) {
            AssetEmblem(symbol = item.symbol, assetClass = item.assetClass, size = 40.dp)
            Spacer(Modifier.width(13.dp))
            Column {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = item.displayTitle,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (item.pinned) {
                        Icon(
                            imageVector = Icons.Rounded.Star,
                            contentDescription = strings.wlPin,
                            tint = VelaColors.WarnAmber,
                            modifier = Modifier.size(13.dp),
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(sColor.copy(alpha = 0.14f))
                            .border(0.6.dp, sColor.copy(alpha = 0.35f), RoundedCornerShape(5.dp))
                            .padding(horizontal = 5.dp, vertical = 1.5.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(4.5.dp)
                                .clip(CircleShape)
                                .background(sColor),
                        )
                        Text(
                            text = sessionLabel(session, strings),
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold,
                            color = sColor,
                            maxLines = 1,
                        )
                    }
                }
                Spacer(Modifier.height(2.dp))
                Text(
                    text = item.subtitle,
                    fontSize = 13.sp,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (note != null && (note.tags.isNotEmpty() || note.note.isNotBlank())) {
                    Spacer(Modifier.height(3.dp))
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        note.tags.take(2).forEach { tag ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                                    .border(0.6.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(4.dp))
                                    .clickable(onClick = onEditNote)
                                    .padding(horizontal = 4.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = "#$tag",
                                    fontSize = 8.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.AccentCyan,
                                    maxLines = 1,
                                )
                            }
                        }
                        WatchlistNotesHelper.noteSnippet(note, 18)?.let { snippet ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(VelaColors.WarnAmber.copy(alpha = 0.12f))
                                    .border(0.6.dp, VelaColors.WarnAmber.copy(alpha = 0.35f), RoundedCornerShape(4.dp))
                                    .clickable(onClick = onEditNote)
                                    .padding(horizontal = 4.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = snippet,
                                    fontSize = 8.5.sp,
                                    color = VelaColors.WarnAmber,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .width(72.dp)
                            .height(3.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(Color(0xFF1A2230)),
                    ) {
                        if (momentumBar.fillFraction > 0f) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(momentumBar.fillFraction)
                                    .height(3.dp)
                                    .clip(RoundedCornerShape(2.dp))
                                    .background(
                                        if (momentumBar.isBullish) VelaColors.BullBright else VelaColors.BearBright,
                                    ),
                            )
                        }
                    }
                    if (momentumBar.tightness != SpreadTightness.UNKNOWN) {
                        val dotColor = when (momentumBar.tightness) {
                            SpreadTightness.TIGHT -> VelaColors.BullBright
                            SpreadTightness.NORMAL -> VelaColors.WarnAmber
                            SpreadTightness.WIDE -> VelaColors.BearBright
                            SpreadTightness.UNKNOWN -> Color.Transparent
                        }
                        Box(
                            modifier = Modifier
                                .size(5.dp)
                                .clip(CircleShape)
                                .background(dotColor),
                        )
                    }
                    if (rangeMetrics != null) {
                        val rsColor = when (rangeMetrics.tier) {
                            RelativeStrengthTier.LEADER -> VelaColors.BullBright
                            RelativeStrengthTier.LAGGARD -> VelaColors.BearBright
                            RelativeStrengthTier.NEUTRAL -> VelaColors.TextMuted
                        }
                        Box(
                            modifier = Modifier
                                .width(36.dp)
                                .height(6.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(2.dp)
                                    .clip(RoundedCornerShape(1.dp))
                                    .background(Color(0xFF232C3C)),
                            )
                            Box(
                                modifier = Modifier
                                    .padding(start = (31f * rangeMetrics.rangePosition.coerceIn(0f, 1f)).dp)
                                    .size(5.dp)
                                    .clip(CircleShape)
                                    .background(rsColor),
                            )
                        }
                        Text(
                            text = "RS ${rangeMetrics.percentile}",
                            fontSize = 8.5.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = rsColor,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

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
}
