package com.personalaibot.trading.storage

import android.content.Context
import android.content.SharedPreferences

actual object LocalPrefs {
    private var prefs: SharedPreferences? = null

    fun init(context: Context) {
        if (prefs == null) {
            prefs = context.applicationContext.getSharedPreferences("personalaibot_trading_prefs", Context.MODE_PRIVATE)
        }
    }

    actual fun getString(key: String, default: String): String {
        return prefs?.getString(key, default) ?: default
    }

    actual fun putString(key: String, value: String) {
        prefs?.edit()?.putString(key, value)?.apply()
    }
}
