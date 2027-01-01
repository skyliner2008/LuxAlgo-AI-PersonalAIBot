package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Shield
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
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.AutoBotCooldownHelper
import com.personalaibot.trading.ui.screens.CooldownBreakerSummary
import com.personalaibot.trading.ui.screens.CooldownSeverity

@Composable
internal fun RiskGuardrailsCard(
    state: TradingUiState,
    strings: Strings,
    onConfigure: () -> Unit,
    onToggleKillSwitch: () -> Unit,
) {
    val g = state.riskGuardrails
    val armed = state.killSwitchOn
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, if (armed) VelaColors.BearBright.copy(alpha = 0.55f) else VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Shield,
                    contentDescription = null,
                    tint = if (armed) VelaColors.BearBright else VelaColors.AccentCyan,
                    modifier = Modifier.size(18.dp),
                )
                Text(
                    text = strings.botRiskTitle,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(10.dp))
                    .clickable(onClick = onConfigure)
                    .padding(horizontal = 10.dp, vertical = 5.dp),
            ) {
                Text(
                    text = strings.botRiskConfigure,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(strings.botRiskDailyLoss, fontSize = 9.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("$${formatPrice(g.maxDailyLossUsd, 0)}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(strings.botRiskMaxPos, fontSize = 9.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("$${formatPrice(g.maxPositionNotionalUsd, 0)}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(strings.botRiskPerTrade, fontSize = 9.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${formatPrice(g.riskPerTradePct, 2)}%", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(if (armed) Color(0x26FF5252) else VelaColors.SurfaceElevated)
                .padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = strings.botRiskKillSwitch,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (armed) VelaColors.BearBright else VelaColors.TextPrimary,
            )
            Switch(
                checked = armed,
                onCheckedChange = { onToggleKillSwitch() },
                colors = SwitchDefaults.colors(
                    checkedThumbColor = Color.White,
                    checkedTrackColor = VelaColors.BearBright,
                ),
            )
        }
    }
}

@Composable
internal fun AutoBotCooldownBanner(
    summary: CooldownBreakerSummary,
    lang: AppLang,
    botRunning: Boolean,
    onPauseBot: () -> Unit,
    onAuditRisk: () -> Unit,
) {
    val accent = if (summary.severity == CooldownSeverity.COOLDOWN) VelaColors.BearBright else VelaColors.WarnAmber
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(accent.copy(alpha = 0.11f))
            .border(1.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = AutoBotCooldownHelper.title(summary, lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = accent,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = AutoBotCooldownHelper.subtitle(summary, lang),
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(accent.copy(alpha = 0.2f))
                .border(0.8.dp, accent.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                .clickable { if (botRunning) onPauseBot() else onAuditRisk() }
                .padding(horizontal = 9.dp, vertical = 5.dp),
        ) {
            Text(
                text = if (botRunning) {
                    AutoBotCooldownHelper.pauseButtonLabel(lang)
                } else {
                    AutoBotCooldownHelper.auditRiskLabel(lang)
                },
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = accent,
                maxLines = 1,
            )
        }
    }
}
