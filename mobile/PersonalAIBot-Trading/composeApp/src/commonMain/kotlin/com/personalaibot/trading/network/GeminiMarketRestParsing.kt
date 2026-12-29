package com.personalaibot.trading.network

import io.ktor.websocket.Frame
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/**
 * Shared JSON / WebSocket parsing helpers extracted from `GeminiMarketRestClient` (Wave 98 Cycle 556).
 */
internal object GeminiMarketWsParsing {
    fun extractInteractionsText(root: JsonObject): String? {
        // 1. Direct `output_text` if present
        (root["output_text"] as? JsonPrimitive)?.content?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }

        val collected = StringBuilder()

        // 2. Standard Interactions REST wire format: `outputs` array (skip `thought`, read `text`)
        (root["outputs"] as? JsonArray)?.forEach { el ->
            val item = el as? JsonObject ?: return@forEach
            val type = (item["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            if (type == "thought") return@forEach
            val txt = (item["text"] as? JsonPrimitive)?.content
            if (!txt.isNullOrBlank()) {
                if (collected.isNotEmpty()) collected.append("\n")
                collected.append(txt.trim())
            }
        }
        if (collected.isNotEmpty()) return collected.toString()

        // 3. Modern Interactions `steps` wire format (`model_output` -> `content` parts, or `text` step)
        (root["steps"] as? JsonArray)?.forEach { el ->
            val step = el as? JsonObject ?: return@forEach
            val type = (step["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            if (type == "thought" || type == "user_input") return@forEach
            (step["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let {
                if (collected.isNotEmpty()) collected.append("\n")
                collected.append(it.trim())
            }
            (step["content"] as? JsonArray)?.forEach { partEl ->
                val part = partEl as? JsonObject ?: return@forEach
                val pType = (part["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
                if (pType != "thought") {
                    (part["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let {
                        if (collected.isNotEmpty()) collected.append("\n")
                        collected.append(it.trim())
                    }
                }
            }
        }
        if (collected.isNotEmpty()) return collected.toString()

        // 4. Standard generateContent fallback shape (`candidates[0].content.parts[].text`)
        val cands = root["candidates"] as? JsonArray
        val firstCand = cands?.firstOrNull() as? JsonObject
        val parts = (firstCand?.get("content") as? JsonObject)?.get("parts") as? JsonArray
        parts?.forEach { p ->
            val po = p as? JsonObject ?: return@forEach
            if ((po["thought"] as? JsonPrimitive)?.content == "true") return@forEach
            (po["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let { collected.append(it) }
        }
        return collected.toString().trim().takeIf { it.isNotEmpty() }
    }

    fun extractApiErrorMessage(json: Json, raw: String): String {
        return runCatching {
            val obj = json.parseToJsonElement(raw).jsonObject
            val errObj = obj["error"] as? JsonObject
            val code = (errObj?.get("code") as? JsonPrimitive)?.content
            val msg = (errObj?.get("message") as? JsonPrimitive)?.content
            if (!msg.isNullOrBlank()) "${code ?: "ERR"}: $msg" else raw.take(180)
        }.getOrElse { raw.take(180) }
    }

    fun decodeWsFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }

    fun langCodeToBcp47(langCode: String): String = when (langCode.lowercase()) {
        "th" -> "th-TH"
        "zh" -> "zh-CN"
        "vi" -> "vi-VN"
        "id" -> "id-ID"
        else -> "en-US"
    }
}
