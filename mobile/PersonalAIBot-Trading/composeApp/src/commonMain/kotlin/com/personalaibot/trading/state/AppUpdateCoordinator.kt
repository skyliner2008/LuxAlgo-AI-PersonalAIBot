package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateStatus
import com.personalaibot.trading.update.PlatformAppUpdater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Coordinates GitHub Releases update checks, APK downloads, and Android installer handoff.
 * Extracted from `TradingStore` in Cycle 299 (Phase-2 Decomposition).
 */
internal class AppUpdateCoordinator(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val state: MutableStateFlow<TradingUiState>,
    private val onToast: (String) -> Unit,
) {
    fun checkForAppUpdate(silent: Boolean = false) {
        val curUpd = state.value.appUpdate
        if (curUpd.status == AppUpdateStatus.CHECKING || curUpd.status == AppUpdateStatus.DOWNLOADING) return
        val curVer = PlatformAppUpdater.currentVersionName()
        val curCode = PlatformAppUpdater.currentVersionCode()
        state.update {
            it.copy(
                appUpdate = it.appUpdate.copy(
                    currentVersion = curVer,
                    currentVersionCode = curCode,
                    status = AppUpdateStatus.CHECKING,
                    errorMessage = null,
                ),
            )
        }
        scope.launch {
            val res = market.fetchLatestGitHubRelease()
            val now = currentTimeMillis()
            res.onSuccess { rel ->
                val hasNewer = AppUpdateHelper.isUpdateAvailable(curVer, rel.versionName)
                AppLog.i(
                    LogTags.APP,
                    "AppUpdate check OK | current=$curVer latest=${rel.tagName} updateAvailable=$hasNewer apk=${rel.apkName}",
                )
                state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            currentVersion = curVer,
                            currentVersionCode = curCode,
                            status = if (hasNewer) AppUpdateStatus.UPDATE_AVAILABLE else AppUpdateStatus.UP_TO_DATE,
                            latestRelease = rel,
                            downloadedFilePath = if (hasNewer) it.appUpdate.downloadedFilePath else null,
                            errorMessage = null,
                            lastCheckedMs = now,
                        ),
                    )
                }
                if (hasNewer) {
                    val msg = when (state.value.lang) {
                        AppLang.TH -> "พบเวอร์ชันใหม่ ${rel.tagName} บน GitHub Releases!"
                        AppLang.EN -> "New update ${rel.tagName} available on GitHub Releases!"
                        AppLang.ZH -> "发现 GitHub Releases 新版本 ${rel.tagName}!"
                        AppLang.VI -> "Có bản cập nhật mới ${rel.tagName} trên GitHub Releases!"
                        AppLang.ID -> "Pembaruan baru ${rel.tagName} tersedia di GitHub Releases!"
                    }
                    onToast(msg)
                } else if (!silent) {
                    val msg = when (state.value.lang) {
                        AppLang.TH -> "แอปเป็นเวอร์ชันล่าสุดแล้ว (v$curVer)"
                        AppLang.EN -> "Already on the latest version (v$curVer)"
                        AppLang.ZH -> "已是最新版本 (v$curVer)"
                        AppLang.VI -> "Bạn đang dùng bản mới nhất (v$curVer)"
                        AppLang.ID -> "Sudah versi terbaru (v$curVer)"
                    }
                    onToast(msg)
                }
            }.onFailure { err ->
                AppLog.w(LogTags.APP, "AppUpdate check failed: ${err.message}")
                state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = if (silent && it.appUpdate.latestRelease == null) AppUpdateStatus.IDLE else AppUpdateStatus.ERROR,
                            errorMessage = err.message ?: "Update check failed",
                            lastCheckedMs = now,
                        ),
                    )
                }
                if (!silent) {
                    onToast(
                        when (state.value.lang) {
                            AppLang.TH -> "ตรวจอัปเดตไม่สำเร็จ: ${err.message ?: "เครือข่ายขัดข้อง"}"
                            AppLang.EN -> "Update check failed: ${err.message ?: "Network error"}"
                            AppLang.ZH -> "检查更新失败: ${err.message ?: "网络错误"}"
                            AppLang.VI -> "Kiểm tra cập nhật thất bại: ${err.message ?: "Lỗi mạng"}"
                            AppLang.ID -> "Gagal memeriksa pembaruan: ${err.message ?: "Kesalahan jaringan"}"
                        },
                    )
                }
            }
        }
    }

    fun downloadAndInstallAppUpdate() {
        val upd = state.value.appUpdate
        if (upd.status == AppUpdateStatus.DOWNLOADING) return
        val rel = upd.latestRelease ?: run {
            checkForAppUpdate(silent = false)
            return
        }
        if (!AppUpdateHelper.isUpdateAvailable(upd.currentVersion, rel.versionName)) {
            AppLog.i(LogTags.APP, "AppUpdate download skipped — already on latest version (${upd.currentVersion} >= ${rel.versionName})")
            return
        }
        val apkUrl = rel.apkDownloadUrl
        if (apkUrl.isNullOrBlank()) {
            PlatformAppUpdater.openUrl(rel.htmlUrl)
            return
        }
        val apkName = rel.apkName ?: "PersonalAIBot-Trading-${rel.tagName}.apk"
        state.update {
            it.copy(
                appUpdate = it.appUpdate.copy(
                    status = AppUpdateStatus.DOWNLOADING,
                    downloadProgress = 0f,
                    downloadedBytes = 0L,
                    totalBytes = rel.apkSizeBytes,
                    errorMessage = null,
                ),
            )
        }
        scope.launch {
            val res = PlatformAppUpdater.downloadApk(apkUrl, apkName) { downloaded, total, pct ->
                state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = AppUpdateStatus.DOWNLOADING,
                            downloadedBytes = downloaded,
                            totalBytes = if (total > 0L) total else rel.apkSizeBytes,
                            downloadProgress = pct,
                        ),
                    )
                }
            }
            res.onSuccess { path ->
                state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = AppUpdateStatus.READY_TO_INSTALL,
                            downloadProgress = 1f,
                            downloadedFilePath = path,
                            errorMessage = null,
                        ),
                    )
                }
                installDownloadedApk()
            }.onFailure { err ->
                AppLog.e(LogTags.APP, "AppUpdate APK download failed: ${err.message}", err)
                state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = AppUpdateStatus.ERROR,
                            errorMessage = err.message ?: "APK download failed",
                        ),
                    )
                }
                onToast(
                    when (state.value.lang) {
                        AppLang.TH -> "ดาวน์โหลด APK ไม่สำเร็จ: ${err.message}"
                        AppLang.EN -> "APK download failed: ${err.message}"
                        AppLang.ZH -> "APK 下载失败: ${err.message}"
                        AppLang.VI -> "Tải APK thất bại: ${err.message}"
                        AppLang.ID -> "Gagal mengunduh APK: ${err.message}"
                    },
                )
            }
        }
    }

    fun installDownloadedApk() {
        val path = state.value.appUpdate.downloadedFilePath ?: return
        if (!PlatformAppUpdater.canRequestPackageInstalls()) {
            PlatformAppUpdater.openInstallUnknownSourcesSettings()
            onToast(
                when (state.value.lang) {
                    AppLang.TH -> "กรุณาเปิดสิทธิ์ 'ติดตั้งแอปที่ไม่รู้จัก' แล้วกดติดตั้งอีกครั้ง"
                    AppLang.EN -> "Enable 'Install unknown apps' permission, then tap Install again"
                    AppLang.ZH -> "请开启“安装未知应用”权限后再次点击安装"
                    AppLang.VI -> "Hãy bật quyền 'Cài đặt ứng dụng không xác định' rồi chạm Cài đặt lại"
                    AppLang.ID -> "Aktifkan izin 'Pasang aplikasi tidak dikenal', lalu ketuk Pasang lagi"
                },
            )
            return
        }
        val launched = PlatformAppUpdater.installApk(path)
        if (!launched) {
            onToast(
                when (state.value.lang) {
                    AppLang.TH -> "ไม่สามารถเปิดหน้าติดตั้ง APK ได้ กรุณาลองใหม่"
                    AppLang.EN -> "Could not launch APK installer — please retry"
                    AppLang.ZH -> "无法启动 APK 安装程序，请重试"
                    AppLang.VI -> "Không thể mở trình cài đặt APK — vui lòng thử lại"
                    AppLang.ID -> "Tidak dapat membuka pemasang APK — silakan coba lagi"
                },
            )
        }
    }

    fun openGitHubReleasesPage() {
        val url = state.value.appUpdate.latestRelease?.htmlUrl ?: AppUpdateHelper.RELEASES_PAGE_URL
        PlatformAppUpdater.openUrl(url)
    }
}
