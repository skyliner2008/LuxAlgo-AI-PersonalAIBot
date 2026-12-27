package com.personalaibot.trading.update

actual object PlatformAppUpdater {
    actual fun currentVersionName(): String = "1.11.0"
    actual fun currentVersionCode(): Int = 12

    actual suspend fun downloadApk(
        url: String,
        fileName: String,
        onProgress: (downloadedBytes: Long, totalBytes: Long, progress: Float) -> Unit,
    ): Result<String> = Result.failure(UnsupportedOperationException("APK self-update is Android-only"))

    actual fun canRequestPackageInstalls(): Boolean = false
    actual fun openInstallUnknownSourcesSettings(): Boolean = false
    actual fun installApk(filePath: String): Boolean = false
    actual fun openUrl(url: String): Boolean = false
}
