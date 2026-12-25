package com.personalaibot.trading.storage

actual object PlatformFilePicker {
    actual fun pickPineFile(onResult: (PickedPineFile?) -> Unit) {
        onResult(null)
    }
}
