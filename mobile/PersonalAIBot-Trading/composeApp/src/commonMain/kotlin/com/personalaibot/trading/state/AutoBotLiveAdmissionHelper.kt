package com.personalaibot.trading.state

import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs

/**
 * Pure live-market admission bridge for `AutoBotExecutionCoordinator` (Wave 100 Cycle 564).
 * Connects on-device Watchlist/Bar/Portfolio telemetry directly into the frozen 39-stage
 * [QuantPreTradeAdmission.evaluatePreTradeAdmission] pipeline (zero new `Strings` fields).
 */
internal object AutoBotLiveAdmissionHelper {
    data class Outcome(
        val allowed: Boolean,
        val rejectedStage: String?,
        val reason: String?,
        val evaluatedStagesCount: Int,
        val multiplier: Double,
        val adjustedNotionalUsd: Double,
        val adjustedRiskUsd: Double,
        val gapShockBand: String?,
        val quoteStalenessBand: String?,
        val signalFreshnessBand: String?,
        val volumeParticipationBand: String?,
        val orderChurnBand: String?,
        val positionHoldBand: String?,
        val sectorClusterBand: String?,
        val directionalBetaBand: String?,
        val atrShockBand: String?,
        val spreadVelocityBand: String?,
        val slippageBudgetBand: String?,
        val volTargetBand: String?,
        val marginBufferBand: String?,
        val tailCvarBand: String?,
        val weekendGapBand: String?,
        val fillLatencyBand: String?,
        val fundingCarryBand: String?,
        val carryBand: String?,
        val depthImpactBand: String?,
        val sessionLiquidityBand: String?,
        val drawdownVelocityBand: String?,
        val lossStreakBand: String?,
    )

