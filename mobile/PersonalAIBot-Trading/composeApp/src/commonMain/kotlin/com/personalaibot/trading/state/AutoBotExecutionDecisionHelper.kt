package com.personalaibot.trading.state

import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.formatPrice

/**
 * Pure execution decision & proposal builder extracted from `AutoBotExecutionCoordinator.kt`
 * (Wave 128, Cycle 706) — keeps coordinator cleanly below 380 lines with zero API/behavior drift,
 * `39` stages frozen, and zero new `Strings`.
 */
internal object AutoBotExecutionDecisionHelper {
    data class DecisionResult(
        val finalAct: String,
        val execSummary: String,
        val nextProposal: TradeProposalItem?,
    )

    fun resolveDecision(
        cur: TradingUiState,
        isTh: Boolean,
        forceExecute: Boolean,
        bias: String,
        conf: Int,
        breakdown: String,
        duplicateSameSide: Boolean,
        corrGuard: PortfolioCorrelationGuardResult?,
        corrBlocked: Boolean,
        liveAdmission: AutoBotLiveAdmissionHelper.Outcome?,
        admissionBlocked: Boolean,
        riskOk: Boolean,
        notionalUsd: Double,
        estRiskUsd: Double,
        tpPct: Double,
        slPct: Double,
        tpPrice: Double,
        slPrice: Double,
        admitTaperSuffix: String,
        analystSummary: String,
        onSubmitOrder: (
            action: String,
            notionalUsd: Double,
            tpPct: Double?,
            slPct: Double?,
            overrideDisplaySymbol: String?,
            overridePrice: Double?,
        ) -> Boolean,
    ): DecisionResult = when {
        cur.autonomyMode == "paused" && !forceExecute -> DecisionResult(
            finalAct = "paused",
            execSummary = if (isTh) "โหมดหยุดพัก — วิเคราะห์อย่างเดียว ไม่ส่งออเดอร์" else "Paused mode — analysis only, execution halted",
            nextProposal = null,
        )
        duplicateSameSide -> DecisionResult(
            finalAct = "hold",
            execSummary = if (isTh) "ถือสถานะ ${bias.uppercase()} ${cur.activeDisplaySymbol} อยู่แล้ว — ป้องกันเปิดออเดอร์ซ้ำ" else "Already holding ${bias.uppercase()} ${cur.activeDisplaySymbol} — duplicate entry prevented",
            nextProposal = null,
        )
        corrBlocked -> DecisionResult(
            finalAct = "blocked",
            execSummary = AutoBotPulseAndSettingsController.formatCorrelationBlockSummary(corrGuard!!, bias, isTh),
            nextProposal = null,
        )
        admissionBlocked -> DecisionResult(
            finalAct = "blocked",
            execSummary = AutoBotLiveAdmissionHelper.formatBlockSummary(liveAdmission!!, isTh),
            nextProposal = null,
        )
        !riskOk -> DecisionResult(
            finalAct = if (bias == "neutral") "hold" else "blocked",
            execSummary = if (bias == "neutral") {
                if (isTh) "ตลาดแกว่งตัว ($breakdown) — รอดูความชัดเจน" else "Sideways chop ($breakdown) — holding flat"
            } else {
                if (isTh) "ถูกบล็อกโดยด่านความเสี่ยง (Est. Risk $${formatPrice(estRiskUsd, 0)} / Kill Switch)" else "Blocked by Prop Risk Gate / Kill Switch"
            },
            nextProposal = null,
        )
        cur.autonomyMode == "full-auto" || forceExecute -> {
            val executed = onSubmitOrder(if (bias == "long") "buy" else "sell", notionalUsd, tpPct, slPct, null, null)
            DecisionResult(
                finalAct = if (executed) "executed" else "blocked",
                execSummary = if (executed) {
                    if (isTh) {
                        "Full-Auto เปิดออเดอร์จำลอง ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (ATR TP +${formatPrice(tpPct, 1)}% / SL -${formatPrice(slPct, 1)}%)$admitTaperSuffix"
                    } else {
                        "Full-Auto executed paper ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (ATR TP +${formatPrice(tpPct, 1)}% / SL -${formatPrice(slPct, 1)}%)$admitTaperSuffix"
                    }
                } else {
                    if (isTh) "คำสั่งไม่ผ่านด่านความเสี่ยง Prop Risk Gate" else "Order rejected by Prop Risk Gate"
                },
                nextProposal = null,
            )
        }
        else -> DecisionResult(
            finalAct = "proposed",
            execSummary = if (isTh) {
                "Co-Pilot สร้างแผน ${bias.uppercase()} ขนาด $${formatPrice(notionalUsd, 0)} (R:R 2:1)$admitTaperSuffix รอคุณกดยืนยันด้านบน"
            } else {
                "Co-Pilot prepared ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (2:1 R:R)$admitTaperSuffix — awaiting your approval"
            },
            nextProposal = TradeProposalItem(
                id = "prop-${currentTimeMillis()}",
                symbol = cur.activeSymbol,
                displaySymbol = cur.activeDisplaySymbol,
                timeframe = cur.activeTimeframe,
                side = if (bias == "long") "buy" else "sell",
                confidence = conf,
                entryPrice = cur.activePrice,
                takeProfitPrice = tpPrice,
                stopLossPrice = slPrice,
                tpPct = tpPct,
                slPct = slPct,
                notionalUsd = notionalUsd,
                reason = analystSummary,
                createdAt = if (isTh) "เมื่อสักครู่" else "just now",
            ),
        )
    }
}
