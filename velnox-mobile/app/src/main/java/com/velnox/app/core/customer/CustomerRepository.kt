package com.velnox.app.core.customer

import com.velnox.app.core.auth.RefreshResult
import com.velnox.app.core.auth.TokenRefresher
import com.velnox.app.core.session.SessionManager

/**
 * The single door through which the app reaches [CustomerApi].
 *
 * Responsibilities:
 * - Proactively refreshes near-expiry access tokens before making authenticated calls.
 * - Reactively attempts single-flight token refresh on 401 before giving up.
 * - Triggers [onUnauthorized] only when a token is unrecoverable.
 */
class CustomerRepository(
    private val api: CustomerApi,
    private val token: suspend () -> String?,
    private val onUnauthorized: suspend () -> Unit = {},
    private val tokenRefresher: TokenRefresher? = null,
    private val sessions: SessionManager? = null,
    private val rejectChangedSession: Boolean = false,
    private val accountOwner: (() -> String?)? = null,
    private val onUnauthorizedForToken: (suspend (String) -> Unit)? = null,
) {

    /** Opaque lease for a sequence of calls. Never use/toString the bearer in UI. */
    internal class AccountFence internal constructor(
        internal val bearer: String?, internal val owner: String?, internal val strict: Boolean,
    )

    internal suspend fun captureFence(expectedOwner: String? = null, requireOwner: Boolean = false): AccountFence? {
        val owner = accountOwner?.invoke()
        if (requireOwner && (expectedOwner == null || owner != expectedOwner)) return null
        if (!rejectChangedSession) return AccountFence(null, owner, false)
        val access = token() ?: return null
        if (accountOwner != null && (owner == null || owner != accountOwner.invoke())) return null
        return AccountFence(access, owner, true)
    }

    internal suspend fun isCurrent(fence: AccountFence): Boolean =
        !fence.strict || (fence.bearer != null && token() == fence.bearer &&
            (accountOwner == null || fence.owner == accountOwner.invoke()))

    internal suspend fun <T> callScoped(
        fence: AccountFence,
        block: suspend (api: CustomerApi, token: String) -> CustomerResult<T>,
    ): CustomerResult<T> {
        if (!fence.strict) return call(block)
        if (!isCurrent(fence)) return CustomerResult.Failed(CustomerError.Unauthorized)
        // Always send the captured bearer: never substitute a replacement account's
        // token between a view action and the actual network request.
        val access = fence.bearer ?: return CustomerResult.Failed(CustomerError.Unauthorized)
        val result = block(api, access)
        if (!isCurrent(fence)) return CustomerResult.Failed(CustomerError.Unauthorized)
        if (result is CustomerResult.Failed && result.error == CustomerError.Unauthorized) {
            onUnauthorizedForToken?.invoke(access) ?: onUnauthorized()
        }
        return result
    }

    suspend fun <T> call(
        block: suspend (api: CustomerApi, token: String) -> CustomerResult<T>,
    ): CustomerResult<T> {
        if (rejectChangedSession) {
            val fence = captureFence() ?: return CustomerResult.Failed(CustomerError.Unauthorized)
            return callScoped(fence, block)
        }
        // 1. Proactive pre-flight refresh if token is near/past expiry
        if (tokenRefresher != null && sessions?.shouldRefresh() == true) {
            tokenRefresher.refresh()
        }

        var current = token() ?: return CustomerResult.Failed(CustomerError.Unauthorized)
        var result = block(api, current)

        // 2. Reactive single-flight refresh on 401
        if (result is CustomerResult.Failed && result.error == CustomerError.Unauthorized) {
            if (tokenRefresher != null) {
                when (val refreshOutcome = tokenRefresher.refresh(current)) {
                    is RefreshResult.Success -> {
                        current = refreshOutcome.accessToken
                        result = block(api, current)
                        if (result is CustomerResult.Failed && result.error == CustomerError.Unauthorized) {
                            onUnauthorized()
                        }
                    }
                    is RefreshResult.TransientFailure -> {
                        // Keep failure result without logging user out on network failure
                    }
                    else -> {
                        onUnauthorized()
                    }
                }
            } else {
                onUnauthorized()
            }
        }
        return result
    }
}
