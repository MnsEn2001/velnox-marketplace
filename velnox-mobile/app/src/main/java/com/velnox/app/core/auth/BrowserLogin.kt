package com.velnox.app.core.auth

import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * Process-local PKCE authorization attempt. The verifier never leaves the app
 * except in the HTTPS exchange body. On process death, the user starts again.
 */
class BrowserLogin(
    private val clock: () -> Long = System::currentTimeMillis,
    private val random: SecureRandom = SecureRandom(),
) {
    private data class Pending(val verifier: String, val state: String, val expires: Long)
    data class Exchange(val code: String, val verifier: String)
    private var pending: Pending? = null

    @Synchronized
    fun begin(): String {
        fun secret() = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also(random::nextBytes))
        val verifier = secret()
        val state = secret()
        pending = Pending(verifier, state, clock() + 10 * 60 * 1000)
        val challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(
            MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)),
        )
        return "https://velshop.pages.dev/auth?qa=1&mobile_challenge=$challenge&mobile_state=$state"
    }

    @Synchronized
    fun cancel() { pending = null }

    @Synchronized
    fun consume(url: String): Exchange? {
        val attempt = pending ?: return null
        if (clock() >= attempt.expires) {
            pending = null
            return null
        }
        val uri = try { URI(url) } catch (_: Exception) { return null }
        if (uri.scheme != "com.velnox.app.qa" || uri.rawAuthority != null ||
            uri.rawPath != "/oauth/callback" || uri.rawFragment != null) return null
        val parts = uri.rawQuery?.split('&') ?: return null
        if (parts.size != 2) return null
        val state = parts.singleOrNull { it.startsWith("state=") }?.removePrefix("state=") ?: return null
        val code = parts.singleOrNull { it.startsWith("code=") }?.removePrefix("code=") ?: return null
        if (!state.matches(Regex("[A-Za-z0-9_-]{43}")) ||
            !code.matches(Regex("[a-fA-F0-9]{64}")) ||
            !MessageDigest.isEqual(state.toByteArray(Charsets.US_ASCII), attempt.state.toByteArray(Charsets.US_ASCII))) return null
        pending = null // consume before network request; no replay even if network fails.
        return Exchange(code, attempt.verifier)
    }
}
