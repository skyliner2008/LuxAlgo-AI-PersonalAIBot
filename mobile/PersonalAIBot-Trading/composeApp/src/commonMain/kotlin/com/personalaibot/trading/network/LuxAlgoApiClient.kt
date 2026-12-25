package com.personalaibot.trading.network

import io.ktor.client.HttpClient
import kotlinx.serialization.json.Json

expect fun createPlatformHttpClient(json: Json): HttpClient
expect fun createVoiceHttpClient(json: Json): HttpClient
expect fun defaultServerBaseUrl(): String
expect fun currentTimeMillis(): Long
