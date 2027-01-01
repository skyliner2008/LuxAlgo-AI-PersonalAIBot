package com.personalaibot.trading.state

import kotlin.math.abs

data class ScaledSlippageResult(
    val assetClass: String,
    val baseSlippageBps: Double,
    val spreadMultiple: Double,
    val spreadEscalationBps: Double,
    val participationRatio: Double,
    val liquidityImpactBps: Double,
    val rawTotalSlippageBps: Double,
    val effectiveSlippageBps: Double,
    val maxSlippageBps: Double,
    val capped: Boolean,
    val adjustedFillPrice: Double?,
)

data class CircuitBreakerResult(
    val blocked: Boolean,
    val reason: String?,
    val cooldownRemainingMs: Long,
)

data class OrderIntentRecord(
    val symbol: String,
    val side: String,
    val price: Double,
    val timestampMs: Long,
    val clientIntentId: String? = null,
)

data class OrderRateLimitResult(
    val allowed: Boolean,
    val reason: String?,
    val normalizedSymbol: String,
    val symbolOrdersInWindow: Int,
    val retryAfterMs: Long,
)

data class PortfolioExposurePosition(
    val symbol: String,
    val side: String,
    val notionalUsd: Double,
)

data class PortfolioCorrelationGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val targetCluster: String,
    val currentGrossExposureUsd: Double,
    val projectedGrossExposureUsd: Double,
    val maxGrossExposureUsd: Double,
    val currentClusterExposureUsd: Double,
    val projectedClusterExposureUsd: Double,
    val maxClusterExposureUsd: Double,
    val sameSideClusterPositions: Int,
)

/**
 * Pure scaled-slippage, correlation-cluster, circuit-breaker, and order rate-limit/idempotency
 * helpers extracted from `QuantRiskGuards.kt` (Wave 72, Cycle 421) so both files stay `< 680` lines.
 */
