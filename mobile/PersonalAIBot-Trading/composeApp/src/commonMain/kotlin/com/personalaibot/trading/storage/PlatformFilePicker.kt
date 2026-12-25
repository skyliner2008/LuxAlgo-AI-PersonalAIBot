package com.personalaibot.trading.storage

data class PickedPineFile(
    val fileName: String,
    val content: String,
)

/**
 * Cross-platform file picker for importing `.pine` / `.txt` Pine Script files
 * straight from device storage (Android Storage Access Framework / iOS Document Picker).
 */
expect object PlatformFilePicker {
    fun pickPineFile(onResult: (PickedPineFile?) -> Unit)
}
