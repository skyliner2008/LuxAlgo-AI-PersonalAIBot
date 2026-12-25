package com.personalaibot.trading.logging

import android.util.Log

private const val MAX_LOGCAT_CHUNK = 3_500

actual object AppLog {
    private fun emitChunked(priority: Int, tag: String, message: String) {
        if (message.length <= MAX_LOGCAT_CHUNK) {
            Log.println(priority, tag, message)
            return
        }
        var start = 0
        var part = 1
        while (start < message.length) {
            val end = (start + MAX_LOGCAT_CHUNK).coerceAtMost(message.length)
            Log.println(priority, tag, "[part $part] ${message.substring(start, end)}")
            start = end
            part++
        }
    }

    actual fun d(tag: String, message: String) = emitChunked(Log.DEBUG, tag, message)
    actual fun i(tag: String, message: String) = emitChunked(Log.INFO, tag, message)
    actual fun w(tag: String, message: String) = emitChunked(Log.WARN, tag, message)
    actual fun e(tag: String, message: String, throwable: Throwable?) {
        if (throwable != null) {
            Log.e(tag, message, throwable)
        } else {
            emitChunked(Log.ERROR, tag, message)
        }
    }
}
