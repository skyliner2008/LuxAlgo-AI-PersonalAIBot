package com.personalaibot.trading.network

import io.ktor.client.HttpClient
import io.ktor.client.engine.darwin.Darwin
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import platform.Foundation.NSDate
import platform.Foundation.timeIntervalSince1970

actual fun createPlatformHttpClient(json: Json): HttpClient = HttpClient(Darwin) {
    install(ContentNegotiation) {
        json(json)
    }
    install(WebSockets)
}

actual fun createVoiceHttpClient(json: Json): HttpClient = createPlatformHttpClient(json)

actual fun defaultServerBaseUrl(): String = "http://127.0.0.1:4000"
actual fun currentTimeMillis(): Long = (NSDate().timeIntervalSince1970 * 1000.0).toLong()
