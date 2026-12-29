package com.personalaibot.trading.update

import com.personalaibot.trading.i18n.AppLang
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlin.math.roundToInt

/**
 * Pure KMP helpers for GitHub Releases version checking, SemVer comparison,
 * APK asset selection, and 5-language (th/en/zh/vi/id) update UI copy.
 */
data class AppReleaseInfo(
    val tagName: String,
    val versionName: String,
    val releaseName: String,
    val releaseNotes: String,
    val publishedAt: String,
    val htmlUrl: String,
    val apkName: String?,
    val apkDownloadUrl: String?,
    val apkSizeBytes: Long = 0L,
)

enum class AppUpdateStatus {
    IDLE,
    CHECKING,
    UP_TO_DATE,
    UPDATE_AVAILABLE,
    DOWNLOADING,
    READY_TO_INSTALL,
    ERROR,
}

data class AppUpdateState(
    val currentVersion: String = "1.36.0",
    val currentVersionCode: Int = 37,
    val status: AppUpdateStatus = AppUpdateStatus.IDLE,
    val latestRelease: AppReleaseInfo? = null,
    val downloadProgress: Float = 0f,
    val downloadedBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val downloadedFilePath: String? = null,
    val errorMessage: String? = null,
    val lastCheckedMs: Long = 0L,
)

object AppUpdateHelper {
    const val GITHUB_OWNER = "skyliner2008"
    const val GITHUB_REPO = "LuxAlgo-AI-PersonalAIBot"
    const val LATEST_RELEASE_API =
        "https://api.github.com/repos/$GITHUB_OWNER/$GITHUB_REPO/releases/latest"
    const val RELEASES_PAGE_URL =
        "https://github.com/$GITHUB_OWNER/$GITHUB_REPO/releases"

    /** Strips leading `v`/`V`, whitespace, and build metadata (`+...`) for display & comparison. */
    fun normalizeVersion(raw: String): String {
        val trimmed = raw.trim().removePrefix("v").removePrefix("V").trim()
        return trimmed.substringBefore("+").trim().ifEmpty { "0.0.0" }
    }

