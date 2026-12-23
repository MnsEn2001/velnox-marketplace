package com.velnox.app.core.auth

import java.net.URI
import java.security.MessageDigest
import java.util.Base64
import org.junit.Assert.*
import org.junit.Test

class BrowserLoginTest {
    private val callback = "com.velnox.app.qa:/oauth/callback"
    private val code = "c".repeat(64)
    private fun query(url: String) = URI(url).query.split('&').associate {
        val (k, v) = it.split('=', limit = 2); k to v
    }
    @Test fun pkceChallengeMatchesVerifierAndCannotReplay() {
        val login = BrowserLogin()
        val url = login.begin()
        val u = URI(url)
        assertEquals("https", u.scheme)
        assertEquals("velshop.pages.dev", u.host)
        assertEquals("/auth", u.path)
        val q = query(url)
        val response = login.consume("$callback?code=$code&state=${q["mobile_state"]}")!!
        assertEquals(code, response.code)
        assertEquals(43, response.verifier.length)
        assertFalse(url.contains(response.verifier))
        val challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(
            MessageDigest.getInstance("SHA-256").digest(response.verifier.toByteArray(Charsets.US_ASCII)),
        )
        assertEquals(q["mobile_challenge"], challenge)
        assertNull(login.consume("$callback?code=$code&state=${q["mobile_state"]}"))
    }
    @Test fun wrongStateOrForeignRouteCannotConsumeValidAttempt() {
        val login = BrowserLogin()
        val state = query(login.begin())["mobile_state"]
        assertNull(login.consume("$callback?code=$code&state=${"A".repeat(43)}"))
        assertNull(login.consume("com.velnox.app.qa://evil/oauth/callback?code=$code&state=$state"))
        assertNull(login.consume("com.velnox.app.qa:/other?code=$code&state=$state"))
        assertNull(login.consume("$callback?code=$code&state=$state&state=$state"))
        assertNull(login.consume("$callback?code=$code&state=$state#foo"))
        assertNotNull(login.consume("$callback?code=$code&state=$state"))
    }
    @Test fun expiredCancelledAndSupersededAttemptsFailClosed() {
        var now = 10L
        val login = BrowserLogin(clock = { now })
        val state = query(login.begin())["mobile_state"]
        now += 600_000
        assertNull(login.consume("$callback?code=$code&state=$state"))
        val state2 = query(login.begin())["mobile_state"]
        login.cancel()
        assertNull(login.consume("$callback?code=$code&state=$state2"))
        val old = query(login.begin())["mobile_state"]
        val current = query(login.begin())["mobile_state"]
        assertNotEquals(old, current)
        assertNull(login.consume("$callback?code=$code&state=$old"))
        assertNotNull(login.consume("$callback?code=$code&state=$current"))
    }
}
