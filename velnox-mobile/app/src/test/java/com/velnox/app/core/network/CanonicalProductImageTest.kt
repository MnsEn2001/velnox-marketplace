package com.velnox.app.core.network

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class CanonicalProductImageTest {
    private val url = "https://velshop.pages.dev/api/product-media/11111111-1111-4111-8111-111111111111"
    private val png = byteArrayOf(-119,80,78,71,13,10,26,10,0)
    private var calls = 0

    private fun fixture(code: Int = 200, mime: String = "image/png", bytes: ByteArray = png,
                        length: String? = bytes.size.toString()): OkHttpClient =
        OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).addInterceptor { chain ->
            calls++
            assertEquals(url, chain.request().url.toString())
            assertNull(chain.request().header("Authorization"))
            assertNull(chain.request().header("Cookie"))
            assertEquals("no-store", chain.request().header("Cache-Control"))
            Response.Builder().request(chain.request()).code(code).message("fixture").protocol(Protocol.HTTP_1_1)
                .header("Content-Type", mime)
                .apply { if (length != null) header("Content-Length", length); if (code == 302) header("Location", "https://example.invalid/private") }
                .body(bytes.toResponseBody(mime.toMediaType())).build()
        }.build()

    @Test fun exactCanonicalUrlOnly() {
        assertEquals(url, CanonicalProductImage.approved(url))
        listOf(url + "?token=x", url + "#x", url.replace("https:", "http:"),
            url.replace("velshop.pages.dev", "velshop.pages.dev.evil.invalid"),
            url.replace("velshop.pages.dev", "user@velshop.pages.dev"), url.replace("product-media", "private-media"),
            "file:///tmp/test.png", "data:image/png;base64,a", url.replace("pages.dev/","pages.dev:443/")).forEach {
            assertNull(CanonicalProductImage.approved(it))
        }
        assertNull(CanonicalProductImage.resolve("https://example.invalid/asset.png","https://velshop.pages.dev",BackendDialect.WORKERS_V1))
        assertEquals("https://example.invalid/asset.png",CanonicalProductImage.resolve("https://example.invalid/asset.png","https://fixture.test",BackendDialect.WORKERS_V1))
    }

    @Test fun boundedValidatedReadAndNoCredentialHeaders() {
        assertArrayEquals(png, CanonicalProductImage.fetch(url, fixture()))
        assertEquals(1,calls)
        assertThrows(IOException::class.java) { CanonicalProductImage.fetch(url + "?x=y", fixture()) }
        assertEquals(1,calls)
    }

    @Test fun rejectsRedirectsErrorsBadBytesMissingOrExcessLength() {
        listOf(fixture(code=302), fixture(code=404), fixture(mime="image/svg+xml"),
            fixture(bytes=byteArrayOf(1,2,3)), fixture(length=null),
            fixture(length=(CanonicalProductImage.MAX_BYTES+1).toString()),
            fixture(length=(png.size-1).toString()),fixture(length=(png.size+1).toString())).forEach {
            assertThrows(IOException::class.java) { CanonicalProductImage.fetch(url,it) }
        }
        assertEquals(8,calls)
    }
}
