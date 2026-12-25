package com.velnox.app.core.auth

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

/** Dedicated buyer mobile-session origin. Never forward legacy API tokens; native credentials go only to this HTTPS origin. */
class MobileBrowserAuthApi(client: OkHttpClient) : AuthApi {
    private val client = client.newBuilder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()

    private suspend fun <T> request(path: String, body: JSONObject?, access: String? = null, passwordOwner: String? = null, sessionOwner: String? = null, parse: (JSONObject) -> T): ApiResult<T> = withContext(Dispatchers.IO) {
        try {
            val builder = Request.Builder().url("https://velshop.pages.dev/api/mobile-auth/$path")
                .header("Accept", "application/json").header("Cache-Control", "no-store")
            if (access != null && access.isNotBlank()) builder.header("Authorization", "Bearer $access")
            if (passwordOwner != null) builder.header("X-Velnox-Password-Owner", passwordOwner)
            if (sessionOwner != null) builder.header("X-Velnox-Session-Owner", sessionOwner)
            if (body != null) builder.post(body.toString().toRequestBody("application/json".toMediaType()))
            else if (path == "provisional/logout") builder.post(ByteArray(0).toRequestBody(null))
            client.newCall(builder.build()).execute().use { response ->
                if (!response.isSuccessful) {
                    val errorCode = runCatching { JSONObject(response.peekBody(4096).string()).optJSONObject("error")?.optString("code") }.getOrNull()
                    return@withContext ApiResult.Error(when {
                    response.code == 400 && errorCode in setOf("BOT_VERIFICATION_FAILED","TURNSTILE_FAILED","TURNSTILE_VERIFICATION_FAILED") -> AuthError.BotVerificationFailed
                    response.code == 400 && path in setOf("provisional/login","provisional/register") -> AuthError.ValidationOrVerification
                    response.code == 400 && errorCode == "INVALID_CURRENT_PASSWORD" -> AuthError.InvalidCredentials
                    response.code == 409 && path in setOf("provisional/change-password","provisional/revoke-other-sessions") -> AuthError.Unauthorized
                    response.code == 400 -> AuthError.Validation
                    response.code == 401 -> if (path.endsWith("login")) AuthError.InvalidCredentials else AuthError.Unauthorized
                    response.code == 403 -> AuthError.AccountDisabled
                    response.code == 429 -> AuthError.RateLimited
                    else -> AuthError.Server
                    })
                }
                val json = JSONObject(response.body?.string() ?: return@withContext ApiResult.Error(AuthError.Server))
                if (!json.optBoolean("success", false)) return@withContext ApiResult.Error(AuthError.Server)
                ApiResult.Ok(parse(json.optJSONObject("data") ?: JSONObject()))
            }
        } catch (_: IOException) {
            ApiResult.Error(AuthError.Network)
        } catch (_: Exception) {
            ApiResult.Error(AuthError.Server)
        }
    }

    override suspend fun turnstileRequired(register: Boolean): Boolean {
        val result = request("status", null) { data ->
            // Do not coerce strings or missing fields to booleans. Any ambiguity is protected.
            val loginRequired = data.opt("loginTurnstileRequired")
            val registerRequired = data.opt("registerTurnstileRequired")
            if (data.opt("passwordLogin") != true || loginRequired !is Boolean || registerRequired !is Boolean) true
            else if (register) registerRequired else loginRequired
        }
        return when (result) {
            is ApiResult.Ok -> result.value
            is ApiResult.Error -> true
        }
    }

    override suspend fun mobilePlan(register: Boolean): MobileAuthPlan {
        val result = request("provisional/status", null) { data ->
            data.opt("enabled") == true && data.opt("turnstileRequired") == true && data.opt("accountType") == "marketplace"
        }
        // Public flow always uses a genuine challenge. Never inherit the pilot exception.
        if (result is ApiResult.Ok && result.value) return MobileAuthPlan(true, true)
        return MobileAuthPlan(false, true, available = false)
    }

    override suspend fun sessionManagementAvailable(): Boolean {
        val result=request("provisional/status",null){data->data.opt("enabled")==true&&data.opt("accountType")=="marketplace"&&data.opt("sessionManagement")==true}
        return result is ApiResult.Ok && result.value
    }
    override suspend fun manageMarketplaceSessions(token:String,owner:String,currentPassword:String?):ApiResult<MarketplaceSessionSummary>{
        if(!token.matches(Regex("^[a-f0-9]{64}$"))||!owner.matches(Regex("^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$")))return ApiResult.Error(AuthError.Unauthorized)
        val path=if(currentPassword==null)"provisional/session-summary" else "provisional/revoke-other-sessions"
        return request(path,currentPassword?.let{JSONObject().put("currentPassword",it)},token,sessionOwner=owner){data->
            require(data.opt("owner")==owner&&data.opt("currentSurface")=="mobile")
            val expiry=data.getString("currentExpiresAt");java.time.Instant.parse(expiry)
            fun count(k:String):Int {val v=data.opt(k);require(v is Number&&v.toLong() in 0..Int.MAX_VALUE.toLong()&&v.toDouble()==v.toLong().toDouble());return v.toInt()}
            val web=count("webCount");val mobile=count("mobileCount");val seller=count("sellerCount");val other=count("otherCount")
            require(mobile>=1&&web.toLong()+mobile+seller==other.toLong()+1)
            val revoked=if(currentPassword==null)null else count("revokedCount")
            MarketplaceSessionSummary(owner,expiry,web,mobile,seller,other,revoked)
        }
    }

    override suspend fun passwordChangeAvailable(): Boolean {
        val result = request("provisional/status", null) { data ->
            data.opt("enabled") == true && data.opt("accountType") == "marketplace" && data.opt("passwordChange") == true
        }
        return result is ApiResult.Ok && result.value
    }

