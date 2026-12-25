package com.personalaibot.trading.storage

import platform.Foundation.NSUserDefaults

actual object LocalPrefs {
    actual fun getString(key: String, default: String): String {
        return NSUserDefaults.standardUserDefaults.stringForKey(key) ?: default
    }

    actual fun putString(key: String, value: String) {
        NSUserDefaults.standardUserDefaults.setObject(value, forKey = key)
    }
}
