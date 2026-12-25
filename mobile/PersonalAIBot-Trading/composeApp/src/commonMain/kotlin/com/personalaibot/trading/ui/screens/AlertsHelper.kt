package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.formatPrice

enum class AlertStatusFilter {
    ALL,
    ACTIVE,
    TRIGGERED,
    PAUSED,
}

data class AlertStatusCounts(
    val total: Int,
    val active: Int,
    val triggered: Int,
    val paused: Int,
)

object AlertsHelper {

    fun countByStatus(alerts: List<PriceAlertItem>): AlertStatusCounts = AlertStatusCounts(
        total = alerts.size,
        active = alerts.count { it.active && !it.triggered },
        triggered = alerts.count { it.triggered },
        paused = alerts.count { !it.active && !it.triggered },
    )

    fun countBadgeAlerts(alerts: List<PriceAlertItem>): Int =
        alerts.count { it.active && !it.triggered }

    fun filterAlerts(
        alerts: List<PriceAlertItem>,
        filter: AlertStatusFilter,
    ): List<PriceAlertItem> = when (filter) {
        AlertStatusFilter.ALL -> alerts.sortedBy {
            when {
                it.active && !it.triggered -> 0
                it.triggered -> 1
                else -> 2
            }
        }
        AlertStatusFilter.ACTIVE -> alerts.filter { it.active && !it.triggered }
        AlertStatusFilter.TRIGGERED -> alerts.filter { it.triggered }
        AlertStatusFilter.PAUSED -> alerts.filter { !it.active && !it.triggered }
    }

    /** Toggles pause/resume for normal alerts; cleanly re-arms if already triggered. */
    fun toggleOrRearm(alert: PriceAlertItem): PriceAlertItem =
        if (alert.triggered) alert.copy(active = true, triggered = false)
        else alert.copy(active = !alert.active)

    fun rearm(alert: PriceAlertItem): PriceAlertItem =
        alert.copy(active = true, triggered = false)

    fun validateTargetPrice(raw: String): Double? {
        val cleaned = raw.trim().replace(",", "")
        if (cleaned.isEmpty()) return null
        val value = cleaned.toDoubleOrNull() ?: return null
        return if (value.isFinite() && value > 0.0) value else null
    }

    fun formatEditablePrice(price: Double): String {
        if (!price.isFinite() || price <= 0.0) return ""
        val decimals = if (price < 10.0) 5 else 2
        return formatPrice(price, decimals).replace(",", "")
    }

    fun applyEdit(
        alert: PriceAlertItem,
        condition: String,
        targetPrice: Double,
        note: String,
    ): PriceAlertItem? {
        val normCond = condition.trim().uppercase()
        if (normCond != "ABOVE" && normCond != "BELOW") return null
        if (!targetPrice.isFinite() || targetPrice <= 0.0) return null
        val dec = if (targetPrice < 10.0) 5 else 2
        val cleanNote = note.trim().ifBlank { "${alert.symbol} $normCond ${formatPrice(targetPrice, dec)}" }
        return alert.copy(
            condition = normCond,
            targetPrice = targetPrice,
            note = cleanNote,
            active = if (alert.triggered) true else alert.active,
            triggered = false,
        )
    }

    /** Removes only triggered alerts so active and paused alerts (and badge count) stay intact. */
    fun clearTriggered(alerts: List<PriceAlertItem>): List<PriceAlertItem> =
        alerts.filterNot { it.triggered }

    /** Pauses only currently active, untriggered alerts without disturbing triggered history. */
    fun pauseAllActive(alerts: List<PriceAlertItem>): List<PriceAlertItem> =
        alerts.map { if (it.active && !it.triggered) it.copy(active = false) else it }

    /** Resumes only paused, untriggered alerts without unexpectedly re-arming triggered history. */
    fun resumeAllPaused(alerts: List<PriceAlertItem>): List<PriceAlertItem> =
        alerts.map { if (!it.active && !it.triggered) it.copy(active = true) else it }

    private fun statusCode(alert: PriceAlertItem): String = when {
        alert.triggered -> "TRIGGERED"
        alert.active -> "ACTIVE"
        else -> "PAUSED"
    }

    private fun escapeCsvCell(raw: String): String {
        val trimmed = raw.replace("\r", " ").replace("\n", " ")
        val neutralized = if (
            trimmed.isNotEmpty() && (trimmed[0] == '=' || trimmed[0] == '+' || trimmed[0] == '-' || trimmed[0] == '@')
        ) {
            "'$trimmed"
        } else {
            trimmed
        }
        return if (neutralized.contains(',') || neutralized.contains('"')) {
            "\"${neutralized.replace("\"", "\"\"")}\""
        } else {
            neutralized
        }
    }

    fun formatAlertsCsv(alerts: List<PriceAlertItem>): String {
        val sb = StringBuilder()
        sb.append("id,symbol,condition,targetPrice,status,note")
        for (a in alerts) {
            val priceStr = formatEditablePrice(a.targetPrice)
            sb.append('\n')
                .append(escapeCsvCell(a.id)).append(',')
                .append(escapeCsvCell(a.symbol)).append(',')
                .append(escapeCsvCell(a.condition.uppercase())).append(',')
                .append(priceStr).append(',')
                .append(statusCode(a)).append(',')
                .append(escapeCsvCell(a.note))
        }
        return sb.toString()
    }

    fun formatAlertsTextReport(alerts: List<PriceAlertItem>): String {
        val c = countByStatus(alerts)
        val sb = StringBuilder()
        sb.append("LuxAlgo-AI Alerts (${c.total}: ${c.active} active, ${c.triggered} triggered, ${c.paused} paused)")
        for (a in filterAlerts(alerts, AlertStatusFilter.ALL)) {
            val priceStr = formatEditablePrice(a.targetPrice)
            sb.append('\n')
                .append("- [").append(statusCode(a)).append("] ")
                .append(a.symbol).append(' ')
                .append(a.condition.uppercase()).append(' ')
                .append(priceStr)
            if (a.note.isNotBlank()) {
                sb.append(" | ").append(a.note.replace("\r", " ").replace("\n", " "))
            }
        }
        return sb.toString()
    }
}