    fun evaluate(
        cur: TradingUiState,
        bias: String,
        notionalUsd: Double,
        slPct: Double,
        tpPct: Double,
        atrPct: Double,
        nowMs: Long,
        baselineSpreadsBps: List<Double> = emptyList(),
        realizedAnnualVolPct: Double? = null,
        marginLeverage: Double = 1.0,
        lastFillLatencyMs: Double? = null,
        fundingRateBpsPer8h: Double? = null,
        topOfBookDepthUsd: Double? = null,
        expectedHoldHours: Double = 24.0,
    ): Outcome? {
        if (bias == "neutral" || !notionalUsd.isFinite() || notionalUsd <= 0.0 || !cur.activePrice.isFinite() || cur.activePrice <= 0.0) return null

        val upperSym = cur.activeDisplaySymbol.trim().uppercase()
        val assetClass = when {
            upperSym.endsWith("USDT") || upperSym.contains("BTC") || upperSym.contains("ETH") -> "crypto"
            upperSym.contains("XAU") || upperSym.contains("XAG") -> "metals"
            upperSym.contains("EUR") || upperSym.contains("GBP") || upperSym.contains("JPY") || upperSym.startsWith("FX:") -> "fx"
            else -> "equity"
        }

        val matched = cur.watchlist.firstOrNull {
            it.symbol.equals(cur.activeSymbol, ignoreCase = true) ||
                it.displayTitle.equals(cur.activeDisplaySymbol, ignoreCase = true)
        }
        val bid = matched?.bid?.takeIf { it.isFinite() && it > 0.0 }
        val ask = matched?.ask?.takeIf { it.isFinite() && bid != null && it >= bid }
        val spreadBps = if (bid != null && ask != null) {
            val mid = (bid / 2.0) + (ask / 2.0)
            if (mid.isFinite() && mid > 0.0) {
                (((ask - bid) / mid) * 10_000.0)
                    .takeIf { it.isFinite() && it >= 0.0 }
                    ?.let { if (it == 0.0) 0.0 else it }
            } else {
                null
            }
        } else {
            null
        }

        val lastBar = cur.bars.lastOrNull()
        val prevBar = if (cur.bars.size >= 2) cur.bars[cur.bars.size - 2] else null
        val atrValue = if (atrPct.isFinite() && atrPct > 0.0) cur.activePrice * (atrPct / 100.0) else cur.activePrice * 0.01
        val openPx = lastBar?.open?.takeIf { it.isFinite() && it > 0.0 }
        val prevClosePx = prevBar?.close?.takeIf { it.isFinite() && it > 0.0 }
        val barDollarVol = lastBar?.let { bar ->
            if (bar.close.isFinite() && bar.close > 0.0 && bar.volume.isFinite() && bar.volume > 0.0) {
                (bar.close * bar.volume).takeIf { it.isFinite() && it > 0.0 }
            } else {
                null
            }
        }
        val safeNowMs = if (nowMs > 0L) nowMs else 0L
        val maxNtpSkewMs = 5_000L
        fun normalizeLiveTsMs(raw: Long?): Long? {
            if (raw == null || raw <= 0L) return null
            val ms = if (raw in 1L..999_999_999_999L) raw * 1_000L else raw
            return when {
                ms <= safeNowMs -> ms
                ms - safeNowMs <= maxNtpSkewMs -> safeNowMs
                else -> null
            }
        }
        val signalTsMs = normalizeLiveTsMs(lastBar?.time)

        val safeEquity = cur.equity.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        val dailyLimit = cur.riskGuardrails.maxDailyLossUsd.takeIf { it.isFinite() && it > 0.0 }
            ?: QuantPaperEngine.DAILY_LOSS_LIMIT_USD
        val rawDailyStart = safeEquity + maxOf(0.0, dailyLimit - cur.riskHud.dailyHeadroom)
        val safeDailyStartEquity = rawDailyStart.takeIf { it.isFinite() && it > 0.0 } ?: safeEquity
        val utcDayStart = (safeNowMs / 86_400_000L) * 86_400_000L
        val elapsedHours = maxOf(0.25, (safeNowMs - utcDayStart) / 3_600_000.0)

        val safeQuoteTs = normalizeLiveTsMs(cur.lastWatchlistSyncMs)
        val quoteTs = safeQuoteTs ?: safeNowMs
        val closedPnls: List<Double> = cur.journal.recentClosedTrades
            .map { it.netPnlUsd }
            .filter { it.isFinite() }
            .map { if (it == 0.0) 0.0 else it }
        val churnEntries = buildList {
            for (t in cur.journal.recentClosedTrades) {
                val sym = t.symbol.trim()
                if (sym.isEmpty()) continue
                val ts = t.openedAtMs.takeIf { it > 0L && it <= safeNowMs }
                    ?: t.closedAtMs.takeIf { it > 0L && it <= safeNowMs }
                    ?: continue
                add(OrderChurnEntry(symbol = sym, timestampMs = ts.toDouble()))
            }
            for (p in cur.positions) {
                if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) continue
                val sym = p.symbol.trim()
                if (sym.isEmpty()) continue
                val ts = p.openedAtMs.takeIf { it > 0L && it <= safeNowMs } ?: continue
                add(OrderChurnEntry(symbol = sym, timestampMs = ts.toDouble()))
            }
        }
        val openHoldRecords = cur.positions.mapNotNull { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) return@mapNotNull null
            val sym = p.symbol.trim()
            if (sym.isEmpty()) return@mapNotNull null
            val ts = p.openedAtMs.takeIf { it > 0L && it <= safeNowMs } ?: return@mapNotNull null
            OpenPositionHoldRecord(symbol = sym, side = p.side, openedAtMs = ts.toDouble())
        }
        fun classifyCluster(rawSym: String): String {
            val u = rawSym.trim().uppercase()
            if (u.isEmpty()) return "US_EQUITY"
            return when {
                u.endsWith("USDT") || u.contains("BTC") || u.contains("ETH") || u.contains("SOL") -> "CRYPTO_MAJOR"
                u.contains("XAU") || u.contains("XAG") || u.contains("GOLD") || u.contains("SILVER") -> "METALS"
                u.contains("EUR") || u.contains("GBP") || u.contains("JPY") || u.contains("AUD") || u.contains("CAD") || u.contains("CHF") || u.contains("NZD") || u.startsWith("FX:") -> "FX_G10"
                else -> "US_EQUITY"
            }
        }
        fun resolveBeta(cluster: String): Double = when (cluster) {
            "CRYPTO_MAJOR" -> 1.6
            "METALS" -> 0.6
            "FX_G10" -> 0.4
            else -> 1.0
        }.takeIf { it.isFinite() && it > 0.0 } ?: 1.0
        val activeCluster = classifyCluster(cur.activeDisplaySymbol)
        val candidateBeta = resolveBeta(activeCluster)
        val sectorPositions = cur.positions.mapNotNull { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) return@mapNotNull null
            val sym = p.symbol.trim()
            if (sym.isEmpty()) return@mapNotNull null
            val rawNotional = abs(p.marketValue)
            if (!rawNotional.isFinite() || rawNotional <= 0.0) null
            else SectorClusterPosition(cluster = classifyCluster(sym), notionalUsd = rawNotional)
        }
        val betaPositions = cur.positions.mapNotNull { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) return@mapNotNull null
            val sym = p.symbol.trim()
            if (sym.isEmpty()) return@mapNotNull null
            val rawNotional = abs(p.marketValue)
            if (!rawNotional.isFinite() || rawNotional <= 0.0) return@mapNotNull null
            val normSide = if (p.side.trim().equals("short", ignoreCase = true)) "short" else "long"
            DirectionalBetaPosition(notionalUsd = rawNotional, side = normSide, beta = resolveBeta(classifyCluster(sym)))
        }

        val slPrice = if (bias == "long") cur.activePrice * (1.0 - slPct / 100.0) else cur.activePrice * (1.0 + slPct / 100.0)
        val tpPrice = if (bias == "long") cur.activePrice * (1.0 + tpPct / 100.0) else cur.activePrice * (1.0 - tpPct / 100.0)

        val baselineAtrs = buildList {
            if (cur.bars.size >= 4) {
                val endExclusive = cur.bars.size - 1
                val startIdx = maxOf(1, endExclusive - 14)
                for (i in startIdx until endExclusive) {
                    val prevC = cur.bars[i - 1].close
                    val b = cur.bars[i]
                    if (prevC.isFinite() && prevC > 0.0 && b.high.isFinite() && b.low.isFinite() && b.high > 0.0 && b.low > 0.0 && b.high >= b.low) {
                        val tr = maxOf(b.high - b.low, abs(b.high - prevC), abs(b.low - prevC))
                        if (tr.isFinite() && tr > 0.0) add(tr)
                    }
                }
            }
        }
        val cleanBaselineSpreads = baselineSpreadsBps.filter { it.isFinite() && it > 0.0 }
        val baseSlippageBps = when (assetClass) {
            "crypto" -> 3.0
            "metals" -> 2.5
            "fx" -> 1.0
            else -> 2.0
        }
        val halfSpreadBps = if (spreadBps != null && spreadBps.isFinite() && spreadBps > 0.0) {
            (spreadBps / 2.0).takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
        } else {
            0.0
        }
        val estSideSlippageBps = maxOf(baseSlippageBps, halfSpreadBps)
        val expectedTpEdgeBps = if (tpPct.isFinite() && tpPct > 0.0) {
            (tpPct * 100.0).takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        } else {
            0.0
        }
        val cleanRealizedVolPct = realizedAnnualVolPct?.takeIf { it.isFinite() && it > 0.0 }
        val safeLev = if (marginLeverage.isFinite() && marginLeverage >= 1.0) marginLeverage else 1.0
        val existingGrossNotionalUsd = cur.positions.sumOf { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6 || p.symbol.isBlank()) 0.0
            else abs(p.marketValue).takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        }
        val postOrderMarginUsedUsd = (existingGrossNotionalUsd + notionalUsd) / safeLev
        val derivedLiqPrice = if (bias == "long") cur.activePrice * 0.5 else cur.activePrice * 1.5
        val closedReturnsPct = cur.journal.recentClosedTrades
            .map { it.returnPct }
            .filter { it.isFinite() }
            .map { if (it == 0.0) 0.0 else it }

        val res = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            PreTradeAdmissionInput(
                symbol = cur.activeDisplaySymbol,
                side = bias,
                timeframe = cur.activeTimeframe,
                entryPrice = cur.activePrice,
                stopLossPrice = slPrice,
                takeProfitPrice = tpPrice,
                proposedNotionalUsd = notionalUsd,
                equity = safeEquity,
                dailyStartEquity = safeDailyStartEquity,
                intradayHighWaterMark = maxOf(safeEquity, safeDailyStartEquity),
                dailyLossLimitUsd = dailyLimit,
                baseRiskPerTradePct = cur.riskGuardrails.riskPerTradePct,
                sessionStartMs = utcDayStart,
                nowMs = safeNowMs,
                quoteTimestampMs = quoteTs,
                bid = bid,
                ask = ask,
                spreadBps = spreadBps,
                prevClose = prevClosePx,
                openPrice = openPx,
                positions = cur.positions.mapNotNull {
                    if (!it.quantity.isFinite() || abs(it.quantity) <= 1e-6) null
                    else {
                        val sym = it.symbol.trim()
                        if (sym.isEmpty()) null
                        else {
                            val nv = abs(it.marketValue)
                            if (!nv.isFinite() || nv <= 0.0) null
                            else PortfolioExposurePosition(symbol = sym, side = if (it.side.trim().equals("short", ignoreCase = true)) "short" else "long", notionalUsd = nv)
                        }
                    }
                },
                atrValue = atrValue,
                profitTargetPct = null,
                sessionLiquidity = SessionLiquidityGuard.Input(assetClass = assetClass, nowMs = safeNowMs.toDouble()),
                drawdownVelocity = if (safeEquity > 0.0) {
                    DrawdownVelocityGuard.Input(
                        peakEquity = maxOf(safeEquity, safeDailyStartEquity),
                        currentEquity = safeEquity,
                        elapsedHours = elapsedHours,
                    )
                } else {
                    null
                },
                lossStreak = if (closedPnls.isNotEmpty()) LossStreakInput(closedTradePnls = closedPnls, nowMs = safeNowMs) else null,
                gapShock = if (
                    openPx != null && openPx.isFinite() && openPx > 0.0 &&
                    prevClosePx != null && prevClosePx.isFinite() && prevClosePx > 0.0 &&
                    atrValue.isFinite() && atrValue > 0.0
                ) {
                    GapShockGuard.Input(openPrice = openPx, prevClose = prevClosePx, atr = atrValue)
                } else {
                    null
                },
                quoteStaleness = safeQuoteTs?.let {
                    QuoteStalenessGuard.Input(nowMs = safeNowMs.toDouble(), quoteMs = it.toDouble())
                },
                signalFreshness = signalTsMs?.let {
                    SignalFreshnessInput(signalTimestampMs = it.toDouble(), nowMs = safeNowMs.toDouble())
                },
                volumeParticipation = barDollarVol?.let {
                    VolumeParticipationInput(orderNotionalUsd = notionalUsd, rollingBarDollarVolumeUsd = it)
                },
                orderChurn = if (churnEntries.isNotEmpty()) {
                    OrderChurnInput(symbol = cur.activeDisplaySymbol, nowMs = safeNowMs.toDouble(), recentEntries = churnEntries)
                } else {
                    null
                },
                positionHold = if (openHoldRecords.isNotEmpty()) {
                    PositionHoldInput(symbol = cur.activeDisplaySymbol, side = bias, nowMs = safeNowMs.toDouble(), openPositions = openHoldRecords)
                } else {
                    null
                },
                sectorCluster = SectorClusterInput(
                    equity = safeEquity,
                    activeCluster = activeCluster,
                    existingPositions = sectorPositions,
                    candidateNotionalUsd = notionalUsd,
                ),
                directionalBeta = DirectionalBetaInput(
                    equity = safeEquity,
                    existingPositions = betaPositions,
                    candidateNotionalUsd = notionalUsd,
                    candidateSide = bias,
                    candidateBeta = candidateBeta,
                ),
                atrShock = if (atrValue.isFinite() && atrValue > 0.0 && baselineAtrs.isNotEmpty()) {
                    AtrShockInput(currentAtr = atrValue, baselineAtrs = baselineAtrs)
                } else {
                    null
                },
                spreadVelocity = if (spreadBps != null && spreadBps.isFinite() && spreadBps > 0.0 && cleanBaselineSpreads.isNotEmpty()) {
                    SpreadVelocityGuardInput(liveSpreadBps = spreadBps, baselineSpreadsBps = cleanBaselineSpreads)
                } else {
                    null
                },
                slippageBudget = if (expectedTpEdgeBps > 0.0) {
                    SlippageBudgetInput(
                        entrySlippageBps = estSideSlippageBps,
                        exitSlippageBps = estSideSlippageBps,
                        expectedTpEdgeBps = expectedTpEdgeBps,
                        roundTripFeeBps = 8.0,
                    )
                } else {
                    null
                },
                volTarget = cleanRealizedVolPct?.let {
                    VolTargetScalerInput(realizedAnnualVolPct = it)
                },
                marginBuffer = if (
                    safeEquity > 0.0 &&
                    cur.activePrice.isFinite() &&
                    cur.activePrice > 0.0 &&
                    slPrice.isFinite() &&
                    slPrice > 0.0 &&
                    postOrderMarginUsedUsd.isFinite() &&
                    postOrderMarginUsedUsd >= 0.0 &&
                    derivedLiqPrice.isFinite() &&
                    derivedLiqPrice > 0.0
                ) {
                    MarginBufferInput(
                        postOrderMarginUsedUsd = postOrderMarginUsedUsd,
                        equityUsd = safeEquity,
                        entryPrice = cur.activePrice,
                        liquidationPrice = derivedLiqPrice,
                        stopLossPrice = slPrice,
                        side = bias,
                    )
                } else {
                    null
                },
                tailCvar = if (closedReturnsPct.isNotEmpty()) {
                    TailCvarInput(returnsPct = closedReturnsPct)
                } else {
                    null
                },
                weekendGap = WeekendGapInput(
                    nowMs = safeNowMs,
                    symbol = cur.activeDisplaySymbol,
                    assetClass = assetClass,
                ),
                fillLatency = lastFillLatencyMs?.takeIf { it.isFinite() && it >= 0.0 }?.let { rawMs ->
                    FillLatencyGuard.Input(
                        fillLatencyMs = if (rawMs == 0.0) 0.0 else rawMs,
                        realizedSlippageBps = if (estSideSlippageBps.isFinite() && estSideSlippageBps >= 0.0) estSideSlippageBps else 0.0,
                    )
                },
                fundingCarry = fundingRateBpsPer8h?.takeIf { it.isFinite() }?.let { raw ->
                    val rate = if (raw == 0.0) 0.0 else raw
                    FundingCarryGuard.Input(side = bias, signedRateBpsPer8h = rate)
                },
                carryCost = if (fundingRateBpsPer8h != null && fundingRateBpsPer8h.isFinite() && expectedTpEdgeBps > 0.0) {
                    val rate = if (fundingRateBpsPer8h == 0.0) 0.0 else fundingRateBpsPer8h
                    val safeHold = if (expectedHoldHours.isFinite() && expectedHoldHours >= 0.0) {
                        expectedHoldHours.coerceAtMost(24.0 * 365.0)
                    } else {
                        24.0
                    }
                    CarryCostGuardInput(
                        assetClass = assetClass,
                        side = bias,
                        expectedHoldHours = safeHold,
                        expectedTpBps = expectedTpEdgeBps,
                        fundingRateBpsPer8h = rate,
                    )
                } else {
                    null
                },
                depthImpact = topOfBookDepthUsd?.takeIf { it.isFinite() && it > 0.0 && notionalUsd.isFinite() && notionalUsd > 0.0 }?.let { depthUsd ->
                    DepthImpactGuardInput(
                        tier = if (activeCluster == "CRYPTO_MAJOR" || activeCluster == "FX_G10") "TIER_1" else "TIER_2",
                        orderNotionalUsd = notionalUsd,
                        topOfBookDepthUsd = depthUsd,
                        orderType = "market",
                        halfSpreadBps = if (estSideSlippageBps.isFinite() && estSideSlippageBps >= 0.0) estSideSlippageBps else 0.0,
                    )
                },
            ),
        )

        val mult = res.effectiveRiskMultiplier
        val adjustedNotional = if (res.allowed && mult > 0.0 && mult < 0.999) {
            maxOf(0.0, notionalUsd * mult)
        } else {
            notionalUsd
        }
        val adjustedRisk = adjustedNotional * (slPct / 100.0)

        return Outcome(
            allowed = res.allowed,
            rejectedStage = res.rejectedStage,
            reason = res.reason,
            evaluatedStagesCount = res.evaluatedStages.size,
            multiplier = mult,
            adjustedNotionalUsd = adjustedNotional,
            adjustedRiskUsd = adjustedRisk,
            gapShockBand = res.gapShockBand,
            quoteStalenessBand = res.quoteStalenessBand,
            signalFreshnessBand = res.signalFreshnessBand,
            volumeParticipationBand = res.volumeParticipationBand,
            orderChurnBand = res.orderChurnBand,
            positionHoldBand = res.positionHoldBand,
            sectorClusterBand = res.sectorClusterBand,
            directionalBetaBand = res.directionalBetaBand,
            atrShockBand = res.atrShockBand,
            spreadVelocityBand = res.spreadVelocityBand,
            slippageBudgetBand = res.slippageBudgetBand,
            volTargetBand = res.volTargetBand,
            marginBufferBand = res.marginBufferBand,
            tailCvarBand = res.tailCvarBand,
            weekendGapBand = res.weekendGapBand,
            fillLatencyBand = res.fillLatencyBand,
            fundingCarryBand = res.fundingCarryBand,
            carryBand = res.carryBand,
            depthImpactBand = res.depthImpactBand,
            sessionLiquidityBand = res.sessionLiquidityBand,
            drawdownVelocityBand = res.drawdownVelocityBand,
            lossStreakBand = res.lossStreakBand,
        )
    }

    fun formatBlockSummary(outcome: Outcome, isTh: Boolean): String {
        val stage = outcome.rejectedStage ?: "ADMISSION"
        val why = outcome.reason ?: "blocked"
        return if (isTh) {
            "ถูกบล็อกโดยด่านความเสี่ยง $stage ($why)"
        } else {
            "Blocked by admission $stage ($why)"
        }
    }

    fun formatTaperSuffix(outcome: Outcome): String {
        if (!outcome.allowed || outcome.multiplier >= 0.999) return ""
        return " [admit=${formatPrice(outcome.multiplier, 2)}x/${outcome.evaluatedStagesCount}s]"
    }
}
