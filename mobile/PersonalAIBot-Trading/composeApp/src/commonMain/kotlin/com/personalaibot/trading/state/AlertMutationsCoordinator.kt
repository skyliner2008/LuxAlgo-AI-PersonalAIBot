package com.personalaibot.trading.state

import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.AlertLadderHelper
import com.personalaibot.trading.ui.screens.AlertLadderLevel
import com.personalaibot.trading.ui.screens.AlertsHelper

data class AlertTriggerOutcome(
    val nextAlerts: List<PriceAlertItem>,
    val firedAlert: PriceAlertItem?,
)

/**
 * Pure, stateless coordinator for on-device Price Alert mutations and trigger evaluation.
 * Extracted from `TradingStore` (Cycle 294) so all alert CRUD & offline-safe evaluation rules
 * run deterministically in `commonTest` without Android/UI/network dependencies.
 */
internal object AlertMutationsCoordinator {

    fun createAlert(
        existing: List<PriceAlertItem>,
        symbol: String,
        fallbackSymbol: String,
        condition: String,
        targetPrice: Double,
        note: String,
        alertId: String,
    ): Pair<List<PriceAlertItem>, PriceAlertItem>? {
        if (!targetPrice.isFinite() || targetPrice <= 0.0) return null
        val normSym = symbol.trim().uppercase().ifBlank { fallbackSymbol }
        val normCond = condition.trim().uppercase().let { if (it == "BELOW") "BELOW" else "ABOVE" }
        val dec = if (targetPrice < 10.0) 5 else 2
        val alert = PriceAlertItem(
            id = alertId,
            symbol = normSym,
            condition = normCond,
            targetPrice = targetPrice,
            note = note.trim().ifBlank { "$normSym $normCond ${formatPrice(targetPrice, dec)}" },
            active = true,
            triggered = false,
        )
        return (listOf(alert) + existing) to alert
    }

    fun createAlertLadder(
        existing: List<PriceAlertItem>,
        symbol: String,
        fallbackSymbol: String,
        levels: List<AlertLadderLevel>,
        idFactory: () -> String,
    ): Pair<List<PriceAlertItem>, List<PriceAlertItem>> {
        val normSym = symbol.trim().uppercase().ifBlank { fallbackSymbol }
        val validLevels = levels.filter { it.targetPrice.isFinite() && it.targetPrice > 0.0 }
        if (validLevels.isEmpty()) return existing to emptyList()
        val created = validLevels.map { lv ->
            val normCond = if (lv.condition.equals("BELOW", ignoreCase = true)) "BELOW" else "ABOVE"
            val dec = if (lv.targetPrice < 10.0) 5 else 2
            val fmtPx = formatPrice(lv.targetPrice, dec)
            PriceAlertItem(
                id = idFactory(),
                symbol = normSym,
                condition = normCond,
                targetPrice = lv.targetPrice,
                note = AlertLadderHelper.buildLadderNote(normSym, lv, fmtPx),
                active = true,
                triggered = false,
            )
        }
        return (created.reversed() + existing) to created
    }

    fun toggleAlert(existing: List<PriceAlertItem>, id: String): List<PriceAlertItem> =
        existing.map { if (it.id == id) AlertsHelper.toggleOrRearm(it) else it }

    fun rearmAlert(existing: List<PriceAlertItem>, id: String): Pair<List<PriceAlertItem>, PriceAlertItem?> {
        var rearmed: PriceAlertItem? = null
        val next = existing.map {
            if (it.id == id) {
                AlertsHelper.rearm(it).also { updated -> rearmed = updated }
            } else it
        }
        return next to rearmed
    }

    fun updateAlert(
        existing: List<PriceAlertItem>,
        id: String,
        condition: String,
        targetPrice: Double,
        note: String,
    ): Pair<List<PriceAlertItem>, PriceAlertItem?> {
        if (!targetPrice.isFinite() || targetPrice <= 0.0) return existing to null
        var updatedItem: PriceAlertItem? = null
        val next = existing.map { al ->
            if (al.id == id) {
                AlertsHelper.applyEdit(al, condition, targetPrice, note)?.also { updatedItem = it } ?: al
            } else al
        }
        return next to updatedItem
    }

    fun deleteAlert(existing: List<PriceAlertItem>, id: String): List<PriceAlertItem> =
        existing.filterNot { it.id == id }

    /** Evaluates active alerts against latest cached/live prices; safely ignores missing or offline prices. */
    fun evaluateTriggers(
        existing: List<PriceAlertItem>,
        priceBySymbolUpper: Map<String, Double>,
    ): AlertTriggerOutcome {
        if (existing.isEmpty() || priceBySymbolUpper.isEmpty()) {
            return AlertTriggerOutcome(existing, null)
        }
        var firedAlert: PriceAlertItem? = null
        val updated = existing.map { al ->
            if (!al.active || al.triggered) al
            else {
                val px = priceBySymbolUpper[al.symbol.uppercase()] ?: return@map al
                if (!px.isFinite() || px <= 0.0) return@map al
                val hit = (al.condition == "ABOVE" && px >= al.targetPrice) ||
                    (al.condition == "BELOW" && px <= al.targetPrice)
                if (hit) {
                    al.copy(triggered = true, active = false).also { firedAlert = it }
                } else al
            }
        }
        return AlertTriggerOutcome(updated, firedAlert)
    }
}
