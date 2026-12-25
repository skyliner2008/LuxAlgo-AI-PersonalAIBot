package com.personalaibot.trading.storage

/**
 * Cross-platform plain-text share helper (Android ACTION_SEND chooser / iOS fallback).
 * Returns true if the native share sheet was launched, false if caller should fall back to clipboard.
 */
expect object PlatformShare {
    fun shareText(title: String, text: String): Boolean
}
