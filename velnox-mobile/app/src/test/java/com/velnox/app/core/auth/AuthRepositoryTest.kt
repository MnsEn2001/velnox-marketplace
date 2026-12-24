package com.velnox.app.core.auth

import com.velnox.app.core.session.SessionManager
import com.velnox.app.core.session.SessionStore
import com.velnox.app.core.session.StoredSession
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/**
 * The rules that make a client-side flag insufficient.
 *
 * Every case here is about *not* trusting something: a token is only valid if the
 * API says so, an unreachable API is never success, and a failure never leaves a
 * usable session behind.
 */
class AuthRepositoryTest {

    @Test fun passwordChangeRevokesOnlyCapturedSession() = runBlocking {
        val store = object : SessionStore {
            private var value:StoredSession?=null
            override suspend fun read()=value
            override suspend fun write(session:StoredSession){value=session}
            override suspend fun clear(){value=null}
        }
        val sessions=SessionManager(store)
        val api=FakeApi()
        val repo=AuthRepository(api,sessions)
        val who=AuthUser("fixture","buyer@example.invalid","Buyer","customer")
        sessions.save(AuthSession("a".repeat(64),who,null,86400,PROVISIONAL_MOBILE_FLAVOR))
        api.passwordChangeResult=ApiResult.Error(AuthError.InvalidCredentials)
        assertEquals(false,repo.changeMarketplacePassword("fixture","Old12345","New12345").second)
        assertEquals("a".repeat(64),sessions.current())
        api.passwordChangeResult=ApiResult.Ok(Unit)
        api.duringPasswordChange={sessions.save(AuthSession("b".repeat(64),who,null,86400,PROVISIONAL_MOBILE_FLAVOR))}
        assertEquals(false,repo.changeMarketplacePassword("fixture","Old12345","New12345").second)
        assertEquals("b".repeat(64),sessions.current())
        api.duringPasswordChange=null
        assertEquals(true,repo.changeMarketplacePassword("fixture","Old12345","New12345").second)
        assertNull(sessions.current())
    }

    private val user = AuthUser(id = "u-1", email = "a@b.co", name = "Ann", role = "customer")

    private class FakeApi : AuthApi {
        var loginResult: ApiResult<AuthSession> = ApiResult.Error(AuthError.Network)
        var registerResult: ApiResult<AuthSession> = ApiResult.Error(AuthError.Network)
        var meResult: ApiResult<AuthUser> = ApiResult.Error(AuthError.Network)
        var logoutResult: ApiResult<Unit> = ApiResult.Ok(Unit)

        var passwordChangeResult: ApiResult<Unit> = ApiResult.Error(AuthError.Network)
        var duringPasswordChange: (suspend () -> Unit)? = null
        override suspend fun changeMarketplacePassword(token: String, owner: String, current: String, next: String): ApiResult<Unit> {
            duringPasswordChange?.invoke()
            return passwordChangeResult
        }
        var loginCalls = 0
        var meCalls = 0
        var logoutCalls = 0
        var forgotCalls = 0
        var resetCalls = 0
        var lastLoginEmail: String? = null
        var lastMeToken: String? = null
        var lastForgotEmail: String? = null
        var lastResetToken: String? = null
        var forgotResult: ApiResult<Unit> = ApiResult.Ok(Unit)
        var resetResult: ApiResult<Unit> = ApiResult.Ok(Unit)
        var googleResult: ApiResult<AuthSession> = ApiResult.Error(AuthError.Network)
        var clientIdResult: ApiResult<String?> = ApiResult.Ok(null)
        var googleCalls = 0
        var lastGoogleToken: String? = null
        var linkResult: ApiResult<Unit> = ApiResult.Ok(Unit)
        var linkCalls = 0
        var lastLinkToken: String? = null
        var lastLinkSession: String? = null

        override suspend fun login(email: String, password: String): ApiResult<AuthSession> {
            loginCalls++
            lastLoginEmail = email
            return loginResult
        }

        override suspend fun register(name: String, email: String, password: String): ApiResult<AuthSession> {
            return registerResult
        }

        override suspend fun me(token: String): ApiResult<AuthUser> {
            meCalls++
            lastMeToken = token
            return meResult
        }

