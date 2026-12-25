package com.personalaibot.trading.network

import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import java.util.concurrent.TimeUnit

actual fun createPlatformHttpClient(json: Json): HttpClient = HttpClient(OkHttp) {
    engine {
        config {
            connectTimeout(8, TimeUnit.SECONDS)
            readTimeout(30, TimeUnit.SECONDS)
            writeTimeout(15, TimeUnit.SECONDS)
            pingInterval(20, TimeUnit.SECONDS)
        }
    }
    install(ContentNegotiation) {
        json(json)
    }
    install(WebSockets)
}

/** Dedicated WebSocket HttpClient for long-lived Gemini Live bidirectional voice calls (infinite read timeout). */
actual fun createVoiceHttpClient(json: Json): HttpClient = HttpClient(OkHttp) {
    engine {
        config {
            connectTimeout(12, TimeUnit.SECONDS)
            readTimeout(0, TimeUnit.SECONDS)
            writeTimeout(15, TimeUnit.SECONDS)
            pingInterval(15, TimeUnit.SECONDS)
        }
    }
    install(ContentNegotiation) {
        json(json)
    }
    install(WebSockets)
}

actual fun defaultServerBaseUrl(): String = "http://10.0.2.2:4000"
actual fun currentTimeMillis(): Long = System.currentTimeMillis()
