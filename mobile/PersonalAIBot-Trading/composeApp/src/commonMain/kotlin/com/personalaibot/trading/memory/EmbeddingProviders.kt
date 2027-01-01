package com.personalaibot.trading.memory

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import io.ktor.client.HttpClient
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.floatOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlin.concurrent.Volatile
import kotlin.math.sqrt

const val EMBEDDING_TARGET_DIMS = 768

/**
 * Vector embedding provider interface with strict vector-space isolation:
 * vectors from different models (`embeddinggemma-2` vs `gemini-embedding-2`) are NEVER mixed
 * in cosine similarity search and are automatically re-embedded when switching backends.
 */
interface TradingEmbeddingProvider {
    val providerId: String
    val displayName: String
    val isLocal: Boolean
    val nativeDimensions: Int
    val vectorSpace: String
    val relevanceFloor: Float

    suspend fun embed(text: String, taskType: String = "RETRIEVAL_DOCUMENT"): List<Float>
    suspend fun isAvailable(): Boolean
}

fun List<Float>.l2Normalize(): List<Float> {
    if (isEmpty()) return this
    var sumSq = 0.0
    var hasNonFinite = false
    for (v in this) {
        if (!v.isFinite()) {
            hasNonFinite = true
        } else {
            sumSq += v.toDouble() * v.toDouble()
        }
    }
    if (!sumSq.isFinite()) return List(size) { 0f }
    val norm = sqrt(sumSq).toFloat()
    if (norm <= 1e-12f || !norm.isFinite()) return if (hasNonFinite) map { if (it.isFinite()) it else 0f } else this
    return map { if (it.isFinite()) it / norm else 0f }
}

fun List<Float>.fitToTargetDimension(targetDims: Int = EMBEDDING_TARGET_DIMS): List<Float> {
    if (isEmpty() || targetDims <= 0) return emptyList()
    if (size == targetDims) return l2Normalize()
    val resized = if (size > targetDims) take(targetDims) else this + List(targetDims - size) { 0f }
    return resized.l2Normalize()
}

fun cosineSimilarity(v1: List<Float>, v2: List<Float>): Float {
    if (v1.size != v2.size || v1.isEmpty()) return 0f
    var dot = 0f
    var n1 = 0f
    var n2 = 0f
    for (i in v1.indices) {
        val a = v1[i]
        val b = v2[i]
        if (!a.isFinite() || !b.isFinite()) continue
        dot += a * b
        n1 += a * a
        n2 += b * b
    }
    if (!dot.isFinite() || !n1.isFinite() || !n2.isFinite()) return 0f
    return if (n1 > 0f && n2 > 0f) dot / (sqrt(n1) * sqrt(n2)) else 0f
}

/**
 * LocalOnnxEmbeddingProvider — 100% Offline On-Device EmbeddingGemma 2 (text q4, ~205 MB, 768d)
 * Uses asymmetric task prompts per EmbeddingGemma 2 model card.
 */
class LocalOnnxEmbeddingProvider : TradingEmbeddingProvider {
    override val providerId = "local_onnx"
    override val displayName = "LocalOnnx (EmbeddingGemma 2 Q4 · 768d)"
    override val isLocal = true
    override val nativeDimensions = 768
    override val vectorSpace = VECTOR_SPACE
    override val relevanceFloor = 0.70f

    @Volatile
    private var modelLoaded = false

    @Volatile
    private var inferenceDelegate: (suspend (String) -> List<Float>)? = null

    fun setInferenceDelegate(delegate: suspend (String) -> List<Float>) {
        inferenceDelegate = delegate
        modelLoaded = true
    }

    fun clearInferenceDelegate() {
        inferenceDelegate = null
        modelLoaded = false
    }

    override suspend fun embed(text: String, taskType: String): List<Float> {
        val delegate = inferenceDelegate ?: return emptyList()
        if (text.isBlank()) return emptyList()
        return try {
            val raw = delegate(promptFor(taskType) + text.trim())
            if (raw.isEmpty()) emptyList() else raw.fitToTargetDimension(nativeDimensions)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            AppLog.e(LogTags.MEMORY, "LocalOnnx inference failed: ${e.message}", e)
            emptyList()
        }
    }

