package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.pow

data class InstrumentPrecisionSpec(
    val assetClass: String,
    val tickSize: Double,
    val priceDecimals: Int,
    val lotStep: Double,
    val qtyDecimals: Int,
    val minNotionalUsd: Double,
)

data class OrderPrecisionResult(
    val allowed: Boolean,
    val reason: String?,
    val spec: InstrumentPrecisionSpec,
    val roundedPrice: Double,
    val roundedQuantity: Double,
    val notionalUsd: Double,
)

/**
 * Deterministic asset-class tick-size, lot-step, and minimum-notional rounding guard.
 * Exact `<= 1e-6` parity with Web `packages/engines/execution/src/instrument-precision.ts`.
 */
internal object QuantInstrumentPrecision {
    const val DEFAULT_MIN_NOTIONAL_USD = 10.0

    private val CRYPTO_SPEC = InstrumentPrecisionSpec(
        assetClass = "crypto",
        tickSize = 0.01,
        priceDecimals = 2,
        lotStep = 0.0001,
        qtyDecimals = 4,
        minNotionalUsd = DEFAULT_MIN_NOTIONAL_USD,
    )
    private val FX_SPEC = InstrumentPrecisionSpec(
        assetClass = "fx",
        tickSize = 0.00001,
        priceDecimals = 5,
        lotStep = 100.0,
        qtyDecimals = 0,
        minNotionalUsd = DEFAULT_MIN_NOTIONAL_USD,
    )
    private val METALS_SPEC = InstrumentPrecisionSpec(
        assetClass = "metals",
        tickSize = 0.01,
        priceDecimals = 2,
        lotStep = 0.01,
        qtyDecimals = 2,
        minNotionalUsd = DEFAULT_MIN_NOTIONAL_USD,
    )
    private val EQUITY_SPEC = InstrumentPrecisionSpec(
        assetClass = "equity",
        tickSize = 0.01,
        priceDecimals = 2,
        lotStep = 1.0,
        qtyDecimals = 0,
        minNotionalUsd = DEFAULT_MIN_NOTIONAL_USD,
    )

    fun resolveSpec(rawSymbol: String): InstrumentPrecisionSpec = when (QuantRiskGuards.resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> CRYPTO_SPEC
        "fx" -> FX_SPEC
        "metals" -> METALS_SPEC
        else -> EQUITY_SPEC
    }

    /** Half-up tick rounding matching Web `Math.floor(x + 0.5 + 1e-9)` identically. */
    fun roundPriceToTick(rawSymbol: String, price: Double): Double {
        val spec = resolveSpec(rawSymbol)
        if (!price.isFinite() || price <= 0.0 || spec.tickSize <= 0.0) return 0.0
        val ticks = floor(price / spec.tickSize + 0.5 + 1e-9)
        val scale = 10.0.pow(spec.priceDecimals)
        return floor(ticks * spec.tickSize * scale + 0.5 + 1e-9) / scale
    }

    /** Floor-to-lot-step rounding so sizing never rounds UP above risk or notional caps. */
    fun roundQuantityToLotStep(rawSymbol: String, quantity: Double): Double {
        val spec = resolveSpec(rawSymbol)
        if (!quantity.isFinite() || quantity <= 0.0 || spec.lotStep <= 0.0) return 0.0
        val steps = floor(quantity / spec.lotStep + 1e-9)
        if (steps <= 0.0) return 0.0
        val scale = 10.0.pow(spec.qtyDecimals)
        return floor(steps * spec.lotStep * scale + 0.5 + 1e-9) / scale
    }

    fun normalizeOrderPrecision(
        rawSymbol: String,
        rawQuantity: Double,
        rawPrice: Double,
    ): OrderPrecisionResult {
        val spec = resolveSpec(rawSymbol)
        if (!rawQuantity.isFinite() || !rawPrice.isFinite() || rawQuantity <= 0.0 || rawPrice <= 0.0) {
            return OrderPrecisionResult(
                allowed = false,
                reason = "INVALID_ORDER_PARAMS",
                spec = spec,
                roundedPrice = 0.0,
                roundedQuantity = 0.0,
                notionalUsd = 0.0,
            )
        }
        val roundedPrice = roundPriceToTick(rawSymbol, rawPrice)
        val roundedQuantity = roundQuantityToLotStep(rawSymbol, rawQuantity)
        val notionalUsd = roundedQuantity * roundedPrice
        if (roundedQuantity <= 0.0) {
            return OrderPrecisionResult(
                allowed = false,
                reason = "LOT_STEP_BELOW_MIN",
                spec = spec,
                roundedPrice = roundedPrice,
                roundedQuantity = 0.0,
                notionalUsd = 0.0,
            )
        }
        if (notionalUsd + 1e-9 < spec.minNotionalUsd) {
            return OrderPrecisionResult(
                allowed = false,
                reason = "MIN_NOTIONAL_VIOLATION",
                spec = spec,
                roundedPrice = roundedPrice,
                roundedQuantity = roundedQuantity,
                notionalUsd = notionalUsd,
            )
        }
        return OrderPrecisionResult(
            allowed = true,
            reason = null,
            spec = spec,
            roundedPrice = roundedPrice,
            roundedQuantity = roundedQuantity,
            notionalUsd = notionalUsd,
        )
    }
}
