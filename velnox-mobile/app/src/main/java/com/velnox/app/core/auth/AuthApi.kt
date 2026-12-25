package com.velnox.app.core.auth

/**
 * The authentication calls the app makes against the Velnox API.
 * Supports both Cloudflare Workers v1 API and Express legacy API.
 */
interface AuthApi {

    /** Only a canonical server response explicitly permitting QA login can skip the challenge. */
    suspend fun turnstileRequired(register: Boolean): Boolean = true

    suspend fun mobilePlan(register: Boolean): MobileAuthPlan =
        MobileAuthPlan(false, turnstileRequired(register))

    suspend fun provisionalLogin(email: String, password: String, turnstileToken: String): ApiResult<AuthSession> =
        ApiResult.Error(AuthError.ProviderUnavailable)
    suspend fun provisionalRegister(name: String, email: String, password: String, turnstileToken: String): ApiResult<Unit> =
        ApiResult.Error(AuthError.ProviderUnavailable)
    suspend fun sessionManagementAvailable(): Boolean = false
    suspend fun manageMarketplaceSessions(token:String,owner:String,currentPassword:String?=null):ApiResult<MarketplaceSessionSummary> =
        ApiResult.Error(AuthError.ProviderUnavailable)
    suspend fun passwordChangeAvailable(): Boolean = false
    suspend fun changeMarketplacePassword(token: String, owner: String, current: String, next: String): ApiResult<Unit> =
        ApiResult.Error(AuthError.ProviderUnavailable)
    suspend fun sessionMe(token: String, backendFlavor: String?): ApiResult<AuthUser> = me(token)
    suspend fun sessionLogout(token: String, refreshToken: String?, backendFlavor: String?): ApiResult<Unit> = logout(token, refreshToken)

    suspend fun verifiedLogin(email: String, password: String, turnstileToken: String): ApiResult<AuthSession> = ApiResult.Error(AuthError.ProviderUnavailable)
    suspend fun verifiedRegister(name: String, email: String, password: String, turnstileToken: String): ApiResult<Unit> = ApiResult.Error(AuthError.ProviderUnavailable)

    suspend fun login(email: String, password: String): ApiResult<AuthSession>

    suspend fun register(name: String, email: String, password: String): ApiResult<AuthSession>

    /** Validates a token against the server and returns the account behind it. */
    suspend fun me(token: String): ApiResult<AuthUser>

    /** Rotates an expired access token using the long-lived refresh token. */
    suspend fun refresh(refreshToken: String): ApiResult<AuthTokens> =
        ApiResult.Error(AuthError.Network)

    /** Revokes tokens server-side. Callers treat a failure as non-fatal. */
    suspend fun logout(token: String): ApiResult<Unit> = logout(token, null)

    suspend fun logout(token: String, refreshToken: String?): ApiResult<Unit> = logout(token)

    /**
     * `POST /api/auth/forgot-password` — asks for a reset link.
     */
    suspend fun forgotPassword(email: String): ApiResult<Unit>

    /** `POST /api/auth/reset-password` — consumes a reset token. */
    suspend fun resetPassword(token: String, password: String): ApiResult<Unit>

    /**
     * `POST /api/v1/auth/google` or `POST /api/auth/mobile/google` — exchanges a Google ID token for a session.
     */
    suspend fun googleSignIn(idToken: String): ApiResult<AuthSession>

    /**
     * `POST /api/v1/auth/line` or `POST /api/auth/mobile/line` — exchanges a LINE ID token for a session.
     */
    suspend fun lineSignIn(idToken: String, nonce: String? = null): ApiResult<AuthSession> =
        ApiResult.Error(AuthError.ProviderUnavailable)

    /**
     * `POST /api/auth/mobile/link` — attaches a Google identity to the account
     * that is already signed in.
     */
    suspend fun linkGoogle(idToken: String, sessionToken: String): ApiResult<Unit>

    /**
     * `GET /api/auth/mobile/config` — the deployment's public Google client id.
     * `null` when the deployment does not publish one.
     */
    suspend fun googleClientId(): ApiResult<String?>
}
