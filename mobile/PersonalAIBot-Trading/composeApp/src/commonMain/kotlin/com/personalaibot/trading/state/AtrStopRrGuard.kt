package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

data class AtrStopRrGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val assetClass: String,
    val rawStopPct: Double,
    val effectiveStopPct: Double,
    val rewardPct: Double,
    val minStopPct: Double,
    val maxStopPct: Double,
    val effectiveStopPrice: Double,
    val roundTripCostPct: Double,
    val grossRr: Double,
    val netRr: Double,
    val clamped: Boolean,
)

data class HalfKellyRiskCapResult(
    val mode: String,
    val effectiveRiskPct: Double,
    val rawKellyFraction: Double,
    val halfKellyPct: Double,
    val payoffRatio: Double,
    val usedFallback: Boolean,
    val clampedToFloor: Boolean,
    val clampedToCeiling: Boolean,
)

data class MultiCurrencyPipSizingResult(
    val valid: Boolean,
    val reason: String?,
    val normalizedSymbol: String,
    val quoteCurrency: String,
    val pipSize: Double,
    val lotSize: Double,
    val quoteToUsdRate: Double,
    val pipValuePerUnitUsd: Double,
    val pipValuePerLotUsd: Double,
    val stopDistancePips: Double,
    val riskBudgetUsd: Double,
    val recommendedUnits: Double,
    val recommendedLots: Double,
    val positionNotionalUsd: Double,
    val verifiedRiskUsd: Double,
)

/**
 * Deterministic Dynamic ATR Stop-Floor / Cap, Minimum Net Reward-to-Risk Gate,
 * and Bounded Half-Kelly Adaptive Risk-Sizing Cap.
 * Exact parity with Web `packages/llm-router/src/stop-rr-guard.ts`.
 */
internal object QuantAtrStopRrGuard {
    const val MIN_STOP_PCT_CRYPTO = 0.25
    const val KELLY_MIN_SAMPLE_TRADES = 20
    const val KELLY_MIN_RISK_PCT = 0.25
    const val KELLY_MAX_RISK_PCT = 2.0
    const val KELLY_DEFAULT_FRACTION = 0.5
    const val KELLY_DEFAULT_FIXED_RISK_PCT = 0.75
    const val MIN_STOP_PCT_FX = 0.10
    const val MIN_STOP_PCT_METALS = 0.15
    const val MIN_STOP_PCT_EQUITY = 0.20
    const val MAX_STOP_DISTANCE_PCT = 5.0
    const val DEFAULT_MIN_NET_RR = 1.5
    const val DEFAULT_ROUND_TRIP_FEE_BPS = 8.0
    const val DEFAULT_ATR_STOP_MULTIPLIER = 1.5

    fun resolveMinStopPct(rawSymbol: String): Double = when (QuantRiskGuards.resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> MIN_STOP_PCT_CRYPTO
        "fx" -> MIN_STOP_PCT_FX
        "metals" -> MIN_STOP_PCT_METALS
        else -> MIN_STOP_PCT_EQUITY
    }