        override suspend fun logout(token: String): ApiResult<Unit> {
            logoutCalls++
            return logoutResult
        }

        override suspend fun googleSignIn(idToken: String): ApiResult<AuthSession> {
            googleCalls++
            lastGoogleToken = idToken
            return googleResult
        }

        override suspend fun googleClientId(): ApiResult<String?> = clientIdResult

        override suspend fun linkGoogle(idToken: String, sessionToken: String): ApiResult<Unit> {
            linkCalls++
            lastLinkToken = idToken
            lastLinkSession = sessionToken
            return linkResult
        }

        override suspend fun forgotPassword(email: String): ApiResult<Unit> {
            forgotCalls++
            lastForgotEmail = email
            return forgotResult
        }

        override suspend fun resetPassword(token: String, password: String): ApiResult<Unit> {
            resetCalls++
            lastResetToken = token
            return resetResult
        }
    }

    private class FakeStore(var token: String? = null, var failWrite: Boolean = false) : SessionStore {
        override suspend fun read(): StoredSession? = token?.let { StoredSession(it) }
        override suspend fun write(session: StoredSession) {
            if (failWrite) throw IllegalStateException("keystore unavailable")
            token = session.token
        }

        override suspend fun clear() {
            token = null
        }
    }

    private fun tokenExpiringAt(millis: Long): String {
        val header = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("""{"alg":"HS256"}""".toByteArray())
        val payload = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("""{"exp":${millis / 1000}}""".toByteArray())
        return "$header.$payload.sig"
    }

    private fun repository(
        api: FakeApi,
        store: FakeStore,
        now: Long = 1_800_000_000_000L,
    ): AuthRepository = AuthRepository(api, SessionManager(store, now = { now }))

    // ------------------------------------------------------------- restoration

    @Test
    fun `restore without a stored token is NoSession and never calls the API`() = runBlocking {
        val api = FakeApi()
        val outcome = repository(api, FakeStore()).restore()

        assertEquals(RestoreOutcome.NoSession, outcome)
        assertEquals(0, api.meCalls)
    }

    @Test
    fun `restore with a valid token is confirmed by the API`() = runBlocking {
        val api = FakeApi().apply { meResult = ApiResult.Ok(user) }
        val store = FakeStore(token = tokenExpiringAt(1_900_000_000_000L))

        val outcome = repository(api, store).restore()

        assertEquals(RestoreOutcome.Active(user), outcome)
        assertEquals(1, api.meCalls)
        assertEquals(store.token, api.lastMeToken)
    }

    @Test
    fun `restore with a rejected token clears it and reports Expired`() = runBlocking {
        val api = FakeApi().apply { meResult = ApiResult.Error(AuthError.Unauthorized) }
        val store = FakeStore(token = tokenExpiringAt(1_900_000_000_000L))

        val outcome = repository(api, store).restore()

        assertEquals(RestoreOutcome.Expired, outcome)
        assertNull(store.token)
    }

    @Test
    fun `restore with an expired token never calls the API`() = runBlocking {
        val api = FakeApi()
        val now = 1_800_000_000_000L
        val store = FakeStore(token = tokenExpiringAt(now - 1))

        val outcome = repository(api, store, now = now).restore()

        assertEquals(RestoreOutcome.Expired, outcome)
        assertEquals(0, api.meCalls)
        assertNull(store.token)
    }

    @Test
    fun `restore with an unreachable API keeps the token but grants nothing`() = runBlocking {
        val api = FakeApi().apply { meResult = ApiResult.Error(AuthError.Network) }
        val token = tokenExpiringAt(1_900_000_000_000L)
        val store = FakeStore(token = token)

        val outcome = repository(api, store).restore()

        assertEquals(RestoreOutcome.Unverified, outcome)
        assertEquals(token, store.token)
    }

    @Test
    fun `restore with a server error keeps the token and grants nothing`() = runBlocking {
        val api = FakeApi().apply { meResult = ApiResult.Error(AuthError.Server) }
        val store = FakeStore(token = tokenExpiringAt(1_900_000_000_000L))

        val outcome = repository(api, store).restore()

        assertEquals(RestoreOutcome.Unverified, outcome)
        assertTrue(store.token != null)
    }

