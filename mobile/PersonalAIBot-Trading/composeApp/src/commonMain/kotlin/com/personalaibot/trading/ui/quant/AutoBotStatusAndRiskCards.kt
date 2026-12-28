package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.*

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
internal fun AutoBotStatusBanner(
    state: TradingUiState,
    onOpenRiskSettings: () -> Unit,
    onToggleKillSwitch: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val status = remember(
        state.equity,
        state.riskHud.dailyHeadroom,
        state.riskHud.dailyLossPctUsed,
        state.riskHud.maxLossPctUsed,
        state.riskHud.breached,
        state.killSwitchOn,
        state.riskGuardrails,
        state.positions,
        state.journal.netPnl,
        state.unrealizedPnl,
    ) { AutoBotStatusHelper.evaluate(state) }

    val accent = when (status.bannerState) {
        AutoBotBannerState.KILL_SWITCH, AutoBotBannerState.BREACHED -> VelaColors.BearBright
        AutoBotBannerState.CAUTION -> VelaColors.WarnAmber
        AutoBotBannerState.READY -> VelaColors.BullBright
    }
    val badgeLabel = when (status.bannerState) {
        AutoBotBannerState.KILL_SWITCH -> t5("ล็อกฉุกเฉิน", "KILL SWITCH", "急停锁定", "KHÓA KHẨN", "KILL SWITCH")
        AutoBotBannerState.BREACHED -> t5("เกินลิมิต", "BREACHED", "已超限", "VƯỢT HẠN", "TERLANGGAR")
        AutoBotBannerState.CAUTION -> t5("เฝ้าระวัง", "CAUTION", "注意风控", "THẬN TRỌNG", "WASPADA")
        AutoBotBannerState.READY -> t5("พร้อมเทรด", "READY", "就绪", "SẴN SÀNG", "SIAP")
    }
    val subtitle = when (status.bannerState) {
        AutoBotBannerState.KILL_SWITCH -> t5(
            "ตรวจพอร์ตและด่านความเสี่ยงก่อนปลดล็อก Kill Switch",
            "Audit positions & limits before disarming Kill Switch.",
            "解除急停前请先核查持仓与风控限制。",
            "Kiểm tra vị thế & hạn mức trước khi mở khóa.",
            "Audit posisi & batas risiko sebelum menonaktifkan Kill Switch.",
        )
        AutoBotBannerState.BREACHED -> t5(
            "ชนเพดานขาดทุน — อนุญาตเฉพาะการปิดลดความเสี่ยง",
            "Loss limit breached — reduce-only closes allowed.",
            "触及亏损上限 — 仅允许减仓平仓。",
            "Chạm giới hạn lỗ — chỉ cho phép đóng giảm rủi ro.",
            "Batas rugi terlampaui — hanya penutupan kurangi risiko.",
        )
        AutoBotBannerState.CAUTION -> t5(
            "ใกล้แตะเพดานความเสี่ยง ควรลดขนาดไม้ถัดไป",
            "Approaching risk cap — consider sizing down next entry.",
            "接近风控上限 — 建议下笔减仓。",
            "Gần chạm hạn mức rủi ro — nên giảm khối lượng.",
            "Mendekati batas risiko — pertimbangkan perkecil ukuran posisi.",
        )
        AutoBotBannerState.READY -> t5(
            "ด่านนิรภัยปกติ พร้อมสแกนและคำนวณขนาดตามความเสี่ยง",
            "Guardrails clear — sizing active within daily headroom.",
            "风控正常 — 可在日内额度内按风险定仓。",
            "Rào chắn an toàn — định cỡ trong hạn mức ngày.",
            "Guardrails aman — sizing aktif sesuai headroom harian.",
        )
    }

    val targetFrac = (status.dailyTargetProgressPct / 100.0).toFloat().coerceIn(0f, 1f)
    val headroomFrac = (status.dailyHeadroomRemainingPct / 100.0).toFloat().coerceIn(0f, 1f)

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(accent.copy(alpha = 0.08f))
            .border(1.dp, accent.copy(alpha = 0.42f), RoundedCornerShape(16.dp))
            .padding(13.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.Shield, contentDescription = null, tint = accent, modifier = Modifier.size(16.dp))
                Text(
                    text = t5("สถานะพอร์ตรายวัน & ด่านนิรภัย", "Daily Equity & Reset Audit", "日内权益与急停核查", "Vốn ngày & Kiểm tra khóa", "Ekuitas Harian & Audit"),
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(accent.copy(alpha = 0.2f))
                    .padding(horizontal = 7.dp, vertical = 2.dp),
            ) {
                Text(badgeLabel, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = accent)
            }
        }

        Text(subtitle, fontSize = 10.5.sp, color = VelaColors.TextSecondary, lineHeight = 14.sp)

        // Daily Target (2R) & Remaining Headroom Bars
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    text = t5("เป้ารายวัน (2R)", "Daily Target (2R)", "日内目标 (2R)", "Mục tiêu ngày (2R)", "Target Harian (2R)"),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
                val sign = if (status.sessionNetPnlUsd >= 0.0) "+" else ""
                Text(
                    text = "$sign$${formatPrice(status.sessionNetPnlUsd, 0)} / $${formatPrice(status.dailyTargetUsd, 0)} (${formatPrice(status.dailyTargetProgressPct, 0)}%)",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (status.sessionNetPnlUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright,
                )
            }
            Box(
                modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp)).background(VelaColors.SurfaceElevated),
            ) {
                if (targetFrac > 0f) {
                    Box(
                        modifier = Modifier.fillMaxWidth(targetFrac).height(5.dp).clip(RoundedCornerShape(4.dp)).background(VelaColors.BullBright),
                    )
                }
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    text = t5("โควตาขาดทุนคงเหลือ", "Daily Headroom Left", "剩余日内额度", "Hạn mức lỗ còn lại", "Sisa Headroom Harian"),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
                Text(
                    text = "$${formatPrice(status.dailyHeadroomUsd, 0)} (${formatPrice(status.dailyHeadroomRemainingPct, 0)}%)",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = accent,
                )
            }
            Box(
                modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp)).background(VelaColors.SurfaceElevated),
            ) {
                if (headroomFrac > 0f) {
                    Box(
                        modifier = Modifier.fillMaxWidth(headroomFrac).height(5.dp).clip(RoundedCornerShape(4.dp)).background(accent),
                    )
                }
            }
        }

        // Open Risk + Action Chip Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "${t5("ความเสี่ยงเปิด", "Open Risk", "持仓风险", "Rủi ro mở", "Risiko Terbuka")}: $${formatPrice(status.openPositionRiskUsd, 0)} · Cap ${formatPrice(status.exposureUtilizationPct, 0)}%",
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 8.dp),
            )
            if (status.bannerState == AutoBotBannerState.KILL_SWITCH) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.BullGreen)
                        .clickable { onToggleKillSwitch() }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = t5("ปลดล็อก", "Disarm", "解除急停", "Mở khóa", "Nonaktifkan"),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                    )
                }
            } else if (status.requiresResetAudit || status.bannerState == AutoBotBannerState.CAUTION) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.7.dp, accent.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                        .clickable { onOpenRiskSettings() }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = t5("ตรวจตั้งค่า", "Audit Risk", "核查风控", "Kiểm tra", "Audit Risiko"),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = accent,
                    )
                }
            }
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
