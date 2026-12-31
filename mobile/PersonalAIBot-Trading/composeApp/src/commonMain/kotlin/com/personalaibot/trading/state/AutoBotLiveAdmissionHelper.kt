package com.personalaibot.trading.state

import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.formatPrice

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
        val normBias = AutoBotLiveTelemetryBuilder.cleanToken(bias).lowercase()
        if (
            (normBias != "long" && normBias != "short") ||
            !notionalUsd.isFinite() || notionalUsd <= 0.0 ||
            !cur.activePrice.isFinite() || cur.activePrice <= 0.0
        ) return null

        val cleanDisplaySymbol = AutoBotLiveTelemetryBuilder.cleanToken(cur.activeDisplaySymbol)
        val upperSym = cleanDisplaySymbol.uppercase()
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
            if (safeNowMs <= 0L || raw == null || raw <= 0L) return null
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
        val safeDailyHeadroom = cur.riskHud.dailyHeadroom.takeIf { it.isFinite() } ?: dailyLimit
        val rawDailyStart = safeEquity + maxOf(0.0, dailyLimit - safeDailyHeadroom)
        val safeDailyStartEquity = rawDailyStart.takeIf { it.isFinite() && it > 0.0 } ?: safeEquity
        val utcDayStart = (safeNowMs / 86_400_000L) * 86_400_000L
        val elapsedHours = maxOf(0.25, (safeNowMs - utcDayStart) / 3_600_000.0)

        val safeQuoteTs = normalizeLiveTsMs(cur.lastWatchlistSyncMs)
        val quoteTs = safeQuoteTs ?: safeNowMs
        val closedPnls: List<Double> = cur.journal.recentClosedTrades
            .map { it.netPnlUsd }
            .filter { it.isFinite() }
            .map { if (it == 0.0) 0.0 else it }
        val churnEntries = AutoBotLiveTelemetryBuilder.buildChurnEntries(cur, safeNowMs)
        val openHoldRecords = AutoBotLiveTelemetryBuilder.buildOpenHoldRecords(cur, safeNowMs)
        val activeCluster = AutoBotLiveTelemetryBuilder.classifyCluster(cleanDisplaySymbol)
        val candidateBeta = AutoBotLiveTelemetryBuilder.resolveBeta(activeCluster)
        val sectorPositions = AutoBotLiveTelemetryBuilder.buildSectorPositions(cur)
        val betaPositions = AutoBotLiveTelemetryBuilder.buildBetaPositions(cur)

        val slPrice = if (normBias == "long") cur.activePrice * (1.0 - slPct / 100.0) else cur.activePrice * (1.0 + slPct / 100.0)
        val tpPrice = if (normBias == "long") cur.activePrice * (1.0 + tpPct / 100.0) else cur.activePrice * (1.0 - tpPct / 100.0)

        val baselineAtrs = AutoBotLiveTelemetryBuilder.buildBaselineAtrs(cur)
            .filter { !atrValue.isFinite() || atrValue <= 0.0 || (atrValue / it).isFinite() }
        val cleanBaselineSpreads = baselineSpreadsBps.filter {
            it.isFinite() && it > 0.0 && (spreadBps == null || !spreadBps.isFinite() || (spreadBps / it).isFinite())
        }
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
        val existingGrossNotionalUsd = AutoBotLiveTelemetryBuilder.sumGrossNotionalUsd(cur)
        val rawPostOrderMarginUsedUsd = existingGrossNotionalUsd + notionalUsd
        val postOrderMarginUsedUsd = (if (rawPostOrderMarginUsedUsd.isFinite()) rawPostOrderMarginUsedUsd else Double.MAX_VALUE) / safeLev
        val derivedLiqPrice = if (normBias == "long") cur.activePrice * 0.5 else cur.activePrice * 1.5
        val closedReturnsPct = cur.journal.recentClosedTrades
            .map { it.returnPct }
            .filter { it.isFinite() }
            .map { if (it == 0.0) 0.0 else it }

        val cleanTimeframe = AutoBotLiveTelemetryBuilder.cleanToken(cur.activeTimeframe).ifBlank { "15m" }
        val res = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            PreTradeAdmissionInput(
                symbol = cleanDisplaySymbol,
                side = normBias,
                timeframe = cleanTimeframe,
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
                positions = AutoBotLiveTelemetryBuilder.buildExposurePositions(cur),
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
                    atrValue.isFinite() && atrValue > 0.0 &&
                    ((openPx - prevClosePx) / atrValue).isFinite()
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
                volumeParticipation = barDollarVol?.takeIf { (notionalUsd / it).isFinite() }?.let {
                    VolumeParticipationInput(orderNotionalUsd = notionalUsd, rollingBarDollarVolumeUsd = it)
                },
                orderChurn = if (churnEntries.isNotEmpty()) {
                    OrderChurnInput(symbol = cleanDisplaySymbol, nowMs = safeNowMs.toDouble(), recentEntries = churnEntries)
                } else {
                    null
                },
                positionHold = if (openHoldRecords.isNotEmpty()) {
                    PositionHoldInput(symbol = cleanDisplaySymbol, side = normBias, nowMs = safeNowMs.toDouble(), openPositions = openHoldRecords)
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
                    candidateSide = normBias,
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
                    slPct.isFinite() &&
                    slPct > 0.0 &&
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
                        side = normBias,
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
                    symbol = cleanDisplaySymbol,
                    assetClass = assetClass,
                ),
                fillLatency = lastFillLatencyMs?.takeIf { it.isFinite() && it >= 0.0 }?.let { rawMs ->
                    FillLatencyGuard.Input(
                        fillLatencyMs = if (rawMs == 0.0) 0.0 else rawMs,
                        realizedSlippageBps = if (estSideSlippageBps.isFinite() && estSideSlippageBps > 0.0) estSideSlippageBps else 0.0,
                    )
                },
                fundingCarry = fundingRateBpsPer8h?.takeIf { it.isFinite() }?.let { raw ->
                    val rate = if (raw == 0.0) 0.0 else raw
                    FundingCarryGuard.Input(side = normBias, signedRateBpsPer8h = rate)
                },
                carryCost = if (fundingRateBpsPer8h != null && fundingRateBpsPer8h.isFinite() && expectedTpEdgeBps > 0.0) {
                    val rate = if (fundingRateBpsPer8h == 0.0) 0.0 else fundingRateBpsPer8h
                    val safeHold = if (expectedHoldHours.isFinite() && expectedHoldHours >= 0.0) {
                        if (expectedHoldHours == 0.0) 0.0 else expectedHoldHours.coerceAtMost(24.0 * 365.0)
                    } else {
                        24.0
                    }
                    CarryCostGuardInput(
                        assetClass = assetClass,
                        side = normBias,
                        expectedHoldHours = safeHold,
                        expectedTpBps = expectedTpEdgeBps,
                        fundingRateBpsPer8h = rate,
                    )
                } else {
                    null
                },
                depthImpact = topOfBookDepthUsd?.takeIf {
                    it.isFinite() && it > 0.0 && notionalUsd.isFinite() && notionalUsd > 0.0 && (notionalUsd / it).isFinite()
                }?.let { depthUsd ->
                    DepthImpactGuardInput(
                        tier = if (activeCluster == "CRYPTO_MAJOR" || activeCluster == "FX_G10") "TIER_1" else "TIER_2",
                        orderNotionalUsd = notionalUsd,
                        topOfBookDepthUsd = depthUsd,
                        orderType = "market",
                        halfSpreadBps = if (estSideSlippageBps.isFinite() && estSideSlippageBps > 0.0) estSideSlippageBps else 0.0,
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
        val safeSlPct = if (slPct.isFinite() && slPct > 0.0) slPct else 0.0
        val adjustedRisk = adjustedNotional * (safeSlPct / 100.0)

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
