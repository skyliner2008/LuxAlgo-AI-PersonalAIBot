package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.ui.screens.QuantBriefExportHelper

@Composable
internal fun QuantActiveChatToolbar(
    state: TradingUiState,
    strings: Strings,
    filteredMessages: List<ChatMessageItem>,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    pinnedOnly: Boolean,
    onTogglePinnedOnly: () -> Unit,
    pinnedCount: Int,
    onCopyText: (AnnotatedString) -> Unit,
    onTranscriptCopied: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(12.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.TextMuted, modifier = Modifier.size(14.dp))
            Box(modifier = Modifier.weight(1f)) {
                if (searchQuery.isEmpty()) {
                    Text(strings.chatSearchHint, fontSize = 11.5.sp, color = VelaColors.TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                BasicTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    singleLine = true,
                    textStyle = TextStyle(color = VelaColors.TextPrimary, fontSize = 12.sp),
                    cursorBrush = SolidColor(VelaColors.AccentCyan),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (searchQuery.isNotEmpty()) {
                Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(14.dp).clickable { onSearchQueryChange("") })
            }
        }
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(12.dp))
                .background(if (pinnedOnly) Color(0x33F59E0B) else VelaColors.SurfaceCard)
                .border(1.dp, if (pinnedOnly) VelaColors.WarnAmber else VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                .clickable(onClick = onTogglePinnedOnly)
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Icon(
                imageVector = if (pinnedOnly) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                contentDescription = strings.chatPinnedOnly,
                tint = if (pinnedOnly || pinnedCount > 0) VelaColors.WarnAmber else VelaColors.TextSecondary,
                modifier = Modifier.size(14.dp),
            )
            if (pinnedCount > 0) {
                Text("$pinnedCount", fontSize = 10.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.WarnAmber)
            }
        }
        Box(
            modifier = Modifier
                .size(30.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                .clickable {
                    val brief = QuantBriefExportHelper.formatMarkdownBrief(
                        messages = filteredMessages,
                        symbol = state.activeDisplaySymbol,
                        timeframe = state.activeTimeframe,
                        price = state.activePrice,
                        equity = state.equity,
                        openPositionsCount = state.positions.size,
                        riskHud = state.riskHud,
                        killSwitchOn = state.killSwitchOn,
                        agentName = state.aiPersona.agentName,
                        pinnedIds = state.pinnedChatMessageIds,
                        lang = state.lang,
                    )
                    onCopyText(AnnotatedString(brief))
                    onTranscriptCopied()
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.ContentCopy, contentDescription = strings.journalCopyLedger, tint = VelaColors.TextSecondary, modifier = Modifier.size(14.dp))
        }
        Box(
            modifier = Modifier
                .size(30.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                .clickable {
                    val export = ChatTranscriptHelper.formatTranscriptExport(
                        messages = filteredMessages,
                        agentName = state.aiPersona.agentName,
                        pinnedIds = state.pinnedChatMessageIds,
                        symbol = state.activeDisplaySymbol,
                    )
                    val shared = PlatformShare.shareText("Quant Chat (${state.activeDisplaySymbol})", export)
                    if (!shared) {
                        onCopyText(AnnotatedString(export))
                        onTranscriptCopied()
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.Share, contentDescription = strings.journalShareLedger, tint = VelaColors.AccentCyan, modifier = Modifier.size(14.dp))
        }
    }
}

@Composable
internal fun QuantChatMessageBubble(
    msg: ChatMessageItem,
    state: TradingUiState,
    strings: Strings,
    isPinned: Boolean,
    onTogglePinMessage: (String) -> Unit,
    onToggleReadMessage: (String, String) -> Unit,
) {
    val isUser = msg.role == "user"
    Box(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = if (isUser) Alignment.CenterEnd else Alignment.CenterStart,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth(if (isUser) 0.84f else 0.96f)
                .clip(RoundedCornerShape(16.dp))
                .background(if (isUser) Color(0xFF142A2E) else VelaColors.SurfaceCard)
                .border(
                    1.dp,
                    when {
                        isPinned -> VelaColors.WarnAmber.copy(alpha = 0.7f)
                        isUser -> VelaColors.AccentCyan.copy(alpha = 0.35f)
                        else -> VelaColors.BorderSubtle
                    },
                    RoundedCornerShape(16.dp),
                )
                .padding(12.dp),
        ) {
            if (!isUser) {
                val isSpeakingThis = state.speakingMessageId == msg.id
                val isLoadingThis = isSpeakingThis && state.speakingMessageLoading
                val speakerAccent = when {
                    isLoadingThis -> Color(0xFFF59E0B)
                    isSpeakingThis -> VelaColors.BearBright
                    else -> VelaColors.AccentCyan
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (!msg.modelUsed.isNullOrBlank()) {
                            "${state.aiPersona.agentName} · ${msg.modelUsed}"
                        } else {
                            state.aiPersona.agentName
                        },
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.AccentCyan,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(6.dp))
                    Icon(
                        imageVector = if (isPinned) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = if (isPinned) strings.chatUnpinMsg else strings.chatPinMsg,
                        tint = if (isPinned) VelaColors.WarnAmber else VelaColors.TextMuted,
                        modifier = Modifier.size(16.dp).clickable { onTogglePinMessage(msg.id) },
                    )
                    Spacer(Modifier.width(6.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(
                                if (isSpeakingThis) speakerAccent.copy(alpha = 0.18f)
                                else VelaColors.SurfaceElevated,
                            )
                            .border(
                                1.dp,
                                if (isSpeakingThis) speakerAccent else VelaColors.AccentCyan.copy(alpha = 0.4f),
                                RoundedCornerShape(10.dp),
                            )
                            .clickable { onToggleReadMessage(msg.id, msg.content) }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    ) {
                        Icon(
                            imageVector = if (isSpeakingThis) Icons.Rounded.Stop else Icons.AutoMirrored.Rounded.VolumeUp,
                            contentDescription = if (isSpeakingThis) "Stop Reading" else "Read Summary Aloud",
                            tint = speakerAccent,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = when {
                                isLoadingThis -> strings.quantLoadingAudio
                                isSpeakingThis -> strings.quantStopReading
                                else -> strings.quantListenSummary
                            },
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = speakerAccent,
                            maxLines = 1,
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
            }
            if (isUser) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top,
                ) {
                    Text(
                        text = msg.content,
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(6.dp))
                    Icon(
                        imageVector = if (isPinned) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = if (isPinned) strings.chatUnpinMsg else strings.chatPinMsg,
                        tint = if (isPinned) VelaColors.WarnAmber else VelaColors.TextMuted,
                        modifier = Modifier.size(15.dp).clickable { onTogglePinMessage(msg.id) },
                    )
                }
            } else {
                val formatted = remember(msg.content) { buildMarkdownAnnotatedString(msg.content) }
                Text(
                    text = formatted,
                    fontSize = 13.5.sp,
                    lineHeight = 20.sp,
                    color = VelaColors.TextPrimary,
                )
            }
        }
    }
}
