package com.personalaibot.trading.memory

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.util.JsonReader
import android.util.JsonToken
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.util.concurrent.TimeUnit

/**
 * Android ONNX Runtime manager for offline EmbeddingGemma 2 (text q4, ~205 MB, 768d).
 * Pinned to commit `daa72c51243991dfcaf9f9137d2c573d8f7790c0` of `onnx-community/embeddinggemma-2-ONNX`:
 *  - onnx/model_q4.onnx       (~0.5 MB)
 *  - onnx/model_q4.onnx_data  (~174 MB)
 *  - tokenizer.json           (~32 MB -> streamed into ~6 MB `tokenizer.bin`, then deleted)
 */
actual object PlatformOnnxRuntime {
    private const val BASE_URL =
        "https://huggingface.co/onnx-community/embeddinggemma-2-ONNX/resolve/daa72c51243991dfcaf9f9137d2c573d8f7790c0"
    private const val MAX_TOKENS = 2048

    actual val provider: LocalOnnxEmbeddingProvider = LocalOnnxEmbeddingProvider()
    actual val isSupported: Boolean = true

    private val _downloadProgress = MutableStateFlow(-1f)
    actual val downloadProgress: StateFlow<Float> = _downloadProgress.asStateFlow()

    private val _statusMessage = MutableStateFlow("Not downloaded (~205 MB offline)")
    actual val statusMessage: StateFlow<String> = _statusMessage.asStateFlow()

    private val _isModelLoaded = MutableStateFlow(false)
    actual val isModelLoaded: StateFlow<Boolean> = _isModelLoaded.asStateFlow()

    private var appContext: Context? = null
    private val loadLock = Mutex()

    @Volatile private var ortEnv: OrtEnvironment? = null
    @Volatile private var ortSession: OrtSession? = null
    @Volatile private var tokenizer: GemmaBpeTokenizer? = null
    @Volatile private var featureInputs: Map<String, Long> = emptyMap()

    fun initContext(context: Context) {
        appContext = context.applicationContext
    }

    private fun modelDir(): File {
        val ctx = appContext ?: error("PlatformOnnxRuntime not initialized")
        return File(ctx.filesDir, "embeddinggemma2")
    }

    private fun filesReady(): Boolean {
        val dir = runCatching { modelDir() }.getOrNull() ?: return false
        val model = File(dir, "model_q4.onnx")
        val weights = File(dir, "model_q4.onnx_data")
        val tokBin = File(dir, "tokenizer.bin")
        val tokJson = File(dir, "tokenizer.json")
        return model.exists() && weights.exists() && (tokBin.exists() || tokJson.exists())
    }

    actual suspend fun initIfDownloaded() {
        withContext(Dispatchers.IO) {
            if (filesReady()) {
                AppLog.i(LogTags.MEMORY, "LocalOnnx: EmbeddingGemma 2 files detected on device — loading...")
                loadModel()
            } else {
                AppLog.d(LogTags.MEMORY, "LocalOnnx: EmbeddingGemma 2 not downloaded yet (ready for 1-tap download)")
                _statusMessage.value = "Ready to download (~205 MB offline · 768d)"
            }
        }
    }

    private fun createDownloadClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(25, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .callTimeout(0, TimeUnit.SECONDS) // Unlimited total call time for 174 MB weights
        .retryOnConnectionFailure(true)
        .followRedirects(true)
        .followSslRedirects(true)
        // HTTP/1.1 avoids OkHttp HTTP/2 stream resets (`Software caused connection abort`) on Samsung mobile/WiFi
        .protocols(listOf(Protocol.HTTP_1_1))
        .build()

    actual suspend fun downloadAndLoadModel() {
        withContext(Dispatchers.IO) {
            val dir = runCatching { modelDir() }.getOrElse {
                _statusMessage.value = "Context unavailable"
                return@withContext
            }
            val modelFile = File(dir, "model_q4.onnx")
            val weightsFile = File(dir, "model_q4.onnx_data")
            val tokenizerJson = File(dir, "tokenizer.json")
            val tokenizerCache = File(dir, "tokenizer.bin")

            val downloads = listOf(
                Triple("$BASE_URL/onnx/model_q4.onnx", modelFile, 0.5f),
                Triple("$BASE_URL/onnx/model_q4.onnx_data", weightsFile, 174f),
                Triple("$BASE_URL/tokenizer.json", tokenizerJson, 32f),
            )
            val httpClient = createDownloadClient()
            try {
                dir.mkdirs()
                _downloadProgress.value = 0f
                _statusMessage.value = "Downloading EmbeddingGemma 2 Q4 (~205 MB)..."
                val total = downloads.sumOf { it.third.toDouble() }.toFloat()
                var done = 0f
                for ((url, dest, weight) in downloads) {
                    val skip = dest.exists() || (dest == tokenizerJson && tokenizerCache.exists())
                    if (!skip) {
                        AppLog.i(LogTags.MEMORY, "LocalOnnx downloading ${dest.name} (resumable HTTP/1.1)...")
                        val base = done
                        downloadFileResumable(httpClient, url, dest) { frac, readMb, totalMb ->
                            _downloadProgress.value = ((base + frac * weight) / total).coerceIn(0f, 0.999f)
                            _statusMessage.value = if (totalMb > 0.0) {
                                "Downloading ${dest.name} (${readMb.toInt()}/${totalMb.toInt()} MB)..."
                            } else {
                                "Downloading ${dest.name} (${readMb.toInt()} MB)..."
                            }
                        }
                    }
                    done += weight
                    _downloadProgress.value = (done / total).coerceIn(0f, 0.999f)
                }
                _downloadProgress.value = 1f
                _statusMessage.value = "Building BPE tokenizer & loading ONNX..."
                loadModel()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                AppLog.e(LogTags.MEMORY, "LocalOnnx download failed: ${e.message}", e)
                _statusMessage.value = "Paused/Retry: ${e.message?.take(70)} (tap Download to resume)"
                _downloadProgress.value = -1f
            } finally {
                httpClient.dispatcher.executorService.shutdown()
                httpClient.connectionPool.evictAll()
            }
        }
    }

    actual fun deleteModelFiles() {
        runCatching {
            provider.clearInferenceDelegate()
            ortSession?.close()
            ortSession = null
            tokenizer = null
            _isModelLoaded.value = false
            _downloadProgress.value = -1f
            modelDir().deleteRecursively()
            _statusMessage.value = "Removed (~205 MB freed)"
            AppLog.i(LogTags.MEMORY, "LocalOnnx model files removed")
        }
    }

    /**
     * Bulletproof resumable download with HTTP `Range: bytes=<offset>-` and up to 6 automatic retries.
     * Preserves `.part` across mobile/WiFi drops or screen-off socket aborts so progress is NEVER lost!
     */
    private suspend fun downloadFileResumable(
        client: OkHttpClient,
        url: String,
        dest: File,
        onProgress: (fraction: Float, readMb: Double, totalMb: Double) -> Unit,
    ) {
        val part = File(dest.path + ".part")
        val maxAttempts = 6
        var lastError: Exception? = null

        for (attempt in 1..maxAttempts) {
            try {
                val existingBytes = if (part.exists()) part.length() else 0L
                val reqBuilder = Request.Builder()
                    .url(url)
                    .header("User-Agent", "PersonalAIBot-Trading/1.0")
                    .header("Accept-Encoding", "identity")
                if (existingBytes > 0L) {
                    reqBuilder.header("Range", "bytes=$existingBytes-")
                    AppLog.i(LogTags.MEMORY, "LocalOnnx resuming ${dest.name} from ${existingBytes / (1024 * 1024)} MB (attempt $attempt/$maxAttempts)")
                } else {
                    AppLog.d(LogTags.MEMORY, "LocalOnnx starting ${dest.name} (attempt $attempt/$maxAttempts)")
                }

                client.newCall(reqBuilder.build()).execute().use { response ->
                    if (response.code == 416) {
                        // Range not satisfiable -> either file already complete or corrupt offset; reset cleanly
                        part.delete()
                        throw IllegalStateException("HTTP 416 Range reset for ${dest.name}")
                    }
                    if (!response.isSuccessful && response.code != 206) {
                        throw IllegalStateException("HTTP ${response.code} for ${dest.name}")
                    }

                    val isPartial = response.code == 206 && existingBytes > 0L
                    val contentLen = response.body?.contentLength() ?: -1L
                    val expectedTotal = when {
                        isPartial && contentLen > 0L -> existingBytes + contentLen
                        contentLen > 0L -> contentLen
                        else -> -1L
                    }
                    var writtenTotal = if (isPartial) existingBytes else 0L
                    val bodyStream = response.body?.byteStream()
                        ?: throw IllegalStateException("Empty response body for ${dest.name}")

                    FileOutputStream(part, isPartial).use { output ->
                        val buffer = ByteArray(128 * 1024)
                        var lastLogMb = writtenTotal / (20L * 1024L * 1024L)
                        while (true) {
                            val read = bodyStream.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            writtenTotal += read
                            val readMb = writtenTotal.toDouble() / (1024.0 * 1024.0)
                            val totalMb = if (expectedTotal > 0L) expectedTotal.toDouble() / (1024.0 * 1024.0) else 0.0
                            val frac = if (expectedTotal > 0L) (writtenTotal.toFloat() / expectedTotal.toFloat()).coerceIn(0f, 1f) else 0f
                            onProgress(frac, readMb, totalMb)

                            val curStep = writtenTotal / (20L * 1024L * 1024L)
                            if (curStep > lastLogMb) {
                                lastLogMb = curStep
                                AppLog.d(LogTags.MEMORY, "LocalOnnx ${dest.name}: ${readMb.toInt()} / ${totalMb.toInt()} MB")
                            }
                        }
                        output.flush()
                    }

                    if (expectedTotal > 0L && writtenTotal < expectedTotal) {
                        throw IllegalStateException("Truncated ${dest.name}: got $writtenTotal / $expectedTotal bytes")
                    }
                }

                if (dest.exists()) dest.delete()
                if (!part.renameTo(dest)) throw IllegalStateException("Cannot move ${part.name} into place")
                AppLog.i(LogTags.MEMORY, "LocalOnnx downloaded ${dest.name} OK (${dest.length() / 1024} KB)")
                return
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                lastError = e
                val savedMb = if (part.exists()) part.length() / (1024 * 1024) else 0L
                AppLog.w(LogTags.MEMORY, "LocalOnnx attempt $attempt/$maxAttempts interrupted for ${dest.name} (saved=${savedMb}MB): ${e.message}")
                if (attempt < maxAttempts) {
                    val backoffMs = (attempt * 2_000L).coerceAtMost(8_000L)
                    _statusMessage.value = "Reconnecting ${dest.name} (${savedMb} MB saved, retry $attempt/$maxAttempts)..."
                    delay(backoffMs)
                }
            }
        }
        throw lastError ?: IllegalStateException("Failed to download ${dest.name}")
    }

    private suspend fun loadModel() = loadLock.withLock {
        withContext(Dispatchers.IO) {
            if (ortSession != null && tokenizer != null) {
                _isModelLoaded.value = true
                _statusMessage.value = "Active (EmbeddingGemma 2 Q4 · 768d Offline)"
                return@withContext
            }
            try {
                val dir = modelDir()
                val modelFile = File(dir, "model_q4.onnx")
                val tokenizerJson = File(dir, "tokenizer.json")
                val tokenizerCache = File(dir, "tokenizer.bin")

                val tok = loadTokenizer(tokenizerJson, tokenizerCache) ?: return@withContext
                AppLog.i(LogTags.MEMORY, "LocalOnnx loading ONNX session: ${modelFile.absolutePath}")
                val env = OrtEnvironment.getEnvironment()
                val session = env.createSession(modelFile.absolutePath)
                featureInputs = session.inputInfo
                    .filterKeys { it.endsWith("_features") }
                    .mapValues { (_, info) -> ((info.info as? TensorInfo)?.shape?.lastOrNull() ?: 512L).coerceAtLeast(1L) }
                check("sentence_embedding" in session.outputNames) {
                    "Missing sentence_embedding output: ${session.outputNames}"
                }

                ortEnv = env
                ortSession = session
                tokenizer = tok
                provider.setInferenceDelegate { text ->
                    withContext(Dispatchers.Default) { runInference(text) }
                }
                _isModelLoaded.value = true
                _downloadProgress.value = 1f
                _statusMessage.value = "Active (EmbeddingGemma 2 Q4 · 768d Offline)"
                AppLog.i(LogTags.MEMORY, "LocalOnnx READY — inputs=${session.inputNames} outputs=${session.outputNames}")
            } catch (e: Throwable) {
                AppLog.e(LogTags.MEMORY, "LocalOnnx load failed: ${e.message}", e)
                _statusMessage.value = "Load error: ${e.message?.take(80)}"
                _isModelLoaded.value = false
            }
        }
    }

    private fun loadTokenizer(tokenizerJson: File, tokenizerCache: File): GemmaBpeTokenizer? {
        if (tokenizerCache.exists()) {
            try {
                return GemmaBpeTokenizer.readFrom(tokenizerCache)
            } catch (e: Exception) {
                AppLog.w(LogTags.MEMORY, "Tokenizer cache corrupt — rebuilding: ${e.message}")
                tokenizerCache.delete()
            }
        }
        if (!tokenizerJson.exists()) return null
        val t0 = System.currentTimeMillis()
        val tok = readTokenizerJson(tokenizerJson)
        val tmp = File(tokenizerCache.path + ".part")
        tok.writeTo(tmp)
        if (tmp.renameTo(tokenizerCache)) tokenizerJson.delete()
        AppLog.i(LogTags.MEMORY, "LocalOnnx tokenizer.bin built in ${System.currentTimeMillis() - t0}ms")
        return tok
    }

    private fun readTokenizerJson(file: File): GemmaBpeTokenizer {
        val builder = GemmaBpeTokenizer.Builder()
        JsonReader(file.bufferedReader(Charsets.UTF_8, 1 shl 16)).use { reader ->
            reader.beginObject()
            while (reader.hasNext()) {
                if (reader.nextName() != "model") { reader.skipValue(); continue }
                reader.beginObject()
                while (reader.hasNext()) {
                    when (reader.nextName()) {
                        "vocab" -> {
                            reader.beginObject()
                            while (reader.hasNext()) builder.vocab(reader.nextName(), reader.nextInt())
                            reader.endObject()
                        }
                        "merges" -> {
                            reader.beginArray()
                            while (reader.hasNext()) {
                                if (reader.peek() == JsonToken.BEGIN_ARRAY) {
                                    reader.beginArray()
                                    val left = reader.nextString()
                                    val right = reader.nextString()
                                    while (reader.hasNext()) reader.skipValue()
                                    reader.endArray()
                                    builder.merge(left, right)
                                } else {
                                    val pair = reader.nextString()
                                    val cut = pair.indexOf(' ')
                                    if (cut > 0) builder.merge(pair.substring(0, cut), pair.substring(cut + 1))
                                }
                            }
                            reader.endArray()
                        }
                        else -> reader.skipValue()
                    }
                }
                reader.endObject()
            }
            reader.endObject()
        }
        return builder.build()
    }

    private fun runInference(text: String): List<Float> {
        val session = ortSession ?: return emptyList()
        val env = ortEnv ?: return emptyList()
        val tok = tokenizer ?: return emptyList()

        val tensors = mutableListOf<OnnxTensor>()
        val t0 = System.currentTimeMillis()
        return try {
            val inputIds = tok.encode(text, MAX_TOKENS)
            val shape = longArrayOf(1, inputIds.size.toLong())
            val inputs = mutableMapOf<String, OnnxTensor>()
            inputs["input_ids"] = OnnxTensor.createTensor(env, LongBuffer.wrap(inputIds), shape).also(tensors::add)
            inputs["attention_mask"] = OnnxTensor.createTensor(env, LongBuffer.wrap(LongArray(inputIds.size) { 1L }), shape).also(tensors::add)
            for ((name, width) in featureInputs) {
                inputs[name] = OnnxTensor.createTensor(env, FloatBuffer.allocate(0), longArrayOf(0, width)).also(tensors::add)
            }
            session.run(inputs, setOf("sentence_embedding")).use { result ->
                @Suppress("UNCHECKED_CAST")
                val batch = result.get(0).value as Array<FloatArray>
                batch.firstOrNull()?.toList().orEmpty()
            }.also {
                AppLog.d(LogTags.MEMORY, "LocalOnnx embed ${inputIds.size} tok -> ${it.size}d in ${System.currentTimeMillis() - t0}ms")
            }
        } catch (e: Exception) {
            AppLog.e(LogTags.MEMORY, "LocalOnnx inference error: ${e.message}", e)
            emptyList()
        } finally {
            tensors.forEach { it.close() }
        }
    }
}
