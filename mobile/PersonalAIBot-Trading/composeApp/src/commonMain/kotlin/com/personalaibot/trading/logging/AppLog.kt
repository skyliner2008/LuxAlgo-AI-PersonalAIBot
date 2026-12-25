package com.personalaibot.trading.logging

/**
 * Unified Android Logcat / iOS console debug logger for PersonalAIBot-Trading.
 *
 * Filter everything in Android Studio Logcat with:
 *   tag:PABot
 *
 * Or drill into a specific subsystem:
 *   tag:PABot/GeminiLive  — Live Interactions WS, Bidi WS, Auto-Fallback chain, TPM governor, timeouts & errors
 *   tag:PABot/Market      — Watchlist quotes, TradingView v3 search, Binance/Yahoo OHLC bars, TA scanner
 *   tag:PABot/Quant       — Quant chat prompts/responses, 4-Agent pipeline stages, Live Pulse loop
 *   tag:PABot/Trade       — Paper order execution, Prop Risk Gate blocks, TP/SL closes, Price Alerts
 *   tag:PABot/App         — App init, saved settings, tab navigation, autonomy mode, kill switch
 */
object LogTags {
    const val APP = "PABot/App"
    const val MARKET = "PABot/Market"
    const val GEMINI = "PABot/GeminiLive"
    const val QUANT = "PABot/Quant"
    const val TRADE = "PABot/Trade"
    const val MEMORY = "PABot/Memory"
    const val VOICE = "PABot/Voice"
}

expect object AppLog {
    fun d(tag: String, message: String)
    fun i(tag: String, message: String)
    fun w(tag: String, message: String)
    fun e(tag: String, message: String, throwable: Throwable? = null)
}

/** Never print raw API keys into Logcat; print masked prefix/suffix + length only. */
fun maskSecret(secret: String): String {
    val clean = secret.trim()
    if (clean.isEmpty()) return "<empty>"
    if (clean.length <= 8) return "*** (len=${clean.length})"
    return "${clean.take(4)}...${clean.takeLast(4)} (len=${clean.length})"
}