    fun evaluateAtrStopAndMinRrGuard(
        symbol: String,
        side: String,
        entryPrice: Double,
        stopLossPrice: Double,
        takeProfitPrice: Double,
        atrValue: Double? = null,
        atrMultiplier: Double = DEFAULT_ATR_STOP_MULTIPLIER,
        minRrRatio: Double = DEFAULT_MIN_NET_RR,
        roundTripFeeBps: Double = DEFAULT_ROUND_TRIP_FEE_BPS,
        roundTripSlippageBps: Double? = null,
        maxStopPct: Double = MAX_STOP_DISTANCE_PCT,
        autoClampStop: Boolean = false,
    ): AtrStopRrGuardResult {
        val assetClass = QuantRiskGuards.resolveLiquidityAssetClass(symbol)
        val minStopPct = resolveMinStopPct(symbol)
        val safeMaxStopPct = if (maxStopPct.isFinite() && maxStopPct > minStopPct) maxStopPct else MAX_STOP_DISTANCE_PCT
        val safeMinRr = if (minRrRatio.isFinite() && minRrRatio > 0.0) minRrRatio else DEFAULT_MIN_NET_RR
        val safeFeeBps = if (roundTripFeeBps.isFinite() && roundTripFeeBps >= 0.0) roundTripFeeBps else DEFAULT_ROUND_TRIP_FEE_BPS
        val safeSlipBps = if (roundTripSlippageBps != null && roundTripSlippageBps.isFinite() && roundTripSlippageBps >= 0.0) {
            roundTripSlippageBps
        } else {
            2.0 * QuantRiskGuards.resolveAssetSlippageBps(symbol)
        }
        val roundTripCostPct = (safeFeeBps + safeSlipBps) / 100.0

        val sideNorm = side.trim().lowercase()
        val isLong = sideNorm == "long" || sideNorm == "buy"
        val isShort = sideNorm == "short" || sideNorm == "sell"

        fun invalid(): AtrStopRrGuardResult = AtrStopRrGuardResult(
            allowed = false,
            reason = "INVALID_ORDER_GEOMETRY",
            assetClass = assetClass,
            rawStopPct = 0.0,
            effectiveStopPct = 0.0,
            rewardPct = 0.0,
            minStopPct = minStopPct,
            maxStopPct = safeMaxStopPct,
            effectiveStopPrice = if (stopLossPrice.isFinite()) stopLossPrice else 0.0,
            roundTripCostPct = roundTripCostPct,
            grossRr = 0.0,
            netRr = 0.0,
            clamped = false,
        )

        if (
            (!isLong && !isShort) ||
            !entryPrice.isFinite() || entryPrice <= 0.0 ||
            !stopLossPrice.isFinite() || stopLossPrice <= 0.0 ||
            !takeProfitPrice.isFinite() || takeProfitPrice <= 0.0
        ) {
            return invalid()
        }
        if (isLong && (stopLossPrice >= entryPrice || takeProfitPrice <= entryPrice)) return invalid()
        if (isShort && (stopLossPrice <= entryPrice || takeProfitPrice >= entryPrice)) return invalid()

        val rawStopPct = (abs(entryPrice - stopLossPrice) / entryPrice) * 100.0
        val rewardPct = (abs(takeProfitPrice - entryPrice) / entryPrice) * 100.0

        var effectiveStopPct = rawStopPct
        var clamped = false
        if (autoClampStop) {
            val safeAtrMult = if (atrMultiplier.isFinite() && atrMultiplier > 0.0) atrMultiplier else DEFAULT_ATR_STOP_MULTIPLIER
            val atrStopPct = if (atrValue != null && atrValue.isFinite() && atrValue > 0.0) {
                (atrValue / entryPrice) * 100.0 * safeAtrMult
            } else {
                0.0
            }
            val targetPct = max(rawStopPct, atrStopPct)
            effectiveStopPct = min(safeMaxStopPct, max(minStopPct, targetPct))
            clamped = abs(effectiveStopPct - rawStopPct) > 1e-9
        }

        val effectiveStopPrice = if (clamped) {
            if (isLong) entryPrice * (1.0 - effectiveStopPct / 100.0)
            else entryPrice * (1.0 + effectiveStopPct / 100.0)
        } else {
            stopLossPrice
        }

        val grossRr = if (effectiveStopPct > 0.0) rewardPct / effectiveStopPct else 0.0
        val netRewardPct = max(0.0, rewardPct - roundTripCostPct)
        val netRiskPct = effectiveStopPct + roundTripCostPct
        val netRr = if (netRiskPct > 0.0) netRewardPct / netRiskPct else 0.0

        val reason = when {
            !autoClampStop && rawStopPct + 1e-9 < minStopPct -> "STOP_BELOW_FLOOR"
            !autoClampStop && rawStopPct - 1e-9 > safeMaxStopPct -> "STOP_ABOVE_CAP"
            netRr + 1e-9 < safeMinRr -> "RR_BELOW_MIN_NET"
            else -> null
        }

        return AtrStopRrGuardResult(
            allowed = reason == null,
            reason = reason,
            assetClass = assetClass,
            rawStopPct = rawStopPct,
            effectiveStopPct = effectiveStopPct,
            rewardPct = rewardPct,
            minStopPct = minStopPct,
            maxStopPct = safeMaxStopPct,
            effectiveStopPrice = effectiveStopPrice,
            roundTripCostPct = roundTripCostPct,
            grossRr = grossRr,
            netRr = netRr,
            clamped = clamped,
        )
    }