internal object QuantCorrelationAndOrderGuards {
    private val CLUSTER_FX_ANTI_USD = setOf("EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "EURUSDT", "GBPUSDT")
    private val CLUSTER_FX_LONG_USD = setOf("USDJPY", "USDCHF", "USDCAD", "USDTHB", "USDSGD", "USDCNH")
    private val CLUSTER_CRYPTO_MAJOR = setOf(
        "BTC", "ETH", "SOL", "BNB", "AVAX", "ADA", "XRP", "DOGE", "MATIC", "POL",
        "DOT", "LINK", "LTC", "BCH", "SUI", "TON", "ARB", "OP", "NEAR", "TRX",
    )
    private val CLUSTER_METALS = setOf(
        "XAU", "XAG", "GOLD", "SILVER", "XPT", "XPD", "GLD", "SLV", "GC", "GC1", "SI", "SI1",
    )
    private val CLUSTER_US_TECH_MEGA = setOf(
        "NVDA", "AMD", "AVGO", "TSM", "SMCI", "INTC", "MU", "QCOM", "ARM",
        "AAPL", "MSFT", "GOOG", "GOOGL", "META", "AMZN", "TSLA", "NFLX",
        "QQQ", "TQQQ", "SOXL", "XLK", "SMH",
    )
    private val CLUSTER_US_INDEX = setOf(
        "SPY", "SPX", "SP500", "ES", "ES1", "IVV", "VOO", "DIA", "DJI", "IWM", "RUT", "NQ", "NQ1", "VTI",
    )
    private val CLUSTER_ENERGY = setOf(
        "WTI", "USO", "CL", "CL1", "USOIL", "UKOIL", "BRENT", "XOM", "CVX", "XLE", "NG", "UNG",
    )
    private val CLUSTER_THAI_SET = setOf(
        "PTT", "PTTEP", "PTTGC", "AOT", "DELTA", "ADVANC", "KBANK", "SCB", "BBL",
        "CPALL", "GULF", "BDMS", "SCC", "SET", "SET50", "TDEX",
    )
    private val QUOTE_SUFFIXES = listOf("USDT", "USDC", "BUSD", "PERP", "USD")
    private val BK_SUFFIX_REGEX = Regex("\\.(BK|BKK)$")
    private val SYMBOL_SEP_REGEX = Regex("[/\\-_!\\s]")
    private val HIDDEN_CHARS_REGEX = Regex("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    /** Exact parity with Web `computeScaledSlippage`. */
    fun computeScaledSlippage(
        symbol: String,
        price: Double?,
        side: String?,
        spreadBps: Double?,
        baselineSpreadBps: Double?,
        orderNotionalUsd: Double?,
        rollingBarNotionalUsd: Double?,
        spreadWeight: Double,
        impactCoeffBps: Double,
        maxSlippageBps: Double,
    ): ScaledSlippageResult {
        val assetClass = QuantRiskGuards.resolveLiquidityAssetClass(symbol)
        val baseSlippageBps = QuantRiskGuards.resolveAssetSlippageBps(symbol)
        val safeWeight = if (spreadWeight.isFinite() && spreadWeight >= 0.0) spreadWeight else QuantRiskGuards.DEFAULT_SPREAD_SLIPPAGE_WEIGHT
        val safeImpactCoeff = if (impactCoeffBps.isFinite() && impactCoeffBps >= 0.0) impactCoeffBps else QuantRiskGuards.DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS
        val safeMax = if (maxSlippageBps.isFinite() && maxSlippageBps > 0.0) maxSlippageBps else QuantRiskGuards.MAX_SCALED_SLIPPAGE_BPS
        val refSpread = if (baselineSpreadBps != null && baselineSpreadBps.isFinite() && baselineSpreadBps > 0.0) baselineSpreadBps else baseSlippageBps
        val spreadMultiple = if (spreadBps != null && spreadBps.isFinite() && spreadBps > 0.0 && refSpread > 0.0) spreadBps / refSpread else 1.0
        val spreadEscalationBps = if (spreadMultiple > 1.0) baseSlippageBps * (spreadMultiple - 1.0) * safeWeight else 0.0
        val participationRatio = if (
            orderNotionalUsd != null && rollingBarNotionalUsd != null &&
            orderNotionalUsd.isFinite() && rollingBarNotionalUsd.isFinite() &&
            orderNotionalUsd > 0.0 && rollingBarNotionalUsd > 0.0
        ) {
            orderNotionalUsd / rollingBarNotionalUsd
        } else {
            0.0
        }
        val liquidityImpactBps = participationRatio * safeImpactCoeff
        val rawTotal = baseSlippageBps + spreadEscalationBps + liquidityImpactBps
        val effective = rawTotal.coerceIn(0.0, safeMax)
        val capped = rawTotal > safeMax + 1e-9
        val adjustedFill = if (price != null && price.isFinite() && price > 0.0 && side != null) {
            QuantRiskGuards.applySlippageToFillPrice(price, side, effective)
        } else {
            null
        }
        return ScaledSlippageResult(
            assetClass = assetClass,
            baseSlippageBps = baseSlippageBps,
            spreadMultiple = spreadMultiple,
            spreadEscalationBps = spreadEscalationBps,
            participationRatio = participationRatio,
            liquidityImpactBps = liquidityImpactBps,
            rawTotalSlippageBps = rawTotal,
            effectiveSlippageBps = effective,
            maxSlippageBps = safeMax,
            capped = capped,
            adjustedFillPrice = adjustedFill,
        )
    }

    /** Exact parity with Web `resolveCorrelationCluster`. */
    fun resolveCorrelationCluster(rawSymbol: String): String {
        val trimmed = rawSymbol.replace(HIDDEN_CHARS_REGEX, "").trim().uppercase()
        if (trimmed.isEmpty()) return ""
        val isThaiSet = trimmed.startsWith("SET:") || trimmed.endsWith(".BK") || trimmed.endsWith(".BKK")
        val colonIdx = trimmed.lastIndexOf(':')
        val afterColon = if (colonIdx >= 0) trimmed.substring(colonIdx + 1) else trimmed
        val noBk = afterColon.replace(BK_SUFFIX_REGEX, "")
        val compact = noBk.replace(SYMBOL_SEP_REGEX, "")

        if (compact in CLUSTER_FX_ANTI_USD) return "FX_ANTI_USD"
        if (compact in CLUSTER_FX_LONG_USD) return "FX_LONG_USD"
        if (isThaiSet) return "THAI_SET"

        var base = compact
        for (suffix in QUOTE_SUFFIXES) {
            if (base.endsWith(suffix) && base.length - suffix.length >= 2) {
                base = base.substring(0, base.length - suffix.length)
                break
            }
        }
        return when {
            base in CLUSTER_CRYPTO_MAJOR -> "CRYPTO_MAJOR"
            base in CLUSTER_METALS -> "METALS"
            base in CLUSTER_US_TECH_MEGA -> "US_TECH_MEGA"
            base in CLUSTER_US_INDEX -> "US_INDEX"
            base in CLUSTER_ENERGY -> "ENERGY"
            base in CLUSTER_THAI_SET -> "THAI_SET"
            else -> base
        }
    }

    /** Exact parity with Web `evaluatePortfolioCorrelationGuard`. */
    fun evaluatePortfolioCorrelationGuard(
        equity: Double,
        symbol: String,
        side: String,
        proposedNotionalUsd: Double,
        positions: List<PortfolioExposurePosition>,
        maxGrossExposurePct: Double,
        maxClusterExposurePct: Double,
        maxSameSideClusterPositions: Int,
    ): PortfolioCorrelationGuardResult {
        val safeEquity = if (equity.isFinite() && equity > 0.0) equity else 0.0
        val cleanProposed = if (proposedNotionalUsd.isFinite() && proposedNotionalUsd > 0.0) proposedNotionalUsd else 0.0
        val cleanSide = side.replace(HIDDEN_CHARS_REGEX, "").trim().lowercase()
        val targetCluster = resolveCorrelationCluster(symbol)
        val maxGrossExposureUsd = if (maxGrossExposurePct.isFinite() && maxGrossExposurePct > 0.0) {
            safeEquity * (maxGrossExposurePct / 100.0)
        } else Double.POSITIVE_INFINITY
        val maxClusterExposureUsd = if (maxClusterExposurePct.isFinite() && maxClusterExposurePct > 0.0) {
            safeEquity * (maxClusterExposurePct / 100.0)
        } else Double.POSITIVE_INFINITY

        var currentGrossExposureUsd = 0.0
        var currentClusterExposureUsd = 0.0
        var sameSideClusterPositions = 0
        for (pos in positions) {
            if (!pos.notionalUsd.isFinite() || abs(pos.notionalUsd) <= 1e-6) continue
            val absNotional = abs(pos.notionalUsd)
            currentGrossExposureUsd += absNotional
            val posSide = pos.side.replace(HIDDEN_CHARS_REGEX, "").trim().lowercase()
            if (targetCluster.isNotEmpty() &&
                resolveCorrelationCluster(pos.symbol) == targetCluster &&
                posSide == cleanSide
            ) {
                sameSideClusterPositions += 1
                currentClusterExposureUsd += absNotional
            }
        }

        val projectedGrossExposureUsd = currentGrossExposureUsd + cleanProposed
        val projectedClusterExposureUsd = currentClusterExposureUsd + cleanProposed

        val reason = if (cleanProposed > 0.0) {
            when {
                maxGrossExposureUsd.isFinite() && projectedGrossExposureUsd > maxGrossExposureUsd + 1e-6 -> "PORTFOLIO_GROSS_EXPOSURE_CAP"
                maxClusterExposureUsd.isFinite() && projectedClusterExposureUsd > maxClusterExposureUsd + 1e-6 -> "CORRELATED_EXPOSURE_CAP"
                maxSameSideClusterPositions > 0 && sameSideClusterPositions >= maxSameSideClusterPositions -> "CORRELATED_CLUSTER_CONFLICT"
                else -> null
            }
        } else null

        return PortfolioCorrelationGuardResult(
            allowed = reason == null,
            reason = reason,
            targetCluster = targetCluster,
            currentGrossExposureUsd = currentGrossExposureUsd,
            projectedGrossExposureUsd = projectedGrossExposureUsd,
            maxGrossExposureUsd = maxGrossExposureUsd,
            currentClusterExposureUsd = currentClusterExposureUsd,
            projectedClusterExposureUsd = projectedClusterExposureUsd,
            maxClusterExposureUsd = maxClusterExposureUsd,
            sameSideClusterPositions = sameSideClusterPositions,
        )
    }

    /** Exact parity with Web `countConsecutiveLosses` (`1e-9` breakeven stops the streak). */
    fun countConsecutiveLosses(recentNetPnlsNewestFirst: List<Double>): Int {
        var streak = 0
        for (pnl in recentNetPnlsNewestFirst) {
            if (!pnl.isFinite()) continue
            if (pnl < -1e-9) streak += 1
            else break
        }
        return streak
    }

    /** Exact parity with Web `evaluateCircuitBreaker` (daily loss priority + consecutive-loss cooldown). */
    fun evaluateCircuitBreaker(
        equity: Double,
        dailyStartEquity: Double,
        dailyLossLimitUsd: Double,
        consecutiveLosses: Int,
        maxConsecutiveLosses: Int,
        lastLossAtMs: Long,
        nowMs: Long,
        cooldownMs: Long,
    ): CircuitBreakerResult {
        val dailyLoss = (dailyStartEquity - equity).coerceAtLeast(0.0)
        if (dailyLossLimitUsd.isFinite() && dailyLossLimitUsd > 0.0 && dailyLoss >= dailyLossLimitUsd) {
            return CircuitBreakerResult(blocked = true, reason = "DAILY_LOSS_LIMIT", cooldownRemainingMs = 0L)
        }
        if (maxConsecutiveLosses > 0 && consecutiveLosses >= maxConsecutiveLosses) {
            if (lastLossAtMs > 0L && cooldownMs > 0L) {
                val elapsed = (nowMs - lastLossAtMs).coerceAtLeast(0L)
                if (elapsed < cooldownMs) {
                    return CircuitBreakerResult(
                        blocked = true,
                        reason = "CONSECUTIVE_LOSS_COOLDOWN",
                        cooldownRemainingMs = cooldownMs - elapsed,
                    )
                }
                return CircuitBreakerResult(blocked = false, reason = null, cooldownRemainingMs = 0L)
            }
            return CircuitBreakerResult(
                blocked = true,
                reason = "CONSECUTIVE_LOSS_COOLDOWN",
                cooldownRemainingMs = cooldownMs.coerceAtLeast(0L),
            )
        }
        return CircuitBreakerResult(blocked = false, reason = null, cooldownRemainingMs = 0L)
    }

    private fun normalizeIntentSymbol(raw: String): String {
        val trimmed = raw.trim().uppercase()
        val colonIdx = trimmed.lastIndexOf(':')
        val bare = if (colonIdx >= 0) trimmed.substring(colonIdx + 1) else trimmed
        return bare.replace(SYMBOL_SEP_REGEX, "")
    }

    private fun normalizeIntentSide(raw: String): String = when (raw.trim().lowercase()) {
        "buy", "long" -> "buy"
        "sell", "short" -> "sell"
        else -> raw.trim().lowercase()
    }

    /** Exact parity with Web `evaluateOrderRateLimitAndIdempotency`. */
    fun evaluateOrderRateLimitAndIdempotency(
        symbol: String,
        side: String,
        price: Double,
        nowMs: Long,
        recentIntents: List<OrderIntentRecord>,
        clientIntentId: String?,
        maxOrdersPerWindow: Int,
        rateWindowMs: Long,
        dedupeWindowMs: Long,
        priceToleranceBps: Double,
    ): OrderRateLimitResult {
        val normSym = normalizeIntentSymbol(symbol)
        val normSide = normalizeIntentSide(side)
        val safeMax = maxOrdersPerWindow.coerceAtLeast(1)
        val safeRateWin = rateWindowMs.coerceAtLeast(1L)
        val safeDedupeWin = dedupeWindowMs.coerceAtLeast(1L)
        val safeTolRatio = if (priceToleranceBps.isFinite() && priceToleranceBps >= 0.0) {
            priceToleranceBps / 10_000.0
        } else {
            QuantRiskGuards.DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS / 10_000.0
        }
        val cleanIntentId = clientIntentId?.trim().orEmpty()

        var symbolOrdersInWindow = 0
        var oldestSymTs = Long.MAX_VALUE

        for (rec in recentIntents) {
            if (rec.timestampMs > nowMs) continue
            val elapsed = nowMs - rec.timestampMs
            val recId = rec.clientIntentId?.trim().orEmpty()
            if (cleanIntentId.isNotEmpty() && recId.isNotEmpty() && cleanIntentId == recId && elapsed < safeDedupeWin) {
                return OrderRateLimitResult(
                    allowed = false,
                    reason = "DUPLICATE_CLIENT_INTENT_ID",
                    normalizedSymbol = normSym,
                    symbolOrdersInWindow = symbolOrdersInWindow,
                    retryAfterMs = (safeDedupeWin - elapsed).coerceAtLeast(0L),
                )
            }
            if (normalizeIntentSymbol(rec.symbol) != normSym) continue
            if (elapsed < safeDedupeWin && normalizeIntentSide(rec.side) == normSide && rec.price.isFinite() && price.isFinite() && price > 0.0) {
                val relDiff = abs(rec.price - price) / maxOf(1e-9, abs(price))
                if (relDiff <= safeTolRatio + 1e-12) {
                    return OrderRateLimitResult(
                        allowed = false,
                        reason = "DUPLICATE_ORDER_INTENT",
                        normalizedSymbol = normSym,
                        symbolOrdersInWindow = symbolOrdersInWindow,
                        retryAfterMs = (safeDedupeWin - elapsed).coerceAtLeast(0L),
                    )
                }
            }
            if (elapsed < safeRateWin) {
                symbolOrdersInWindow += 1
                if (rec.timestampMs < oldestSymTs) oldestSymTs = rec.timestampMs
            }
        }

        if (symbolOrdersInWindow >= safeMax) {
            val retryMs = if (oldestSymTs < Long.MAX_VALUE) (oldestSymTs + safeRateWin - nowMs).coerceAtLeast(0L) else safeRateWin
            return OrderRateLimitResult(
                allowed = false,
                reason = "ORDER_RATE_LIMIT_EXCEEDED",
                normalizedSymbol = normSym,
                symbolOrdersInWindow = symbolOrdersInWindow,
                retryAfterMs = retryMs,
            )
        }
        return OrderRateLimitResult(
            allowed = true,
            reason = null,
            normalizedSymbol = normSym,
            symbolOrdersInWindow = symbolOrdersInWindow,
            retryAfterMs = 0L,
        )
    }
}
