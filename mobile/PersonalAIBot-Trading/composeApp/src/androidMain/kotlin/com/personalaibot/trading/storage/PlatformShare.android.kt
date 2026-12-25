package com.personalaibot.trading.storage

import android.content.Context
import android.content.Intent
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags

actual object PlatformShare {
    private var appContext: Context? = null

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    actual fun shareText(title: String, text: String): Boolean {
        val ctx = appContext ?: run {
            AppLog.w(LogTags.APP, "PlatformShare: context not initialized")
            return false
        }
        return try {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, text)
            }
            val chooser = Intent.createChooser(sendIntent, title).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(chooser)
            true
        } catch (e: Exception) {
            AppLog.e(LogTags.APP, "PlatformShare failed: ${e.message}", e)
            false
        }
    }
}