    fun computeHalfKellyRiskCap(
        winRate: Double,
        avgWinR: Double,
        avgLossR: Double,
        sampleSize: Int,
        fixedRiskPct: Double = KELLY_DEFAULT_FIXED_RISK_PCT,
        kellyFraction: Double = KELLY_DEFAULT_FRACTION,
        minSampleTrades: Int = KELLY_MIN_SAMPLE_TRADES,
        minRiskPct: Double = KELLY_MIN_RISK_PCT,
        maxRiskPct: Double = KELLY_MAX_RISK_PCT,
    ): HalfKellyRiskCapResult {
        val safeMin = if (minRiskPct.isFinite() && minRiskPct > 0.0) minRiskPct else KELLY_MIN_RISK_PCT
        val safeMax = if (maxRiskPct.isFinite() && maxRiskPct >= safeMin) maxRiskPct else KELLY_MAX_RISK_PCT
        val rawFixed = if (fixedRiskPct.isFinite() && fixedRiskPct > 0.0) fixedRiskPct else KELLY_DEFAULT_FIXED_RISK_PCT
        val safeFixed = min(safeMax, max(safeMin, rawFixed))
        val safeMinSample = if (minSampleTrades >= 1) minSampleTrades else KELLY_MIN_SAMPLE_TRADES
        val safeFraction = if (kellyFraction.isFinite() && kellyFraction > 0.0) min(1.0, kellyFraction) else KELLY_DEFAULT_FRACTION

        if (
            !winRate.isFinite() || winRate < 0.0 || winRate > 1.0 ||
            !avgWinR.isFinite() || avgWinR <= 0.0 ||
            !avgLossR.isFinite() || avgLossR <= 0.0
        ) {
            return HalfKellyRiskCapResult("FALLBACK_INVALID_STATS", safeFixed, 0.0, 0.0, 0.0, usedFallback = true, clampedToFloor = false, clampedToCeiling = false)
        }

        val payoffRatio = avgWinR / avgLossR
        val rawKellyFraction = winRate - (1.0 - winRate) / payoffRatio

        if (sampleSize < safeMinSample) {
            return HalfKellyRiskCapResult("FALLBACK_LOW_SAMPLE", safeFixed, rawKellyFraction, 0.0, payoffRatio, usedFallback = true, clampedToFloor = false, clampedToCeiling = false)
        }
        if (rawKellyFraction <= 0.0) {
            return HalfKellyRiskCapResult("FALLBACK_NEGATIVE_EXPECTANCY", safeFixed, rawKellyFraction, 0.0, payoffRatio, usedFallback = true, clampedToFloor = false, clampedToCeiling = false)
        }

        val halfKellyPct = rawKellyFraction * safeFraction * 100.0
        val clampedToFloor = halfKellyPct + 1e-9 < safeMin
        val clampedToCeiling = halfKellyPct - 1e-9 > safeMax
        val effectiveRiskPct = min(safeMax, max(safeMin, halfKellyPct))
        return HalfKellyRiskCapResult(
            mode = "HALF_KELLY",
            effectiveRiskPct = effectiveRiskPct,
            rawKellyFraction = rawKellyFraction,
            halfKellyPct = halfKellyPct,
            payoffRatio = payoffRatio,
            usedFallback = false,
            clampedToFloor = clampedToFloor,
            clampedToCeiling = clampedToCeiling,
        )
    }

    private const val DEFAULT_THB_TO_USD_RATE = 1.0 / 35.0
    private const val DEFAULT_JPY_TO_USD_RATE = 1.0 / 150.0
    private val SIX_ALPHA_FX = Regex("^[A-Z]{6}$")

