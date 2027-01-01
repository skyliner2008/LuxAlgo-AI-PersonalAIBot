package com.personalaibot.trading.ui.components

import android.annotation.SuppressLint
import android.graphics.Color as AndroidColor
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.theme.VelaColors
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.io.ByteArrayInputStream

private const val VELA_ASSET_HOST = "appassets.androidplatform.net"
private const val VELA_ASSET_PREFIX = "/vela-mobile/"
private const val VELA_ENTRY_URL = "https://$VELA_ASSET_HOST${VELA_ASSET_PREFIX}index.html"

private fun mimeForAsset(path: String): String = when {
    path.endsWith(".html", ignoreCase = true) -> "text/html"
    path.endsWith(".js", ignoreCase = true) -> "application/javascript"
    path.endsWith(".css", ignoreCase = true) -> "text/css"
    path.endsWith(".json", ignoreCase = true) -> "application/json"
    path.endsWith(".svg", ignoreCase = true) -> "image/svg+xml"
    else -> "application/octet-stream"
}

private fun escapeForJsStringLiteral(raw: String): String =
    JsonPrimitive(raw).toString()

@SuppressLint("SetJavaScriptEnabled")
@Composable
actual fun VelaWebGlChartView(
    symbol: String,
    timeframe: String,
    bars: List<MarketBar>,
    activeIndicatorIds: Set<String>,
    customPineScripts: List<CustomPineScript>,
    replayKey: String,
    modifier: Modifier,
) {
    val context = LocalContext.current
    val json = remember { Json { ignoreUnknownKeys = true; isLenient = true } }
    var pageReady by remember { mutableStateOf(false) }
    var statusPill by remember { mutableStateOf("Vela WebGL · Loading...") }
    var statusError by remember { mutableStateOf<String?>(null) }

    val webView = remember(context) {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(AndroidColor.parseColor("#0B0F17"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                cacheMode = WebSettings.LOAD_NO_CACHE
                allowFileAccess = false
                allowContentAccess = false
                mediaPlaybackRequiresUserGesture = true
                builtInZoomControls = false
                displayZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
            }

            addJavascriptInterface(
                object {
                    @JavascriptInterface
                    fun onStatus(raw: String) {
                        val obj = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject ?: return
                        val engine = (obj["engine"] as? JsonPrimitive)?.contentOrNull ?: "Worker"
                        val pineCount = (obj["pineCount"] as? JsonPrimitive)?.intOrNull ?: 0
                        val nativeCount = (obj["nativeCount"] as? JsonPrimitive)?.intOrNull ?: 0
                        val err = (obj["error"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
                        val ready = (obj["ready"] as? JsonPrimitive)?.contentOrNull == "true"
                        post {
                            if (ready) pageReady = true
                            statusError = err
                            statusPill = buildString {
                                append("Vela WebGL · PineTS ($engine)")
                                if (nativeCount > 0) append(" · Ind:$nativeCount")
                                if (pineCount > 0) append(" · Pine:$pineCount")
                            }
                        }
                        if (err != null) {
                            AppLog.w("PABot/VelaWebGL", "Vela-pinets warning: $err")
                        }
                    }
                },
                "AndroidVelaBridge",
            )

            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?,
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    if (uri.scheme == "https" && uri.host == VELA_ASSET_HOST && uri.path?.startsWith(VELA_ASSET_PREFIX) == true) {
                        val rel = uri.path!!.removePrefix(VELA_ASSET_PREFIX)
                        if (rel.contains("..") || rel.isEmpty()) return null
                        return try {
                            val stream = context.assets.open("vela-mobile/$rel")
                            WebResourceResponse(
                                mimeForAsset(rel),
                                "UTF-8",
                                200,
                                "OK",
                                mapOf(
                                    "Access-Control-Allow-Origin" to "https://$VELA_ASSET_HOST",
                                    "Cache-Control" to "no-cache",
                                ),
                                stream,
                            )
                        } catch (e: Exception) {
                            AppLog.e("PABot/VelaWebGL", "Missing offline asset vela-mobile/$rel", e)
                            WebResourceResponse(
                                "text/plain",
                                "UTF-8",
                                404,
                                "Not Found",
                                emptyMap(),
                                ByteArrayInputStream(ByteArray(0)),
                            )
                        }
                    }
                    return super.shouldInterceptRequest(view, request)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pageReady = true
                }
            }
            loadUrl(VELA_ENTRY_URL)
        }
    }

    val payloadJson = remember(
        symbol,
        timeframe,
        bars.size,
        bars.firstOrNull()?.time,
        bars.lastOrNull()?.time,
        bars.lastOrNull()?.close,
        bars.lastOrNull()?.high,
        bars.lastOrNull()?.low,
        activeIndicatorIds,
        customPineScripts,
        replayKey,
    ) {
        VelaWebGlBridgeHelper.buildSyncPayloadJson(
            symbol = symbol,
            timeframe = timeframe,
            bars = bars,
            activeIndicatorIds = activeIndicatorIds,
            customPineScripts = customPineScripts,
            replayKey = replayKey,
        )
    }

    LaunchedEffect(pageReady, payloadJson) {
        if (pageReady && bars.isNotEmpty()) {
            val jsLiteral = escapeForJsStringLiteral(payloadJson)
            webView.evaluateJavascript(
                "window.PersonalAIBotVela && window.PersonalAIBotVela.syncPayload($jsLiteral);",
                null,
            )
        }
    }

    DisposableEffect(webView) {
        onDispose {
            runCatching {
                webView.evaluateJavascript("window.PersonalAIBotVela && window.PersonalAIBotVela.destroy();", null)
                webView.stopLoading()
                webView.removeJavascriptInterface("AndroidVelaBridge")
                webView.destroy()
            }
        }
    }

    Box(modifier = modifier.background(VelaColors.ChartBg)) {
        AndroidView(
            factory = { webView },
            modifier = Modifier.fillMaxSize(),
        )
        Box(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(start = 8.dp, bottom = 28.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(Color(0xCC0B0F17))
                .border(
                    0.7.dp,
                    if (statusError != null) VelaColors.BearBright.copy(alpha = 0.6f) else VelaColors.AccentCyan.copy(alpha = 0.45f),
                    RoundedCornerShape(6.dp),
                )
                .padding(horizontal = 7.dp, vertical = 3.dp),
        ) {
            Text(
                text = statusError ?: statusPill,
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = if (statusError != null) VelaColors.BearBright else VelaColors.AccentCyan,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
