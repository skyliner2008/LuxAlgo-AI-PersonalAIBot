package com.personalaibot.trading.ui.screens

enum class RiskGuardSeverity {
    OK,
    WARNING,
    BLOCKED,
}

enum class RiskGuardIssue {
    KILL_SWITCH,
    ACCOUNT_BREACHED,
    INVALID_NOTIONAL,
    EXCEEDS_NOTIONAL_CAP,
    EXCEEDS_DAILY_HEADROOM,
    NEAR_DAILY_HEADROOM,
}

data class ChartRiskGuardResult(
    val severity: RiskGuardSeverity,
    val issues: List<RiskGuardIssue>,
    val notionalUtilizationPct: Double,
    val headroomUtilizationPct: Double,
) {
    val canSubmit: Boolean get() = severity != RiskGuardSeverity.BLOCKED
    val primaryIssue: RiskGuardIssue? get() = issues.firstOrNull()
}

/**
 * Pure KMP pre-trade safety guard evaluator for the Chart quick order ticket.
 * Checks kill switch, account breach, max position notional cap, and daily loss headroom.
 */
object ChartRiskGuardHelper {
    const val NEAR_HEADROOM_WARN_PCT = 75.0

    fun evaluate(
        draftNotionalUsd: Double,
        draftRiskUsd: Double,
        dailyHeadroomUsd: Double,
        maxPositionNotionalUsd: Double,
        killSwitchOn: Boolean = false,
        accountBreached: Boolean = false,
    ): ChartRiskGuardResult {
        val issues = mutableListOf<RiskGuardIssue>()
        var blocked = false
        var warning = false

        if (killSwitchOn) {
            issues += RiskGuardIssue.KILL_SWITCH
            blocked = true
        }
        if (accountBreached) {
            issues += RiskGuardIssue.ACCOUNT_BREACHED
            blocked = true
        }

        val safeNotional = if (draftNotionalUsd.isFinite()) draftNotionalUsd else 0.0
        val safeRisk = if (draftRiskUsd.isFinite() && draftRiskUsd > 0.0) draftRiskUsd else 0.0
        val safeCap = if (maxPositionNotionalUsd.isFinite() && maxPositionNotionalUsd > 0.0) maxPositionNotionalUsd else 0.0
        val safeHeadroom = if (dailyHeadroomUsd.isFinite()) dailyHeadroomUsd else 0.0

        if (safeNotional <= 0.0) {
            issues += RiskGuardIssue.INVALID_NOTIONAL
            blocked = true
        }

        val notionalUtilPct = if (safeCap > 0.0 && safeNotional > 0.0) {
            (safeNotional / safeCap) * 100.0
        } else {
            0.0
        }

        if (safeCap > 0.0 && safeNotional > safeCap + 1e-6) {
            issues += RiskGuardIssue.EXCEEDS_NOTIONAL_CAP
            blocked = true
        }

        val headroomUtilPct = when {
            safeHeadroom > 0.0 && safeRisk > 0.0 -> (safeRisk / safeHeadroom) * 100.0
            safeHeadroom <= 0.0 && safeRisk > 0.0 -> 999.0
            else -> 0.0
        }

        when {
            safeRisk > 0.0 && (safeHeadroom <= 0.0 || safeRisk > safeHeadroom + 1e-6) -> {
                issues += RiskGuardIssue.EXCEEDS_DAILY_HEADROOM
                blocked = true
            }
            headroomUtilPct >= NEAR_HEADROOM_WARN_PCT -> {
                issues += RiskGuardIssue.NEAR_DAILY_HEADROOM
                warning = true
            }
        }

        val severity = when {
            blocked -> RiskGuardSeverity.BLOCKED
            warning -> RiskGuardSeverity.WARNING
            else -> RiskGuardSeverity.OK
        }

        return ChartRiskGuardResult(
            severity = severity,
            issues = issues,
            notionalUtilizationPct = notionalUtilPct,
            headroomUtilizationPct = headroomUtilPct,
        )
    }
}