    // ------------------------------------------------------------------ sign in

    @Test
    fun `sign in stores the issued token and returns the account`() = runBlocking {
        val session = AuthSession("issued-token", user)
        val api = FakeApi().apply { loginResult = ApiResult.Ok(session) }
        val store = FakeStore()

        val result = repository(api, store).signIn("  A@B.CO ", "pw")

        assertEquals(SignInResult.Success(user), result)
        assertEquals("issued-token", store.token)
        // The API normalizes too; the client does not send a different identity
        // than the one the user typed.
        assertEquals("a@b.co", api.lastLoginEmail)
    }

    @Test
    fun `a rejected sign in stores nothing`() = runBlocking {
        val api = FakeApi().apply { loginResult = ApiResult.Error(AuthError.InvalidCredentials) }
        val store = FakeStore()

        val result = repository(api, store).signIn("a@b.co", "wrong")

        assertEquals(SignInResult.Failure(AuthError.InvalidCredentials), result)
        assertNull(store.token)
    }

    @Test
    fun `a sign in that cannot be stored securely is reported as a failure`() = runBlocking {
        val api = FakeApi().apply { loginResult = ApiResult.Ok(AuthSession("issued-token", user)) }
        val store = FakeStore(failWrite = true)

        val result = repository(api, store).signIn("a@b.co", "pw")

        assertEquals(SignInResult.Failure(AuthError.Unknown), result)
        assertNull(store.token)
    }

    // ----------------------------------------------------------------- sign out

    @Test
    fun `sign out clears storage and revokes the token`() = runBlocking {
        val api = FakeApi()
        val store = FakeStore(token = "issued-token")

        repository(api, store).signOut()

        assertNull(store.token)
        assertEquals(1, api.logoutCalls)
    }

    @Test
    fun `sign out clears locally even when the API is unreachable`() = runBlocking {
        val api = FakeApi().apply { logoutResult = ApiResult.Error(AuthError.Network) }
        val store = FakeStore(token = "issued-token")

        repository(api, store).signOut()

        assertNull(store.token)
    }

    @Test
    fun `sign out with no session does not call the API`() = runBlocking {
        val api = FakeApi()
        repository(api, FakeStore()).signOut()

        assertEquals(0, api.logoutCalls)
    }

    // ------------------------------------------------------------- registration

    @Test
    fun `register stores the issued token and returns the account`() = runBlocking {
        val api = FakeApi().apply { registerResult = ApiResult.Ok(AuthSession("new-token", user)) }
        val store = FakeStore()

        val result = repository(api, store).register("Ann", " A@B.CO ", "Password1")

        assertEquals(SignInResult.Success(user), result)
        assertEquals("new-token", store.token)
    }

    @Test
    fun `a duplicate email stores nothing and reports EmailExists`() = runBlocking {
        val api = FakeApi().apply { registerResult = ApiResult.Error(AuthError.EmailExists) }
        val store = FakeStore()

        val result = repository(api, store).register("Ann", "a@b.co", "Password1")

        assertEquals(SignInResult.Failure(AuthError.EmailExists), result)
        assertNull(store.token)
    }

    // ------------------------------------------------------------ password reset

    @Test
    fun `forgot password normalizes the address and reports the API outcome`() = runBlocking {
        val api = FakeApi()
        repository(api, FakeStore()).requestPasswordReset("  Ann@Example.COM ")

        assertEquals(1, api.forgotCalls)
        assertEquals("ann@example.com", api.lastForgotEmail)
    }

    @Test
    fun `forgot password surfaces an unconfigured mail transport`() = runBlocking {
        val api = FakeApi().apply { forgotResult = ApiResult.Error(AuthError.EmailNotConfigured) }
        val result = repository(api, FakeStore()).requestPasswordReset("a@b.co")

        assertEquals(ApiResult.Error(AuthError.EmailNotConfigured), result)
    }

    @Test
    fun `a successful reset clears any stored session`() = runBlocking {
        val api = FakeApi()
        val store = FakeStore(token = "old-token")

        val result = repository(api, store).resetPassword(" reset-code ", "NewPassword1")

        assertEquals(ApiResult.Ok(Unit), result)
        assertEquals("reset-code", api.lastResetToken)
        assertNull(store.token)
    }

