package com.personalaibot.trading.update

/**
 * Cross-platform App Update bridge:
 *  - Android: reads PackageInfo version, streams GitHub Release APK to cache/updates/,
 *    and launches Android Package Installer via FileProvider (handling Unknown Sources permission).
 *  - iOS: returns compiled app version & supports opening the GitHub Releases page.
 */
expect object PlatformAppUpdater {
    fun currentVersionName(): String
    fun currentVersionCode(): Int

    suspend fun downloadApk(
        url: String,
        fileName: String,
        onProgress: (downloadedBytes: Long, totalBytes: Long, progress: Float) -> Unit,
    ): Result<String>

    fun canRequestPackageInstalls(): Boolean
    fun openInstallUnknownSourcesSettings(): Boolean
    fun installApk(filePath: String): Boolean
    fun openUrl(url: String): Boolean
}