    override suspend fun isAvailable(): Boolean = modelLoaded && inferenceDelegate != null

    companion object {
        const val VECTOR_SPACE = "embeddinggemma-2"

        fun promptFor(taskType: String): String = when (taskType) {
            "RETRIEVAL_QUERY" -> "task: search result | query: "
            "SEMANTIC_SIMILARITY" -> "task: sentence similarity | query: "
            "CLASSIFICATION" -> "task: classification | query: "
            "CLUSTERING" -> "task: clustering | query: "
            "QUESTION_ANSWERING" -> "task: question answering | query: "
            "FACT_VERIFICATION" -> "task: fact checking | query: "
            "CODE_RETRIEVAL_QUERY" -> "task: code retrieval | query: "
            else -> "title: none | text: "
        }
    }
}

/**
 * Cloud fallback embedder using Google's current `gemini-embedding-2` (Free Tier: 100 RPM · 30K TPM · 1K RPD)
 * configured with MRL `outputDimensionality = 768` and isolated `vectorSpace = "gemini-embedding-2"`.
 * Automatically activates when LocalOnnx (~205 MB) is not downloaded yet and API key is configured.
 */
class GeminiCloudEmbeddingProvider(
    private val httpClient: HttpClient,
    private val json: Json,
    private val apiKeyProvider: () -> String,
) : TradingEmbeddingProvider {
    override val providerId = "gemini_cloud"
    override val displayName = "Gemini Cloud (gemini-embedding-2 · 768d)"
    override val isLocal = false
    override val nativeDimensions = 768
    override val vectorSpace = "gemini-embedding-2"
    override val relevanceFloor = 0.56f

    override suspend fun isAvailable(): Boolean = apiKeyProvider().trim().isNotEmpty()

    override suspend fun embed(text: String, taskType: String): List<Float> {
        val key = apiKeyProvider().trim()
        if (key.isEmpty() || text.isBlank()) return emptyList()

        // Per gemini-embeddings-rag spec: embed task prefix directly in text for gemini-embedding-2
        val formattedText = when (taskType) {
            "RETRIEVAL_QUERY" -> "task: search result | query: ${text.trim()}"
            "QUESTION_ANSWERING" -> "task: question answering | query: ${text.trim()}"
            else -> "title: trading memory | text: ${text.trim()}"
        }

        val body = buildJsonObject {
            put("model", "models/gemini-embedding-2")
            put("content", buildJsonObject {
                put("parts", buildJsonArray {
                    add(buildJsonObject { put("text", formattedText) })
                })
            })
            put("outputDimensionality", EMBEDDING_TARGET_DIMS)
        }.toString()

        return try {
            val resp = httpClient.post("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", key)
                setBody(body)
            }
            val raw = resp.bodyAsText()
            if (resp.status.value !in 200..299) {
                AppLog.w(LogTags.MEMORY, "Cloud embed HTTP ${resp.status.value}: ${raw.take(160)}")
                return emptyList()
            }
            val root = json.parseToJsonElement(raw).jsonObject
            val valuesArr = ((root["embedding"] as? JsonObject)?.get("values") as? JsonArray) ?: return emptyList()
            val vec = valuesArr.mapNotNull { (it as? JsonPrimitive)?.floatOrNull?.takeIf { f -> f.isFinite() } }
            if (vec.isEmpty()) emptyList() else vec.fitToTargetDimension(EMBEDDING_TARGET_DIMS)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            AppLog.w(LogTags.MEMORY, "Cloud embed failed: ${e.message}")
            emptyList()
        }
    }
}

/** Platform bridge for downloading & running LocalOnnx (EmbeddingGemma 2 Q4, ~205 MB offline, 768d). */
expect object PlatformOnnxRuntime {
    val provider: LocalOnnxEmbeddingProvider
    val downloadProgress: StateFlow<Float>
    val statusMessage: StateFlow<String>
    val isModelLoaded: StateFlow<Boolean>
    val isSupported: Boolean

    suspend fun initIfDownloaded()
    suspend fun downloadAndLoadModel()
    fun deleteModelFiles()
}
