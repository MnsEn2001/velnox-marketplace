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
    @Test fun passwordChangeUsesExactOwnerAndBearerAndRejectsWrongEcho() = runBlocking {
        val owner="11111111-1111-4111-8111-111111111111"
        val token="b".repeat(64)
        var wrong=false
        var wrongPassword=false
        val client=OkHttpClient.Builder().addInterceptor { chain ->
            val r=chain.request()
            assertEquals("https",r.url.scheme);assertEquals("velshop.pages.dev",r.url.host)
            assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            val payload=when(r.url.encodedPath) {
                "/api/mobile-auth/provisional/status" -> """{"enabled":true,"accountType":"marketplace","passwordChange":true}"""
                "/api/mobile-auth/provisional/change-password" -> {
                    assertEquals("POST",r.method)
                    assertEquals("Bearer $token",r.header("Authorization"))
                    assertEquals(owner,r.header("X-Velnox-Password-Owner"))
                    val content=JSONObject(Buffer().also { r.body?.writeTo(it) }.readUtf8())
                    assertEquals(setOf("currentPassword","newPassword"),content.keys().asSequence().toSet())
                    assertEquals("OldTest123",content.getString("currentPassword"))
                    assertEquals("NewTest123",content.getString("newPassword"))
                    """{"owner":"${if(wrong) "22222222-2222-4222-8222-222222222222" else owner}","changed":true,"reauthenticate":true}"""
                }
                else -> error("Unexpected route")
            }
            val response=if(wrongPassword) """{"success":false,"error":{"code":"INVALID_CURRENT_PASSWORD"}}""" else """{"success":true,"data":$payload}"""
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(if(wrongPassword)400 else 200).message("fixture").body(response.toResponseBody("application/json".toMediaType())).build()
        }.build()
        val api=MobileBrowserAuthApi(client)
        assertTrue(api.passwordChangeAvailable())
        assertTrue(api.changeMarketplacePassword(token,owner,"OldTest123","NewTest123") is ApiResult.Ok)
        wrong=true
        assertEquals(ApiResult.Error(AuthError.Server),api.changeMarketplacePassword(token,owner,"OldTest123","NewTest123"))
        wrongPassword=true
        assertEquals(ApiResult.Error(AuthError.InvalidCredentials),api.changeMarketplacePassword(token,owner,"OldTest123","NewTest123"))
    }
    @Test fun sessionManagementUsesCurrentOwnerAndRejectsForeignOrInvalidSummary() = runBlocking {
        val owner="11111111-1111-4111-8111-111111111111";val token="a".repeat(64)
        var wrong=false;var revoked=false
        val client=OkHttpClient.Builder().addInterceptor { chain ->
            val r=chain.request();assertEquals("velshop.pages.dev",r.url.host)
            assertNull(r.header("Cookie"));assertNull(r.header("Origin"))
            val body=when(r.url.encodedPath){
                "/api/mobile-auth/provisional/status" -> """{"enabled":true,"accountType":"marketplace","sessionManagement":true}"""
                "/api/mobile-auth/provisional/session-summary","/api/mobile-auth/provisional/revoke-other-sessions" -> {
                    assertEquals("Bearer $token",r.header("Authorization"));assertEquals(owner,r.header("X-Velnox-Session-Owner"))
                    val common="""{"owner":"${if(wrong)"22222222-2222-4222-8222-222222222222" else owner}","currentSurface":"mobile","currentExpiresAt":"2026-12-25T08:00:00Z","webCount":${if(revoked)0 else 1},"mobileCount":1,"sellerCount":${if(revoked)0 else 1},"otherCount":${if(revoked)0 else 2}"""
                    if(r.method=="POST"){assertEquals("Fixture123",JSONObject(Buffer().also{r.body?.writeTo(it)}.readUtf8()).getString("currentPassword"));common+""","revokedCount":2}"""}else common+"}"
                }
                else -> error("Unexpected route")
            }
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body("""{"success":true,"data":$body}""".toResponseBody("application/json".toMediaType())).build()
        }.build()
        val api=MobileBrowserAuthApi(client)
        assertTrue(api.sessionManagementAvailable())
        assertEquals(2,(api.manageMarketplaceSessions(token,owner) as ApiResult.Ok).value.otherCount)
        wrong=true;assertEquals(ApiResult.Error(AuthError.Server),api.manageMarketplaceSessions(token,owner))
        wrong=false;revoked=true
        val after=(api.manageMarketplaceSessions(token,owner,"Fixture123") as ApiResult.Ok).value
        assertEquals(0,after.otherCount);assertEquals(2,after.revokedCount);assertEquals(1,after.mobileCount)
    }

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

    @Test fun provisionalScopeStaysIsolatedThroughRegistrationLoginRestoreLogout() = runBlocking {
        val seen = mutableListOf<String>()
        val provisionalToken = "a".repeat(64)
        val provisional = """{"accountId":"11111111-1111-4111-8111-111111111111","email":"buyer@example.invalid","name":"Buyer","emailVerified":false,"scope":"provisional-browse","accountType":"marketplace"}"""
        val api = MobileBrowserAuthApi(OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            seen += path
            assertNull(request.header("Cookie"))
            assertNull(request.header("Origin"))
            assertEquals("velshop.pages.dev", request.url.host)
            val data = when (path) {
                "/api/mobile-auth/provisional/status" -> """{"enabled":true,"turnstileRequired":true,"accountType":"marketplace"}"""
                "/api/mobile-auth/provisional/register" -> {
                    assertEquals("genuine", JSONObject(Buffer().also { request.body!!.writeTo(it) }.readUtf8()).getString("turnstileToken"))
                    """{"accepted":true,"emailVerified":false}"""
                }
                "/api/mobile-auth/provisional/login" -> """{"user":$provisional,"accessToken":"$provisionalToken","tokenType":"Bearer","expiresIn":86400}"""
                "/api/mobile-auth/provisional/me" -> {
                    assertEquals("Bearer $provisionalToken", request.header("Authorization"))
                    """{"user":$provisional}"""
                }
                "/api/mobile-auth/provisional/logout" -> {
                    assertEquals("POST", request.method)
                    assertEquals("Bearer $provisionalToken", request.header("Authorization"))
                    assertEquals(0L, request.body!!.contentLength())
                    "{}"
                }
                else -> error("A provisional credential reached another scope: $path")
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(if (path.endsWith("register")) 202 else 200).message("OK")
                .body("""{"success":true,"data":$data}""".toResponseBody("application/json".toMediaType())).build()
        }.build())
        val store = object : com.velnox.app.core.session.SessionStore {
            var state: com.velnox.app.core.session.StoredSession? = null
            override suspend fun read() = state
            override suspend fun write(session: com.velnox.app.core.session.StoredSession) { state = session }
            override suspend fun clear() { state = null }
        }
        var now = 10000L
        val sessions = com.velnox.app.core.session.SessionManager(store) { now }
        val repo = AuthRepository(api, sessions)
        val plan = repo.mobilePlan(register = true)
        assertTrue(plan.provisional && plan.turnstileRequired)
        assertTrue(repo.registerMobile("Buyer","buyer@example.invalid","Test1234","",plan) is ApiResult.Error)
        assertTrue(repo.registerMobile("Buyer","buyer@example.invalid","Test1234","genuine",plan) is ApiResult.Ok)
        assertNull(store.state)
        val user = (repo.signInMobile("buyer@example.invalid","Test1234","genuine",plan) as SignInResult.Success).user
        assertEquals(false, user.emailVerified)
        assertEquals("provisional-browse", user.scope)
        assertEquals(PROVISIONAL_MOBILE_FLAVOR, store.state?.backendFlavor)
        assertNull(store.state?.refreshToken)
        assertEquals(user, (repo.restore() as RestoreOutcome.Active).user)
        repo.signOut()
        assertNull(store.state)
        assertTrue(repo.signInMobile("buyer@example.invalid","Test1234","genuine",plan) is SignInResult.Success)
        now += 86400001
        assertEquals(RestoreOutcome.Expired, repo.restore())
        assertNull(store.state)
        assertEquals(6, seen.size)
    }

    @Test fun explicitVerificationFailureDistinguishedFromLegacyAmbiguousValidation()=runBlocking {
        for ((code,expected) in listOf("BOT_VERIFICATION_FAILED" to AuthError.BotVerificationFailed,"VALIDATION_ERROR" to AuthError.ValidationOrVerification)) {
            var calls=0
            val api=MobileBrowserAuthApi(OkHttpClient.Builder().addInterceptor { chain->
                calls++
                val r=chain.request()
                assertEquals("/api/mobile-auth/provisional/register",r.url.encodedPath)
                val body=JSONObject(Buffer().also{r.body!!.writeTo(it)}.readUtf8())
                assertEquals(setOf("name","email","password","turnstileToken"),body.keys().asSequence().toSet())
                assertEquals("provider-token",body.getString("turnstileToken"))
                assertEquals("Test1234",body.getString("password"))
                Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(400).message("Rejected")
                    .body("""{"success":false,"error":{"code":"$code"}}""".toResponseBody("application/json".toMediaType())).build()
            }.build())
            assertEquals(ApiResult.Error(expected),api.provisionalRegister("Buyer","buyer@example.invalid","Test1234","provider-token"))
            assertEquals(1,calls)
        }
    }
}
