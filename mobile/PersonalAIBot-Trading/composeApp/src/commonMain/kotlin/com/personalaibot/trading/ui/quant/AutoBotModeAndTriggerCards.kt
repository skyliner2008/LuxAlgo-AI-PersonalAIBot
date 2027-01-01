package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice

/**
 * Autonomy mode selector card and instant-trigger action row extracted from
 * `AutoBotControlSection.kt` (Wave 153, Cycle 831) — zero caller edits, zero UI/i18n drift.
 */
@Composable
internal fun AutoBotModeCard(
    state: TradingUiState,
    strings: Strings,
    modeDesc: String,
    onSelectAutonomy: (String) -> Unit,
    onToggleAutoBotLoop: (Boolean) -> Unit,
) {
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
                text = strings.botModeTitle,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
            )
            Text(
                text = if (state.killSwitchOn) "KILL SWITCH ON" else "Risk Gate $${formatPrice(state.riskHud.dailyHeadroom, 0)}",
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace,
                color = if (state.killSwitchOn) VelaColors.BearBright else VelaColors.BullBright,
            )
        }

        val modes = listOf(
            Triple("co-pilot", "Co-Pilot", strings.botCoPilotSub),
            Triple("full-auto", "Full-Auto", strings.botFullAutoSub),
            Triple("paused", strings.botPausedLabel, strings.botPausedSub),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            modes.forEach { (id, label, sub) ->
                val selected = state.autonomyMode == id
                val accent = when (id) {
                    "full-auto" -> VelaColors.BullBright
                    "paused" -> VelaColors.BearBright
                    else -> VelaColors.AccentCyan
                }
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (selected) accent.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                        .border(
                            1.dp,
                            if (selected) accent else VelaColors.BorderSubtle,
                            RoundedCornerShape(12.dp),
                        )
                        .clickable { onSelectAutonomy(id) }
                        .padding(horizontal = 6.dp, vertical = 9.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = label,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (selected) accent else VelaColors.TextPrimary,
                        maxLines = 1,
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = sub,
                        fontSize = 9.5.sp,
                        color = if (selected) accent.copy(alpha = 0.85f) else VelaColors.TextMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        Text(
            text = modeDesc,
            fontSize = 11.5.sp,
            lineHeight = 16.sp,
            color = VelaColors.TextSecondary,
        )

        HorizontalDivider(color = VelaColors.BorderSubtle)

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = strings.botAutoScanTitle,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextPrimary,
                )
                Text(
                    text = if (state.autoBotRunning) strings.botAutoScanOn else strings.botAutoScanOff,
                    fontSize = 10.5.sp,
                    color = if (state.autoBotRunning) VelaColors.BullBright else VelaColors.TextMuted,
                )
            }
            Switch(
                checked = state.autoBotRunning,
                onCheckedChange = onToggleAutoBotLoop,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = Color(0xFF041416),
                    checkedTrackColor = VelaColors.BullBright,
                    uncheckedThumbColor = VelaColors.TextSecondary,
                    uncheckedTrackColor = VelaColors.SurfaceElevated,
                ),
            )
        }
    }
}

@Composable
internal fun AutoBotTriggerButtonsRow(
    cycleRunning: Boolean,
    pulseRunning: Boolean,
    strings: Strings,
    onRun4Agents: () -> Unit,
    onTriggerLivePulse: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(14.dp))
                .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.6f), RoundedCornerShape(14.dp))
                .clickable(enabled = !cycleRunning, onClick = onRun4Agents)
                .padding(vertical = 12.dp, horizontal = 10.dp),
        ) {
            Icon(Icons.Rounded.PlayArrow, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(5.dp))
            Text(
                text = if (cycleRunning) strings.botRunning4Agents else strings.quantRun4Agents,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.AccentCyan,
                maxLines = 1,
            )
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(14.dp))
                .background(VelaColors.BullGreen.copy(alpha = 0.16f))
                .border(1.dp, VelaColors.BullBright.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                .clickable(enabled = !pulseRunning, onClick = onTriggerLivePulse)
                .padding(vertical = 12.dp, horizontal = 10.dp),
        ) {
            Icon(Icons.Rounded.Bolt, contentDescription = null, tint = VelaColors.BullBright, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(5.dp))
            Text(
                text = if (pulseRunning) strings.botScanningPulse else strings.quantLivePulseNow,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.BullBright,
                maxLines = 1,
            )
        }
    }
}
