package com.velnox.app.core.network

import coil.intercept.Interceptor
import coil.request.CachePolicy
import coil.request.ImageResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Only approved public product images may be rendered by the primary marketplace. */
object CanonicalProductImage {
    private const val ORIGIN = "https://velshop.pages.dev"
    private val url = Regex("^https://velshop\\.pages\\.dev/api/product-media/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$")
    const val MAX_BYTES = 5 * 1024 * 1024

    fun approved(value: String?): String? = value?.takeIf { url.matches(it) }
    fun productionCatalog(host: String): Boolean = host.trimEnd('/') in setOf(
        ORIGIN, "https://velnox-api.ma0979354966-js91934.workers.dev"
    )
    fun resolve(value: String?, host: String, dialect: BackendDialect): String? =
        if (productionCatalog(host)) approved(value) else VelnoxMediaUrlResolver.resolve(value, host, dialect)

    private val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .connectTimeout(12, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS).build()

    /** No app session, cookies, redirect, disk cache, or unbounded allocation. */
    internal fun fetch(value: String, http: OkHttpClient = client): ByteArray {
        if (approved(value) == null) throw IOException("Invalid product image")
        val request = Request.Builder().url(value).get()
            .header("Accept", "image/png, image/jpeg, image/webp")
            .header("Cache-Control", "no-store")
            .header("Accept-Encoding", "identity").build()
        http.newCall(request).execute().use { response ->
            if (response.code != 200 || response.request.url.toString() != value) throw IOException("Image unavailable")
            val type = response.header("Content-Type")
            if (type !in setOf("image/jpeg", "image/png", "image/webp")) throw IOException("Invalid image type")
            val length = response.header("Content-Length")?.toLongOrNull()
            if (length == null || length !in 1L..MAX_BYTES.toLong()) throw IOException("Invalid image length")
            if (response.header("Content-Encoding")?.let { it != "identity" } == true) throw IOException("Encoded image")
            val source = response.body?.source() ?: throw IOException("Missing image")
            // Request at most the declared size plus one byte, then reject overlong or truncated bodies.
            val bytes = source.readByteArray(length)
            if (!source.exhausted() || !signature(type, bytes)) throw IOException("Invalid image content")
            return bytes
        }
    }

    private fun signature(type: String?, b: ByteArray): Boolean = when (type) {
        "image/png" -> b.size >= 8 && b.copyOfRange(0, 8).contentEquals(byteArrayOf(-119,80,78,71,13,10,26,10))
        "image/jpeg" -> b.size >= 3 && b[0] == (-1).toByte() && b[1] == (-40).toByte() && b[2] == (-1).toByte()
        "image/webp" -> b.size >= 12 && b.copyOfRange(0,4).contentEquals("RIFF".toByteArray()) && b.copyOfRange(8,12).contentEquals("WEBP".toByteArray())
        else -> false
    }

    class ImageInterceptor : Interceptor {
        override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
            val value = chain.request.data as? String
            if (approved(value) == null) return chain.proceed(chain.request)
            val bytes = withContext(Dispatchers.IO) { fetch(requireNotNull(value)) }
            // Coil receives validated local bytes; never retain a revoked product image in its caches.
            return chain.proceed(chain.request.newBuilder()
                .data(bytes).memoryCachePolicy(CachePolicy.DISABLED).diskCachePolicy(CachePolicy.DISABLED)
                .networkCachePolicy(CachePolicy.DISABLED).build())
        }
    }
}
