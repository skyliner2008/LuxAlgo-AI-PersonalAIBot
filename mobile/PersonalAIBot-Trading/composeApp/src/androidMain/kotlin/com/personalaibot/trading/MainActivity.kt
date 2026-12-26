package com.personalaibot.trading

import android.Manifest
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.memory.PlatformMemoryDb
import com.personalaibot.trading.memory.PlatformOnnxRuntime
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.storage.PlatformFilePicker
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.update.PlatformAppUpdater
import com.personalaibot.trading.voice.PlatformVoiceAudio

class MainActivity : ComponentActivity() {
    private var pendingAudioPermCallback: ((Boolean) -> Unit)? = null
    private var pendingPineFileCallback: ((Uri?) -> Unit)? = null

    private val recordAudioPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        AppLog.i(LogTags.VOICE, "RECORD_AUDIO permission result -> granted=$granted")
        pendingAudioPermCallback?.invoke(granted)
        pendingAudioPermCallback = null
    }

    private val openPineFileLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        AppLog.i(LogTags.APP, "OpenDocument(.pine) result -> uri=$uri")
        pendingPineFileCallback?.invoke(uri)
        pendingPineFileCallback = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        LocalPrefs.init(this)
        PlatformMemoryDb.init(this)
        PlatformOnnxRuntime.initContext(this)
        PlatformShare.init(this)
        PlatformAppUpdater.init(this)
        PlatformFilePicker.init(this) { callback ->
            pendingPineFileCallback = callback
            openPineFileLauncher.launch(arrayOf("*/*"))
        }
        PlatformVoiceAudio.init(this) { callback ->
            pendingAudioPermCallback = callback
            recordAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
        AppLog.i(LogTags.APP, "MainActivity.onCreate() — PersonalAIBot-Trading Standalone + 5-Layer Memory + Live Voice + Indicator Library started")
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#0D0F12")),
        )
        setContent {
            PersonalAIBotApp()
        }
    }

    override fun onDestroy() {
        PlatformFilePicker.detachActivity()
        PlatformVoiceAudio.detachActivity()
        PlatformVoiceAudio.releaseAll()
        super.onDestroy()
    }
}
