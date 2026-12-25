package com.personalaibot.trading.storage

expect object LocalPrefs {
    fun getString(key: String, default: String = ""): String
    fun putString(key: String, value: String)
}