    fun computeMultiCurrencyPipSizing(
        symbol: String,
        equityUsd: Double,
        riskPct: Double,
        entryPrice: Double,
        stopLossPrice: Double,
        quoteToUsdRateOverride: Double? = null,
    ): MultiCurrencyPipSizingResult {
        val raw = symbol.trim().uppercase()
        val colonIdx = raw.lastIndexOf(':')
        val prefix = if (colonIdx >= 0) raw.substring(0, colonIdx) else ""
        val bare = (if (colonIdx >= 0) raw.substring(colonIdx + 1) else raw)
            .replace(Regex("[/\\-_\\s]"), "")

        var quoteCurrency = "USD"
        var baseCurrency = ""
        var pipSize = 0.01
        var lotSize = 1.0

        when {
            prefix == "SET" -> {
                quoteCurrency = "THB"
                pipSize = 0.25
                lotSize = 100.0
            }
            bare.contains("XAU") || bare.contains("GOLD") -> {
                quoteCurrency = "USD"
                pipSize = 0.1
                lotSize = 100.0
            }
            bare.endsWith("USDT") || bare.endsWith("USDC") -> {
                quoteCurrency = "USD"
                pipSize = 1.0
                lotSize = 1.0
            }
            SIX_ALPHA_FX.matches(bare) -> {
                baseCurrency = bare.substring(0, 3)
                quoteCurrency = bare.substring(3, 6)
                pipSize = if (quoteCurrency == "JPY") 0.01 else 0.0001
                lotSize = 100_000.0
            }
        }

        fun invalid(reason: String) = MultiCurrencyPipSizingResult(
            valid = false, reason = reason, normalizedSymbol = bare.ifEmpty { raw },
            quoteCurrency = quoteCurrency, pipSize = pipSize, lotSize = lotSize,
            quoteToUsdRate = 0.0, pipValuePerUnitUsd = 0.0, pipValuePerLotUsd = 0.0,
            stopDistancePips = 0.0, riskBudgetUsd = 0.0, recommendedUnits = 0.0,
            recommendedLots = 0.0, positionNotionalUsd = 0.0, verifiedRiskUsd = 0.0,
        )

        if (
            !equityUsd.isFinite() || equityUsd <= 0.0 ||
            !riskPct.isFinite() || riskPct <= 0.0 ||
            !entryPrice.isFinite() || entryPrice <= 0.0 ||
            !stopLossPrice.isFinite() || stopLossPrice <= 0.0 ||
            abs(entryPrice - stopLossPrice) <= 1e-9
        ) {
            return invalid("INVALID_SIZING_INPUT")
        }

        val quoteToUsdRate = when {
            quoteToUsdRateOverride != null && quoteToUsdRateOverride.isFinite() && quoteToUsdRateOverride > 0.0 -> quoteToUsdRateOverride
            quoteCurrency == "USD" -> 1.0
            quoteCurrency == "JPY" -> if (baseCurrency == "USD") 1.0 / entryPrice else DEFAULT_JPY_TO_USD_RATE
            quoteCurrency == "THB" -> DEFAULT_THB_TO_USD_RATE
            else -> return invalid("MISSING_QUOTE_TO_USD_RATE")
        }

        val stopDistancePrice = abs(entryPrice - stopLossPrice)
        val pipValuePerUnitUsd = pipSize * quoteToUsdRate
        val pipValuePerLotUsd = lotSize * pipValuePerUnitUsd
        val stopDistancePips = stopDistancePrice / pipSize
        val riskBudgetUsd = equityUsd * (riskPct / 100.0)
        val lossPerUnitUsd = stopDistancePrice * quoteToUsdRate
        val recommendedUnits = riskBudgetUsd / lossPerUnitUsd
        val recommendedLots = recommendedUnits / lotSize
        val positionNotionalUsd = recommendedUnits * entryPrice * quoteToUsdRate
        val verifiedRiskUsd = stopDistancePips * pipValuePerLotUsd * recommendedLots

        return MultiCurrencyPipSizingResult(
            valid = true,
            reason = null,
            normalizedSymbol = bare.ifEmpty { raw },
            quoteCurrency = quoteCurrency,
            pipSize = pipSize,
            lotSize = lotSize,
            quoteToUsdRate = quoteToUsdRate,
            pipValuePerUnitUsd = pipValuePerUnitUsd,
            pipValuePerLotUsd = pipValuePerLotUsd,
            stopDistancePips = stopDistancePips,
            riskBudgetUsd = riskBudgetUsd,
            recommendedUnits = recommendedUnits,
            recommendedLots = recommendedLots,
            positionNotionalUsd = positionNotionalUsd,
            verifiedRiskUsd = verifiedRiskUsd,
        )
    }
}
