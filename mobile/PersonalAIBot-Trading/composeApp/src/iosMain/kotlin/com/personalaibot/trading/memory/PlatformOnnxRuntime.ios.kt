package com.personalaibot.trading.memory

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

actual object PlatformOnnxRuntime {
    actual val provider: LocalOnnxEmbeddingProvider = LocalOnnxEmbeddingProvider()
    actual val isSupported: Boolean = false
    actual val downloadProgress: StateFlow<Float> = MutableStateFlow(-1f).asStateFlow()
    actual val statusMessage: StateFlow<String> = MutableStateFlow("Cloud Embedding (iOS)").asStateFlow()
    actual val isModelLoaded: StateFlow<Boolean> = MutableStateFlow(false).asStateFlow()

    actual suspend fun initIfDownloaded() {}
    actual suspend fun downloadAndLoadModel() {}
    actual fun deleteModelFiles() {}
}