    override suspend fun changeMarketplacePassword(token: String, owner: String, current: String, next: String): ApiResult<Unit> {
        if (!token.matches(Regex("^[a-f0-9]{64}$")) || !owner.matches(Regex("^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$"))) return ApiResult.Error(AuthError.Unauthorized)
        return request("provisional/change-password", JSONObject().put("currentPassword", current).put("newPassword", next), token, owner) { data ->
            require(data.opt("owner") == owner && data.opt("changed") == true && data.opt("reauthenticate") == true)
        }
    }

    private fun provisionalUser(data: JSONObject): AuthUser {
        val id = data.getString("accountId")
        val email = data.getString("email")
        require(id.matches(Regex("^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")) &&
            email.isNotBlank() && data.opt("emailVerified") is Boolean &&
            data.getString("scope") == "provisional-browse" && data.opt("accountType") == "marketplace")
        return AuthUser(id, email, data.getString("name"), "customer",
            emailVerified = data.getBoolean("emailVerified"), scope = "provisional-browse", accountType = "marketplace")
    }

    override suspend fun provisionalLogin(email: String, password: String, turnstileToken: String): ApiResult<AuthSession> {
        if (turnstileToken.isBlank() || turnstileToken.length > 2048) return ApiResult.Error(AuthError.BotVerificationFailed)
        return request("provisional/login", JSONObject().put("email", email).put("password", password).put("turnstileToken", turnstileToken)) { data ->
            val access = data.getString("accessToken")
            val expiry = data.getLong("expiresIn")
            require(access.matches(Regex("^[0-9a-f]{64}$")) && expiry in 1L..86400L && data.getString("tokenType") == "Bearer" &&
                data.isNull("refreshToken"))
            AuthSession(access, provisionalUser(data.getJSONObject("user")), null, expiry, PROVISIONAL_MOBILE_FLAVOR)
        }
    }
    override suspend fun provisionalRegister(name: String, email: String, password: String, turnstileToken: String): ApiResult<Unit> {
        if (turnstileToken.isBlank() || turnstileToken.length > 2048) return ApiResult.Error(AuthError.BotVerificationFailed)
        return request("provisional/register", JSONObject().put("name", name).put("email", email).put("password", password).put("turnstileToken", turnstileToken)) { data ->
            require(data.opt("accepted") == true && data.opt("emailVerified") == false)
        }
    }

    override suspend fun sessionMe(token: String, backendFlavor: String?): ApiResult<AuthUser> =
        if (backendFlavor == PROVISIONAL_MOBILE_FLAVOR)
            request("provisional/me", null, token) { provisionalUser(it.getJSONObject("user")) }
        else me(token)
    override suspend fun sessionLogout(token: String, refreshToken: String?, backendFlavor: String?): ApiResult<Unit> =
        if (backendFlavor == PROVISIONAL_MOBILE_FLAVOR)
            request("provisional/logout", null, token) { Unit }
        else logout(token, refreshToken)

    private fun user(data: JSONObject): AuthUser {
        val id = data.getString("id")
        val email = data.getString("email")
        val role = data.getString("role")
        require(id.isNotBlank() && email.isNotBlank() && role == "customer")
        return AuthUser(id, email, data.optString("name", "").takeUnless { it == "null" } ?: "", role)
    }

    private fun tokens(data: JSONObject): AuthTokens {
        val access = data.getString("accessToken")
        val refresh = data.getString("refreshToken")
        val expiry = data.getLong("expiresIn")
        require(access.isNotBlank() && refresh.isNotBlank() && data.getString("tokenType") == "Bearer" && expiry in 1L..900L)
        return AuthTokens(access, refresh, expiry)
    }

    override suspend fun verifiedLogin(email: String, password: String, turnstileToken: String): ApiResult<AuthSession> =
        request("login", JSONObject().put("email", email).put("password", password).put("turnstileToken", turnstileToken)) { data ->
            val t = tokens(data.getJSONObject("tokens"))
            AuthSession(t.accessToken, user(data.getJSONObject("user")), t.refreshToken, t.expiresIn, backendFlavor = "mobile-native-qa")
        }
    override suspend fun verifiedRegister(name: String, email: String, password: String, turnstileToken: String): ApiResult<Unit> =
        request("register", JSONObject().put("name", name).put("email", email).put("password", password).put("turnstileToken", turnstileToken)) { Unit }
    override suspend fun me(token: String): ApiResult<AuthUser> = request("me", null, token) { user(it.getJSONObject("user")) }
    override suspend fun refresh(refreshToken: String): ApiResult<AuthTokens> =
        request("refresh", JSONObject().put("refreshToken", refreshToken), parse = ::tokens)
    override suspend fun logout(token: String, refreshToken: String?): ApiResult<Unit> =
        request("logout", JSONObject().apply { refreshToken?.let { put("refreshToken", it) } }, token) { Unit }

    private fun unavailable(): ApiResult.Error = ApiResult.Error(AuthError.ProviderUnavailable)
    override suspend fun login(email: String, password: String): ApiResult<AuthSession> = unavailable()
    override suspend fun register(name: String, email: String, password: String): ApiResult<AuthSession> = unavailable()
    override suspend fun forgotPassword(email: String): ApiResult<Unit> = unavailable()
    override suspend fun resetPassword(token: String, password: String): ApiResult<Unit> = unavailable()
    override suspend fun googleSignIn(idToken: String): ApiResult<AuthSession> = unavailable()
    override suspend fun linkGoogle(idToken: String, sessionToken: String): ApiResult<Unit> = unavailable()
    override suspend fun googleClientId(): ApiResult<String?> = ApiResult.Ok(null)
}
