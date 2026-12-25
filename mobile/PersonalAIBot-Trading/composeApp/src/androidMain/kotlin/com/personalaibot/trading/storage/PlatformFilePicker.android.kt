package com.personalaibot.trading.storage

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags

actual object PlatformFilePicker {
    private var appContext: Context? = null
    private var pickerLauncher: (((Uri?) -> Unit) -> Unit)? = null

    fun init(context: Context, launcher: ((Uri?) -> Unit) -> Unit) {
        appContext = context.applicationContext
        pickerLauncher = launcher
    }

    fun detachActivity() {
        pickerLauncher = null
    }

    actual fun pickPineFile(onResult: (PickedPineFile?) -> Unit) {
        val launcher = pickerLauncher
        val ctx = appContext
        if (launcher == null || ctx == null) {
            AppLog.w(LogTags.APP, "PlatformFilePicker: Activity launcher not attached")
            onResult(null)
            return
        }
        launcher { uri ->
            if (uri == null) {
                onResult(null)
                return@launcher
            }
            try {
                val fileName = resolveFileName(ctx, uri) ?: "imported.pine"
                val content = ctx.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use {
                    it.readText()
                }
                if (content.isNullOrBlank()) {
                    AppLog.w(LogTags.APP, "PlatformFilePicker: empty file ($fileName)")
                    onResult(null)
                } else {
                    AppLog.i(LogTags.APP, "PlatformFilePicker: loaded $fileName (${content.length} chars)")
                    onResult(PickedPineFile(fileName = fileName, content = content))
                }
            } catch (e: Exception) {
                AppLog.e(LogTags.APP, "PlatformFilePicker read failed: ${e.message}", e)
                onResult(null)
            }
        }
    }

    private fun resolveFileName(ctx: Context, uri: Uri): String? {
        return try {
            ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            } ?: uri.lastPathSegment?.substringAfterLast('/')
        } catch (_: Exception) {
            uri.lastPathSegment?.substringAfterLast('/')
        }
    }
}
