package com.velnox.app.navigation

import com.velnox.app.core.auth.AuthUser
import com.velnox.app.core.session.SessionState
import com.velnox.app.feature.settings.SettingsPage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The protected-navigation policy.
 *
 * These tests are the reason a new screen cannot quietly become public: an
 * unclassified route must fall back to "sign-in required", and only the
 * authenticated state may pass.
 */
class AccessPolicyTest {

    private val user = AuthUser("u-1", "a@b.co", "Ann", "customer")

    @Test
    fun `catalogue destinations are public`() {
        assertNull(AccessPolicy.reasonForOverlay("category"))
        assertNull(AccessPolicy.reasonForOverlay("category:fashion"))
        assertNull(AccessPolicy.reasonForOverlay("product:p1"))
        assertNull(AccessPolicy.reasonForOverlay("shop:super-gadget-zene"))
        assertNull(AccessPolicy.reasonForOverlay("search"))
        assertNull(AccessPolicy.reasonForOverlay("notifications"))
    }

    @Test
    fun `account destinations are protected`() {
        assertEquals(LoginReason.Checkout, AccessPolicy.reasonForOverlay("checkout"))
        assertEquals(LoginReason.Orders, AccessPolicy.reasonForOverlay("order:o-1"))
        assertEquals(LoginReason.Messages, AccessPolicy.reasonForOverlay("messages"))
        assertEquals(LoginReason.Messages, AccessPolicy.reasonForOverlay("thread:t-1"))
        assertEquals(LoginReason.Messages, AccessPolicy.reasonForOverlay("chat-shop:shop-id"))
        assertEquals(LoginReason.Account, AccessPolicy.reasonForOverlay("settings"))
        assertEquals(LoginReason.Account, AccessPolicy.reasonForOverlay("settings/password"))
        assertEquals(LoginReason.Account, AccessPolicy.reasonForOverlay("wishlist"))
    }

    @Test
    fun `tab access policy enforces public vs account destinations`() {
        assertNull(AccessPolicy.reasonForTab(AppTab.Home))
        assertNull(AccessPolicy.reasonForTab(AppTab.Market))
        assertEquals(LoginReason.Orders, AccessPolicy.reasonForTab(AppTab.Orders))
        assertEquals(LoginReason.Cart, AccessPolicy.reasonForTab(AppTab.Cart))
        assertEquals(LoginReason.Account, AccessPolicy.reasonForTab(AppTab.Account))
    }

    @Test
    fun `an unclassified route fails closed`() {
        assertEquals(LoginReason.Account, AccessPolicy.reasonForOverlay("some-future-screen"))
        assertEquals(LoginReason.Account, AccessPolicy.reasonForOverlay(""))
    }

    @Test
    fun `only the authenticated state is allowed`() {
        assertFalse(AccessPolicy.isAllowed(SessionState.Loading))
        assertFalse(AccessPolicy.isAllowed(SessionState.Guest))
        assertFalse(AccessPolicy.isAllowed(SessionState.ExpiredSession))
        assertTrue(AccessPolicy.isAllowed(SessionState.Authenticated(user)))
    }

    @Test
    fun `an expired session explains itself instead of looking like a first visit`() {
        assertEquals(
            LoginReason.Expired,
            AccessPolicy.reasonFor(LoginReason.Cart, SessionState.ExpiredSession),
        )
        assertEquals(
            LoginReason.Cart,
            AccessPolicy.reasonFor(LoginReason.Cart, SessionState.Guest),
        )
        assertEquals(
            LoginReason.Cart,
            AccessPolicy.reasonFor(LoginReason.Cart, SessionState.Loading),
        )
    }
    @Test
    fun `every implemented settings child is reachable only behind the primary account gate`() {
        assertTrue(AccessPolicy.primarySupportsOverlay("settings"))
        for (page in SettingsPage.entries) {
            assertTrue(page.key, AccessPolicy.primarySupportsOverlay(page.key))
            assertEquals(LoginReason.Account, AccessPolicy.primaryReasonForOverlay(page.key))
        }
        assertFalse(AccessPolicy.primarySupportsOverlay("settings/unimplemented"))
        assertFalse(AccessPolicy.primarySupportsOverlay("arbitrary"))
        assertEquals(LoginReason.Account, AccessPolicy.primaryReasonForOverlay("notifications"))
        assertEquals(LoginReason.Checkout, AccessPolicy.primaryReasonForOverlay("delivery-buy-now"))
    }

    @Test
    fun `primary private data requires a verified marketplace account`() {
        assertFalse(AccessPolicy.primaryMarketplaceAllowed(SessionState.Loading))
        assertFalse(AccessPolicy.primaryMarketplaceAllowed(SessionState.Guest))
        assertFalse(AccessPolicy.primaryMarketplaceAllowed(SessionState.ExpiredSession))
        assertFalse(AccessPolicy.primaryMarketplaceAllowed(SessionState.Authenticated(user.copy(accountType = "provisional"))))
        assertTrue(AccessPolicy.primaryMarketplaceAllowed(SessionState.Authenticated(user.copy(accountType = "marketplace"))))
    }
}
