package com.velnox.app.core.auth

import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class MobileBrowserAuthApiTest {
    private val account = """{"id":"buyer","email":"test@example.invalid","name":"Test","role":"customer"}"""
    private val tokens = """{"accessToken":"access","refreshToken":"refresh","expiresIn":900,"tokenType":"Bearer"}"""
    @Test fun exactOriginNoCookiesAndNativeCredentialTokenShapes() = runBlocking {
        val seen = mutableListOf<String>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            assertEquals("https", request.url.scheme)
            assertEquals("velshop.pages.dev", request.url.host)
            assertNull(request.header("Origin"))
            assertNull(request.header("Cookie"))
            val payload = Buffer().also { request.body?.writeTo(it) }.readUtf8()
            val path = request.url.encodedPath
            seen.add(path)
            val data = when (path) {
                "/api/mobile-auth/login" -> {
                    assertEquals("POST", request.method)
                    assertEquals(setOf("email","password","turnstileToken"), JSONObject(payload).keys().asSequence().toSet())
                    """{"user":$account,"tokens":$tokens}"""
                }
                "/api/mobile-auth/register" -> {
                    assertEquals(setOf("email","password","name","turnstileToken"), JSONObject(payload).keys().asSequence().toSet())
                    "{}"
                }
                "/api/mobile-auth/me" -> {
                    assertEquals("GET", request.method)
                    assertEquals("Bearer access", request.header("Authorization"))
                    """{"user":$account}"""
                }
                "/api/mobile-auth/refresh" -> {
                    assertEquals("refresh", JSONObject(payload).getString("refreshToken"))
                    tokens
                }
                "/api/mobile-auth/logout" -> {
                    assertEquals("refresh", JSONObject(payload).getString("refreshToken"))
                    assertEquals("Bearer access", request.header("Authorization"))
                    "{}"
                }
                else -> error("Unexpected request")
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(if (path.endsWith("/register")) 201 else 200).message("OK")
                .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build()
        val api = MobileBrowserAuthApi(client)
        val session = (api.verifiedLogin("test@example.invalid", "password", "challenge") as ApiResult.Ok).value
        assertEquals("buyer", session.user.id)
        assertEquals("refresh", session.refreshToken)
        assertEquals("mobile-native-qa", session.backendFlavor)
        assertEquals("buyer", (api.me("access") as ApiResult.Ok).value.id)
        assertEquals("refresh", (api.refresh("refresh") as ApiResult.Ok).value.refreshToken)
        assertTrue(api.logout("access","refresh") is ApiResult.Ok)
        assertTrue(api.login("anything","PASSWORD") is ApiResult.Error)
        assertTrue(api.verifiedRegister("Test","test@example.invalid","password","challenge") is ApiResult.Ok)
        assertEquals(5, seen.size)
    }
    @Test fun roleMismatchAndFailedExchangeAreNotLogin() = runBlocking {
        val api = MobileBrowserAuthApi(OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"success":true,"data":{"user":${account.replace("customer","seller")},"tokens":$tokens}}""".toResponseBody("application/json".toMediaType())).build()
        }.build())
        assertTrue(api.verifiedLogin("test@example.invalid", "password", "challenge") is ApiResult.Error)
    }

    @Test fun directLoginAndRegistrationRequireExplicitServerFlagsAndSendEmptyChallenge() = runBlocking {
        val seen = mutableListOf<String>()
        val api = MobileBrowserAuthApi(OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            assertEquals("velshop.pages.dev", request.url.host)
            assertNull(request.header("Cookie")); assertNull(request.header("Origin"))
            seen += request.url.encodedPath
            val data = if (request.url.encodedPath.endsWith("status")) {
                assertEquals("GET", request.method)
                """{"passwordLogin":true,"loginTurnstileRequired":false,"registerTurnstileRequired":false}"""
            } else {
                assertEquals("POST", request.method)
                val payload = JSONObject(Buffer().also { request.body!!.writeTo(it) }.readUtf8())
                assertEquals("", payload.getString("turnstileToken"))
                if (request.url.encodedPath.endsWith("register")) "{}" else """{"user":$account,"tokens":$tokens}"""
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(if (request.url.encodedPath.endsWith("register")) 201 else 200).message("OK")
                .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build())
        assertFalse(api.turnstileRequired(register = false))
        assertTrue(api.verifiedLogin("test@example.invalid","password","") is ApiResult.Ok)
        assertFalse(api.turnstileRequired(register = true))
        assertTrue(api.verifiedRegister("Test","test@example.invalid","password","") is ApiResult.Ok)
        assertEquals(listOf("/api/mobile-auth/status","/api/mobile-auth/login","/api/mobile-auth/status","/api/mobile-auth/register"), seen)
    }

    @Test fun malformedOrUnavailableStatusAlwaysRequiresChallenge() = runBlocking {
        val variants = listOf(
            200 to """{"passwordLogin":true,"registerTurnstileRequired":true}""",
            200 to """{"passwordLogin":true,"loginTurnstileRequired":"false","registerTurnstileRequired":true}""",
            200 to """{"passwordLogin":false,"loginTurnstileRequired":false,"registerTurnstileRequired":true}""",
            200 to """{"passwordLogin":true,"loginTurnstileRequired":false,"registerTurnstileRequired":"false"}""",
            200 to """{"passwordLogin":true,"loginTurnstileRequired":true,"registerTurnstileRequired":true}""",
            503 to "{}"
        )
        for ((status, data) in variants) {
            val api = MobileBrowserAuthApi(OkHttpClient.Builder().addInterceptor { chain ->
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("status")
                    .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
            }.build())
            assertTrue("Expected login protection for $data", api.turnstileRequired(register = false))
            assertTrue("Expected registration protection for $data", api.turnstileRequired(register = true))
        }
    }
}
