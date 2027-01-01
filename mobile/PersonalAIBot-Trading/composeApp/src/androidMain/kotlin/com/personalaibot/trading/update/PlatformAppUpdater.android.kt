package com.personalaibot.trading.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

actual object PlatformAppUpdater {
    private var appContext: Context? = null

    private val downloadClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    @Suppress("DEPRECATION")
    actual fun currentVersionName(): String {
        val ctx = appContext ?: return "1.59.0"
        return runCatching {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.packageManager.getPackageInfo(ctx.packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                ctx.packageManager.getPackageInfo(ctx.packageName, 0)
            }
            info.versionName?.takeIf { it.isNotBlank() } ?: "1.59.0"
        }.getOrDefault("1.59.0")
    }

    @Suppress("DEPRECATION")
    actual fun currentVersionCode(): Int {
        val ctx = appContext ?: return 60
        return runCatching {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.packageManager.getPackageInfo(ctx.packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                ctx.packageManager.getPackageInfo(ctx.packageName, 0)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode.toInt()
            } else {
                info.versionCode
            }
        }.getOrDefault(60)
    }

    actual suspend fun downloadApk(
        url: String,
        fileName: String,
        onProgress: (downloadedBytes: Long, totalBytes: Long, progress: Float) -> Unit,
    ): Result<String> = withContext(Dispatchers.IO) {
        val ctx = appContext ?: return@withContext Result.failure(IllegalStateException("Updater context not initialized"))
        runCatching {
            val updatesDir = File(ctx.cacheDir, "updates").apply { mkdirs() }
            // Clean previous cached APKs so device cache stays lean
            updatesDir.listFiles()?.forEach { old ->
                if (old.isFile && (old.name.endsWith(".apk") || old.name.endsWith(".part"))) {
                    old.delete()
                }
            }
            val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_")
                .let { if (it.endsWith(".apk", ignoreCase = true)) it else "$it.apk" }
            val tempFile = File(updatesDir, "$safeName.part")
            val finalFile = File(updatesDir, safeName)

            AppLog.i(LogTags.APP, "AppUpdater downloading APK: $url -> ${finalFile.name}")
            val req = Request.Builder()
                .url(url)
                .header("Accept", "application/octet-stream")
                .header("User-Agent", "PersonalAIBot-Trading/${currentVersionName()}")
                .build()

            downloadClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    error("HTTP ${resp.code} while downloading APK")
                }
                val body = resp.body ?: error("Empty APK response body")
                val totalBytes = body.contentLength().coerceAtLeast(0L)
                var downloaded = 0L
                var lastReportMs = 0L

                body.byteStream().use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buf = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buf)
                            if (read < 0) break
                            output.write(buf, 0, read)
                            downloaded += read
                            val now = System.currentTimeMillis()
                            if (now - lastReportMs >= 120L || (totalBytes > 0L && downloaded >= totalBytes)) {
                                lastReportMs = now
                                val pct = if (totalBytes > 0L) (downloaded.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else 0f
                                onProgress(downloaded, totalBytes, pct)
                            }
                        }
                        output.flush()
                    }
                }
                if (downloaded < 100_000L) {
                    tempFile.delete()
                    error("Downloaded APK too small ($downloaded bytes)")
                }
                if (finalFile.exists()) finalFile.delete()
                if (!tempFile.renameTo(finalFile)) {
                    tempFile.copyTo(finalFile, overwrite = true)
                    tempFile.delete()
                }
                onProgress(downloaded, if (totalBytes > 0L) totalBytes else downloaded, 1f)
                AppLog.i(LogTags.APP, "AppUpdater APK ready: ${finalFile.absolutePath} (${downloaded / 1024} KB)")
                finalFile.absolutePath
            }
        }
    }

    actual fun canRequestPackageInstalls(): Boolean {
        val ctx = appContext ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    actual fun openInstallUnknownSourcesSettings(): Boolean {
        val ctx = appContext ?: return false
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${ctx.packageName}"),
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                ctx.startActivity(intent)
                true
            } else {
                false
            }
        } catch (e: Exception) {
            AppLog.e(LogTags.APP, "Failed to open unknown-sources settings: ${e.message}", e)
            false
        }
    }

    actual fun installApk(filePath: String): Boolean {
        val ctx = appContext ?: return false
        val apkFile = File(filePath)
        if (!apkFile.exists() || apkFile.length() <= 0L) {
            AppLog.w(LogTags.APP, "AppUpdater installApk: missing file $filePath")
            return false
        }
        return try {
            val contentUri = FileProvider.getUriForFile(
                ctx,
                "${ctx.packageName}.fileprovider",
                apkFile,
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(installIntent)
            AppLog.i(LogTags.APP, "AppUpdater launched Android package installer for ${apkFile.name}")
            true
        } catch (e: Exception) {
            AppLog.e(LogTags.APP, "AppUpdater installApk failed: ${e.message}", e)
            false
        }
    }

    actual fun openUrl(url: String): Boolean {
        val ctx = appContext ?: return false
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(intent)
            true
        } catch (e: Exception) {
            AppLog.e(LogTags.APP, "AppUpdater openUrl failed: ${e.message}", e)
            false
        }
    }
}