    @Test
    fun `a rejected reset token leaves the session alone`() = runBlocking {
        val api = FakeApi().apply { resetResult = ApiResult.Error(AuthError.InvalidResetToken) }
        val store = FakeStore(token = "old-token")

        val result = repository(api, store).resetPassword("bad", "NewPassword1")

        assertEquals(ApiResult.Error(AuthError.InvalidResetToken), result)
        assertEquals("old-token", store.token)
    }

    // ------------------------------------------------------------ google sign-in

    @Test
    fun `google sign-in sends only the id token and stores the session`() = runBlocking {
        val api = FakeApi().apply { googleResult = ApiResult.Ok(AuthSession("google-token", user)) }
        val store = FakeStore()

        val result = repository(api, store).signInWithGoogle("  id-token-value  ")

        assertEquals(SignInResult.Success(user), result)
        assertEquals("id-token-value", api.lastGoogleToken)
        assertEquals("google-token", store.token)
    }

    @Test
    fun `an existing account is never merged and LinkRequired stores nothing`() = runBlocking {
        val api = FakeApi().apply { googleResult = ApiResult.Error(AuthError.LinkRequired) }
        val store = FakeStore()

        val result = repository(api, store).signInWithGoogle("id-token")

        assertEquals(SignInResult.Failure(AuthError.LinkRequired), result)
        assertNull(store.token)
    }

    @Test
    fun `a rejected google token stores nothing`() = runBlocking {
        val api = FakeApi().apply { googleResult = ApiResult.Error(AuthError.InvalidProviderToken) }
        val store = FakeStore()

        val result = repository(api, store).signInWithGoogle("forged-token")

        assertEquals(SignInResult.Failure(AuthError.InvalidProviderToken), result)
        assertNull(store.token)
    }

    @Test
    fun `an unavailable provider leaves the app signed out`() = runBlocking {
        val api = FakeApi().apply { googleResult = ApiResult.Error(AuthError.ProviderUnavailable) }
        val store = FakeStore()

        val result = repository(api, store).signInWithGoogle("id-token")

        assertEquals(SignInResult.Failure(AuthError.ProviderUnavailable), result)
        assertNull(store.token)
    }

    // ---------------------------------------------------------------- linking

    /**
     * Linking is the only path that can add Google to an existing account, and the
     * session — not the Google email — is what proves ownership. These cases pin
     * that: no session means no call at all, and a refusal changes nothing.
     */
    @Test
    fun `linking sends the stored session as the proof of ownership`() = runBlocking {
        val api = FakeApi().apply { linkResult = ApiResult.Ok(Unit) }
        val store = FakeStore("session-token")

        val result = repository(api, store).linkGoogle("  google-id-token  ")

        assertEquals(ApiResult.Ok(Unit), result)
        assertEquals(1, api.linkCalls)
        assertEquals("google-id-token", api.lastLinkToken)
        assertEquals("session-token", api.lastLinkSession)
    }

    @Test
    fun `linking without a session never reaches the API`() = runBlocking {
        val api = FakeApi()

        val result = repository(api, FakeStore()).linkGoogle("google-id-token")

        assertEquals(ApiResult.Error(AuthError.Unauthorized), result)
        assertEquals(0, api.linkCalls)
    }

    @Test
    fun `a mismatched google email is refused and the session is untouched`() = runBlocking {
        val api = FakeApi().apply { linkResult = ApiResult.Error(AuthError.EmailMismatch) }
        val store = FakeStore("session-token")

        val result = repository(api, store).linkGoogle("google-id-token")

        assertEquals(ApiResult.Error(AuthError.EmailMismatch), result)
        assertEquals("session-token", store.token)
    }

    @Test
    fun `an identity already bound elsewhere is never moved`() = runBlocking {
        val api = FakeApi().apply { linkResult = ApiResult.Error(AuthError.IdentityConflict) }
        val store = FakeStore("session-token")

        val result = repository(api, store).linkGoogle("google-id-token")

        assertEquals(ApiResult.Error(AuthError.IdentityConflict), result)
        assertEquals("session-token", store.token)
    }
}