    /**
     * SemVer comparison: returns negative if `a < b`, 0 if equal, positive if `a > b`.
     * Stable release outranks same numeric core with pre-release suffix (`1.2.0 > 1.2.0-beta.1`).
     */
    fun compareSemVer(a: String, b: String): Int {
        val normA = normalizeVersion(a)
        val normB = normalizeVersion(b)
        val coreA = normA.substringBefore("-")
        val coreB = normB.substringBefore("-")
        val preA = if ("-" in normA) normA.substringAfter("-") else ""
        val preB = if ("-" in normB) normB.substringAfter("-") else ""

        val partsA = coreA.split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val partsB = coreB.split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
        val maxLen = maxOf(partsA.size, partsB.size, 3)
        for (i in 0 until maxLen) {
            val va = partsA.getOrElse(i) { 0 }
            val vb = partsB.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return when {
            preA.isEmpty() && preB.isEmpty() -> 0
            preA.isEmpty() && preB.isNotEmpty() -> 1
            preA.isNotEmpty() && preB.isEmpty() -> -1
            else -> preA.compareTo(preB, ignoreCase = true)
        }
    }

    fun isUpdateAvailable(currentVersion: String, latestVersion: String): Boolean =
        compareSemVer(latestVersion, currentVersion) > 0

    /**
     * Download action is ONLY enabled when a strictly newer GitHub Release with an APK asset exists
     * and no check/download is currently in progress. Same or older versions keep the button disabled.
     */
    fun canDownloadUpdate(state: AppUpdateState): Boolean {
        val rel = state.latestRelease ?: return false
        if (rel.apkDownloadUrl.isNullOrBlank()) return false
        if (state.status == AppUpdateStatus.CHECKING || state.status == AppUpdateStatus.DOWNLOADING) return false
        return isUpdateAvailable(state.currentVersion, rel.versionName)
    }

    /** Install-downloaded action is only valid if the downloaded APK belongs to a strictly newer release. */
    fun canInstallDownloadedUpdate(state: AppUpdateState): Boolean {
        if (state.status != AppUpdateStatus.READY_TO_INSTALL) return false
        if (state.downloadedFilePath.isNullOrBlank()) return false
        val rel = state.latestRelease ?: return false
        return isUpdateAvailable(state.currentVersion, rel.versionName)
    }

    /**
     * Parses a GitHub `/releases/latest` JSON payload and selects the best `.apk` asset
     * (preferring `PersonalAIBot` / `release` APKs over debug/other APKs).
     */
    fun parseGitHubReleaseJson(
        rawJson: String,
        json: Json = Json { ignoreUnknownKeys = true; isLenient = true },
    ): AppReleaseInfo? {
        val root = runCatching { json.parseToJsonElement(rawJson).jsonObject }.getOrNull() ?: return null
        val isDraft = (root["draft"] as? JsonPrimitive)?.booleanOrNull ?: false
        if (isDraft) return null
        val tagName = (root["tag_name"] as? JsonPrimitive)?.content?.trim().orEmpty()
        if (tagName.isBlank()) return null

        val releaseName = (root["name"] as? JsonPrimitive)?.content?.trim().orEmpty().ifBlank { tagName }
        val releaseNotes = (root["body"] as? JsonPrimitive)?.content?.trim().orEmpty()
        val publishedAt = (root["published_at"] as? JsonPrimitive)?.content?.trim().orEmpty()
        val htmlUrl = (root["html_url"] as? JsonPrimitive)?.content?.trim().orEmpty().ifBlank { RELEASES_PAGE_URL }

        val assets = root["assets"]?.jsonArray.orEmpty().mapNotNull { it as? JsonObject }
        val apkAssets = assets.filter { asset ->
            val name = (asset["name"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            val url = (asset["browser_download_url"] as? JsonPrimitive)?.content.orEmpty()
            name.endsWith(".apk") && url.startsWith("https://")
        }
        val preferredApk = apkAssets.maxByOrNull { asset ->
            val name = (asset["name"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            var score = 0
            if ("personalaibot" in name) score += 20
            if ("release" in name) score += 10
            if ("arm64" in name || "universal" in name) score += 5
            if ("debug" in name) score -= 5
            score
        }

        val apkName = (preferredApk?.get("name") as? JsonPrimitive)?.content?.trim()
        val apkUrl = (preferredApk?.get("browser_download_url") as? JsonPrimitive)?.content?.trim()
        val apkSize = (preferredApk?.get("size") as? JsonPrimitive)?.longOrNull ?: 0L

        return AppReleaseInfo(
            tagName = tagName,
            versionName = normalizeVersion(tagName),
            releaseName = releaseName,
            releaseNotes = releaseNotes,
            publishedAt = publishedAt,
            htmlUrl = htmlUrl,
            apkName = apkName,
            apkDownloadUrl = apkUrl,
            apkSizeBytes = apkSize,
        )
    }

    fun formatBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 B"
        val kb = bytes / 1024.0
        if (kb < 1024.0) return "${kb.roundToInt()} KB"
        val mb = kb / 1024.0
        val tenths = (mb * 10.0).roundToInt() / 10.0
        return "$tenths MB"
    }

    fun rowTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "อัปเดตแอป (GitHub Releases)"
        AppLang.EN -> "App Updates (GitHub Releases)"
        AppLang.ZH -> "应用更新 (GitHub Releases)"
        AppLang.VI -> "Cập nhật ứng dụng (GitHub Releases)"
        AppLang.ID -> "Pembaruan Aplikasi (GitHub Releases)"
    }

    fun statusSubtitle(state: AppUpdateState, lang: AppLang): String {
        val cur = "v${normalizeVersion(state.currentVersion)}"
        return when (state.status) {
            AppUpdateStatus.CHECKING -> when (lang) {
                AppLang.TH -> "$cur · กำลังตรวจสอบเวอร์ชันล่าสุด..."
                AppLang.EN -> "$cur · Checking latest release..."
                AppLang.ZH -> "$cur · 正在检查最新版本..."
                AppLang.VI -> "$cur · Đang kiểm tra bản mới..."
                AppLang.ID -> "$cur · Memeriksa versi terbaru..."
            }
            AppUpdateStatus.UPDATE_AVAILABLE -> {
                val next = state.latestRelease?.tagName ?: "new"
                when (lang) {
                    AppLang.TH -> "$cur → มีเวอร์ชันใหม่ $next พร้อมติดตั้ง!"
                    AppLang.EN -> "$cur → New version $next ready!"
                    AppLang.ZH -> "$cur → 发现新版本 $next 可更新!"
                    AppLang.VI -> "$cur → Có bản mới $next sẵn sàng!"
                    AppLang.ID -> "$cur → Versi baru $next tersedia!"
                }
            }
            AppUpdateStatus.DOWNLOADING -> {
                val pct = (state.downloadProgress.coerceIn(0f, 1f) * 100f).roundToInt()
                when (lang) {
                    AppLang.TH -> "กำลังดาวน์โหลด APK... $pct%"
                    AppLang.EN -> "Downloading APK... $pct%"
                    AppLang.ZH -> "正在下载 APK... $pct%"
                    AppLang.VI -> "Đang tải APK... $pct%"
                    AppLang.ID -> "Mengunduh APK... $pct%"
                }
            }
            AppUpdateStatus.READY_TO_INSTALL -> when (lang) {
                AppLang.TH -> "ดาวน์โหลด APK สำเร็จ · แตะเพื่อติดตั้ง"
                AppLang.EN -> "APK downloaded · Tap to install"
                AppLang.ZH -> "APK 已下载 · 点击安装"
                AppLang.VI -> "Đã tải APK · Chạm để cài đặt"
                AppLang.ID -> "APK diunduh · Ketuk untuk memasang"
            }
            AppUpdateStatus.UP_TO_DATE -> when (lang) {
                AppLang.TH -> "$cur · เวอร์ชันล่าสุดแล้ว"
                AppLang.EN -> "$cur · Up to date"
                AppLang.ZH -> "$cur · 已是最新版本"
                AppLang.VI -> "$cur · Đã là bản mới nhất"
                AppLang.ID -> "$cur · Sudah versi terbaru"
            }
            AppUpdateStatus.ERROR -> when (lang) {
                AppLang.TH -> "$cur · ตรวจอัปเดตไม่สำเร็จ (แตะลองใหม่)"
                AppLang.EN -> "$cur · Update check failed (tap to retry)"
                AppLang.ZH -> "$cur · 检查更新失败（点击重试）"
                AppLang.VI -> "$cur · Lỗi kiểm tra cập nhật (chạm thử lại)"
                AppLang.ID -> "$cur · Gagal memeriksa pembaruan (ketuk ulang)"
            }
            AppUpdateStatus.IDLE -> when (lang) {
                AppLang.TH -> "$cur (Build ${state.currentVersionCode}) · แตะตรวจอัปเดต"
                AppLang.EN -> "$cur (Build ${state.currentVersionCode}) · Tap to check"
                AppLang.ZH -> "$cur (Build ${state.currentVersionCode}) · 点击检查更新"
                AppLang.VI -> "$cur (Build ${state.currentVersionCode}) · Chạm kiểm tra"
                AppLang.ID -> "$cur (Build ${state.currentVersionCode}) · Ketuk periksa"
            }
        }
    }

    fun badgeLabel(state: AppUpdateState, lang: AppLang): String? = when (state.status) {
        AppUpdateStatus.UPDATE_AVAILABLE -> "NEW ${state.latestRelease?.tagName ?: ""}".trim()
        AppUpdateStatus.READY_TO_INSTALL -> when (lang) {
            AppLang.TH -> "ติดตั้ง"
            AppLang.EN -> "INSTALL"
            AppLang.ZH -> "安装"
            AppLang.VI -> "CÀI"
            AppLang.ID -> "PASANG"
        }
        AppUpdateStatus.UP_TO_DATE -> when (lang) {
            AppLang.TH -> "ล่าสุด"
            AppLang.EN -> "LATEST"
            AppLang.ZH -> "最新"
            AppLang.VI -> "MỚI NHẤT"
            AppLang.ID -> "TERBARU"
        }
        else -> null
    }
}
