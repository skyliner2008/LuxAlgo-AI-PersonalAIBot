package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 1B: Active Chat Conversation (← Back preserves chat, + starts new)
// QuantChatHubView extracted to `ui/quant/QuantChatHubView.kt` (Wave 98 Cycle 556).
// ─────────────────────────────────────────────────────────────────────────────
@Composable
internal fun QuantActiveChatView(
    state: TradingUiState,
    strings: Strings,
    input: String,
    onInputChange: (String) -> Unit,
    listState: LazyListState,
    onSend: (String) -> Unit,
    onToggleReadMessage: (String, String) -> Unit,
    onOpenPersonaSettings: () -> Unit,
    onToggleAutoRead: () -> Unit,
    onTogglePinMessage: (String) -> Unit,
    onTranscriptCopied: () -> Unit,
    onStartVoiceLive: () -> Unit,
    onOpenTpmSheet: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    var searchQuery by remember { mutableStateOf("") }
    var pinnedOnly by remember { mutableStateOf(false) }
    val clipboard = LocalClipboardManager.current
    val filteredMessages = remember(state.chatMessages, searchQuery, state.pinnedChatMessageIds, pinnedOnly) {
        ChatTranscriptHelper.filterMessages(state.chatMessages, searchQuery, state.pinnedChatMessageIds, pinnedOnly)
    }
    val pinnedCount = remember(state.chatMessages, state.pinnedChatMessageIds) {
        state.chatMessages.count { it.id in state.pinnedChatMessageIds }
    }
    Column(modifier = modifier.fillMaxWidth()) {
        PersonaVoiceQuickBar(
            state = state,
            onOpenPersonaSettings = onOpenPersonaSettings,
            onToggleAutoRead = onToggleAutoRead,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 2.dp),
        )
        QuantBudgetMeterStrip(
            state = state,
            onClick = onOpenTpmSheet,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 3.dp),
        )
        if (state.chatMessages.isNotEmpty()) {
            QuantActiveChatToolbar(
                state = state,
                strings = strings,
                filteredMessages = filteredMessages,
                searchQuery = searchQuery,
                onSearchQueryChange = { searchQuery = it },
                pinnedOnly = pinnedOnly,
                onTogglePinnedOnly = { pinnedOnly = !pinnedOnly },
                pinnedCount = pinnedCount,
                onCopyText = clipboard::setText,
                onTranscriptCopied = onTranscriptCopied,
            )
        }
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (state.chatMessages.isEmpty() && !state.chatSending) {
                item {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = strings.quantChatEmptyHint,
                            fontSize = 13.sp,
                            color = VelaColors.TextMuted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            } else if (filteredMessages.isEmpty() && !state.chatSending) {
                item {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = strings.chatNoMatches,
                            fontSize = 12.5.sp,
                            color = VelaColors.TextMuted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
            items(filteredMessages, key = { it.id }) { msg ->
                QuantChatMessageBubble(
                    msg = msg,
                    state = state,
                    strings = strings,
                    isPinned = msg.id in state.pinnedChatMessageIds,
                    onTogglePinMessage = onTogglePinMessage,
                    onToggleReadMessage = onToggleReadMessage,
                )
            }
            if (state.chatSending) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(Color(0xFF102028))
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                            .padding(12.dp),
                    ) {
                        Text(strings.quantThinking, fontSize = 12.sp, color = VelaColors.AccentCyan)
                    }
                }
            }
        }

        // Clean Docked Composer (Zero overlapping mode dropdowns!)
        Box(modifier = Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 8.dp)) {
            CleanChatComposerCard(
                input = input,
                onInputChange = onInputChange,
                strings = strings,
                sending = state.chatSending,
                voiceActive = state.voiceLive.active,
                showVoiceLabel = false,
                onMicClick = onStartVoiceLive,
                onSend = { if (input.isNotBlank()) onSend(input) },
            )
        }
    }
}

// QuantActiveChatToolbar & QuantChatMessageBubble extracted to `ui/quant/QuantChatMessageList.kt`.
// CleanChatComposerCard & Markdown renderer extracted to `ui/quant/QuantChatBubble.kt`.
