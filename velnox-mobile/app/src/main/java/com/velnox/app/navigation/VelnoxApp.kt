package com.velnox.app.navigation

import android.net.Uri
import com.velnox.app.feature.auth.TurnstileDialog
import android.widget.Toast
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import com.velnox.app.BuildConfig
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.velnox.app.R
import com.velnox.app.core.auth.ApiResult
import com.velnox.app.core.auth.CredentialManagerGoogleSignIn
import com.velnox.app.core.auth.GoogleSignInOutcome
import com.velnox.app.core.auth.AuthError
import com.velnox.app.core.auth.SignInResult
import com.velnox.app.core.i18n.VelnoxLocaleProvider
import com.velnox.app.core.preferences.LocalPreferences
import com.velnox.app.core.preferences.ThemeMode
import com.velnox.app.core.preferences.VelnoxPreferencesProvider
import com.velnox.app.core.customer.CustomerResult
import com.velnox.app.core.customer.rememberCustomerRepository
import com.velnox.app.core.session.LocalSession
import com.velnox.app.core.session.SessionNotice
import com.velnox.app.core.session.SessionState
import com.velnox.app.core.session.VelnoxSessionProvider
import com.velnox.app.feature.auth.ForgotPasswordScreen
import com.velnox.app.feature.auth.LoginScreen
import com.velnox.app.feature.auth.RegisterScreen
import com.velnox.app.feature.auth.ResetPasswordScreen
import com.velnox.app.feature.cart.CartScreen
import com.velnox.app.feature.cart.CartState
import com.velnox.app.feature.catalog.ProductDetailScreen
import com.velnox.app.feature.catalog.ShopScreen
import com.velnox.app.feature.checkout.CheckoutScreen
import com.velnox.app.feature.checkout.PrimaryDeliveryPreviewScreen
import com.velnox.app.core.customer.CheckoutLine
import com.velnox.app.feature.home.ALL_CATEGORY
import com.velnox.app.feature.home.CategoryScreen
import com.velnox.app.feature.home.HomeScreen
import com.velnox.app.feature.market.MarketScreen
import com.velnox.app.feature.messages.ConversationScreen
import com.velnox.app.feature.messages.MessagesScreen
import com.velnox.app.feature.messages.MessagesState
import com.velnox.app.feature.messages.PrimaryMessagesScreen
import com.velnox.app.feature.messages.PrimaryConversationScreen
import com.velnox.app.feature.messages.PrimaryChatStartScreen
import com.velnox.app.feature.notifications.NotificationCenterScreen
import com.velnox.app.feature.notifications.NotificationsState
import com.velnox.app.feature.orders.OrderDetailScreen
import com.velnox.app.feature.orders.OrdersFilter
import com.velnox.app.feature.orders.PrimaryOrdersReadScreen
import com.velnox.app.feature.orders.PrimaryOrderDetailReadScreen
import com.velnox.app.feature.orders.OrdersScreen
import com.velnox.app.feature.orders.OrdersState
import com.velnox.app.feature.profile.AddressBookState
import com.velnox.app.feature.profile.ProfileScreen
import com.velnox.app.feature.search.SearchScreen
import com.velnox.app.feature.search.SearchState
import com.velnox.app.feature.settings.SettingsDetailScreen
import com.velnox.app.feature.settings.SettingsPage
import com.velnox.app.feature.settings.SettingsScreen
import com.velnox.app.feature.wishlist.WishlistScreen
import com.velnox.app.feature.wishlist.WishlistState
import com.velnox.app.feature.wishlist.PrimaryWishlistState
import com.velnox.app.feature.wishlist.PrimaryWishlistScreen
import com.velnox.app.feature.wishlist.LocalWishlistSignIn
import com.velnox.app.ui.components.PageGutter
import com.velnox.app.ui.components.VelnoxSpacing
import com.velnox.app.ui.components.velnoxClickable
import com.velnox.app.ui.theme.Circle
import com.velnox.app.ui.theme.Squircle
import com.velnox.app.ui.theme.Text2xs
import com.velnox.app.ui.theme.VelnoxBrand
import com.velnox.app.VelnoxApplication
import com.velnox.app.ui.theme.VelnoxTheme
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Prefixes used to remember a destination across the Login gate. */
private const val TAB_DESTINATION = "tab:"
private const val OVERLAY_DESTINATION = "overlay:"

private fun tabDestination(tab: AppTab): String = TAB_DESTINATION + tab.key

private fun overlayDestination(key: String): String = OVERLAY_DESTINATION + key

/**
 * Application root.
 *
 * Preference → locale → theme → session is a strict chain: a language change
 * recomposes the tree with a localized context, an appearance change swaps the
 * colour scheme, and a session change only affects what the navigation gate
 * allows. None of them recreate the activity.
 */
@Composable
fun VelnoxApp(
    onPickImage: (((Uri?) -> Unit) -> Unit)? = null,
    onPickVideo: (((Uri?) -> Unit) -> Unit)? = null,
) {
    VelnoxPreferencesProvider {
        val preferences = LocalPreferences.current.current

        VelnoxLocaleProvider(language = preferences.language) {
            val darkTheme = when (preferences.themeMode) {
                ThemeMode.LIGHT -> false
                ThemeMode.DARK -> true
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
            }
            VelnoxTheme(darkTheme = darkTheme) {
                VelnoxSessionProvider {
                    VelnoxNavHost(
                        onPickImage = onPickImage,
                        onPickVideo = onPickVideo,
                    )
                }
            }
        }
    }
}

/**
 * Guest-first navigation.
 *
 * The app starts on Home for everyone. A stored session is resolved in the
 * background by [VelnoxSessionProvider], and while it is being resolved the shell
 * is already on screen — Login is never a startup screen.
 *
 * Every destination change goes through exactly two funnels, [requestTab] and
 * [requestOverlay]. They consult [AccessPolicy]; a protected destination opened
 * without an authenticated session sets [pendingDestinationKey] and opens Login
 * with a reason instead of navigating. Because the current tab is left untouched,
 * dismissing Login returns to where the guest already was — there is no loop to
 * fall into.
 *
 * Back handling lives in one handler so the order is unambiguous: close Login,
 * then unwind a child page to its hub, then close an overlay, then return to the
 * Home tab, then let the system exit.
 */
@Composable
private fun VelnoxNavHost(
    onPickImage: (((Uri?) -> Unit) -> Unit)? = null,
    onPickVideo: (((Uri?) -> Unit) -> Unit)? = null,
) {
    val session = LocalSession.current
    val sessionState = session.state
    val scope = rememberCoroutineScope()

    var tabKey by rememberSaveable { mutableStateOf(AppTab.Home.key) }
    var overlayStack by rememberSaveable { mutableStateOf<List<String>>(emptyList()) }
    val overlayKey: String? = overlayStack.lastOrNull()
    var previewBuyNow by remember { mutableStateOf<CheckoutLine?>(null) }
    // Keep a product cart write fenced across closing and reopening the product sheet.
    var productPurchaseBusy by remember { mutableStateOf(false) }
    var previewBuyNowDisplay by remember { mutableStateOf<com.velnox.app.feature.cart.CartItem?>(null) }
    var loginReasonKey by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingDestinationKey by rememberSaveable { mutableStateOf<String?>(null) }

    // Which authentication screen the gate is showing. Kept separate from
    // loginReasonKey because the reason belongs to the gate as a whole, while the
    // step (sign in / sign up / recovery) is what the user navigates between.
    var authStepKey by rememberSaveable { mutableStateOf<String?>(null) }
    var resetToken by rememberSaveable { mutableStateOf("") }
    var authSucceeded by rememberSaveable { mutableStateOf(false) }
    var forgotSent by rememberSaveable { mutableStateOf(false) }
    var activeOrdersFilter by rememberSaveable { mutableStateOf<String?>(null) }

    // Google Sign-In availability and progress. Availability is a deployment
    // fact (is there a client id at all?), so it is resolved once per gate.
    var googleAvailable by remember { mutableStateOf(false) }
    var googleBusy by remember { mutableStateOf(false) }

    // Holds the Google ID token only between LINK_REQUIRED and the password
    // sign-in that proves ownership of the account it collided with. Deliberately
    // `remember`, not `rememberSaveable`: an ID token is a bearer credential and
    // does not belong in the saved-instance-state bundle. A rotation loses it,
    // which costs the user one extra Google sheet and leaks nothing.
    var pendingGoogleIdToken by remember { mutableStateOf<String?>(null) }

    // Sign-in progress and the last failure, owned here so LoginScreen stays a
    // pure renderer of what the repository reported. `isSubmitting` is plain
    // remember: a rotation cancels the request coroutine, so restoring a stale
    // "true" would leave the button spinning forever.
    var isSubmitting by remember { mutableStateOf(false) }
    var verification by remember { mutableStateOf<Pair<String, (String) -> Unit>?>(null) }
    var registrationComplete by remember { mutableStateOf(false) }
    var registrationProvisional by remember { mutableStateOf(false) }
    var registrationEmail by remember { mutableStateOf("") }
    var signInErrorRes by rememberSaveable { mutableStateOf<Int?>(null) }

    // Brand Splash Screen state: guaranteed to remain visible for at least 1.8s
    // during cold startup while the session is resolving, preventing any white screen
    // flash and giving users the signature breathing pulse animation.
    var isSplashVisible by rememberSaveable { mutableStateOf(true) }
    LaunchedEffect(Unit) {
        val startMs = System.currentTimeMillis()
        while (session.state is SessionState.Loading) {
            delay(50)
        }
        val elapsed = System.currentTimeMillis() - startMs
        val remaining = (1800L - elapsed).coerceAtLeast(0L)
        if (remaining > 0) {
            delay(remaining)
        }
        isSplashVisible = false
    }

    val application = LocalContext.current.applicationContext as VelnoxApplication
    val activityContext = LocalContext.current
    val googleProvider = remember(activityContext) {
        CredentialManagerGoogleSignIn(
            context = activityContext,
            clientId = { application.googleClientId.clientId() },
        )
    }

    val tab = AppTab.fromKey(tabKey)
    val loginReason = LoginReason.fromKey(loginReasonKey)
    val authStep = AuthStep.fromKey(authStepKey)
    val cartOwner = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) sessionState.user?.takeIf{it.accountType=="marketplace"}?.id else null
    val cart = remember(cartOwner) { CartState(cartOwner, BuildConfig.PRIMARY_MARKETPLACE_MODE) }
    DisposableEffect(cart) { onDispose { if(BuildConfig.PRIMARY_MARKETPLACE_MODE)cart.clear() } }
    val notifications = remember(cartOwner) { NotificationsState(ownerId=cartOwner,primary=BuildConfig.PRIMARY_MARKETPLACE_MODE) }
    DisposableEffect(notifications){onDispose{if(BuildConfig.PRIMARY_MARKETPLACE_MODE)notifications.clearAll()}}
    val searchState = remember(sessionState.user?.id,sessionState.user?.accountType) { SearchState() }
    DisposableEffect(searchState) { onDispose { searchState.clearHistory() } }
    val tabStateHolder = key(sessionState.user?.id, sessionState.user?.accountType) { rememberSaveableStateHolder() }
    var previousMarketplaceOwner by remember { mutableStateOf(cartOwner) }

    // Server-backed customer data follows the session: loaded when an account is
    // signed in, dropped the moment it is not, so one account's data is never
    // shown to the next.
    val customer = rememberCustomerRepository()
    LaunchedEffect(sessionState.user?.id,sessionState.user?.accountType) {
        if(BuildConfig.PRIMARY_MARKETPLACE_MODE){WishlistState.clear()}
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE && sessionState.user?.accountType == "marketplace") {
            AddressBookState.clear()
            cart.clear()
            MessagesState.clear()
            AddressBookState.load(customer,cartOwner)
            cart.load(customer)
            notifications.load(customer)
        } else if (sessionState.isAuthenticated && !BuildConfig.PRIMARY_MARKETPLACE_MODE) {
            AddressBookState.load(customer)
            cart.syncLocalAndLoad(customer)
            OrdersState.load(customer)
            WishlistState.load(customer)
            notifications.load(customer)
            MessagesState.loadConversations(customer)
        } else {
            AddressBookState.clear()
            cart.clear()
            OrdersState.clear()
            WishlistState.clear()
            notifications.clearAll()
            MessagesState.clear()
        }
    }

    LaunchedEffect(sessionState.user?.id,sessionState.user?.accountType) {
        if(BuildConfig.PRIMARY_MARKETPLACE_MODE){
            val id=sessionState.user?.takeIf{it.accountType=="marketplace"}?.id
            PrimaryWishlistState.bind(id)
            if(id!=null)PrimaryWishlistState.load(customer,id){session.state.user?.takeIf{it.accountType=="marketplace"}?.id}
        }
    }

    fun openTab(next: AppTab) {
        tabKey = next.key
        overlayStack = emptyList()
    }

    fun popOverlay() {
        if (overlayStack.isNotEmpty()) {
            overlayStack = overlayStack.dropLast(1)
        }
    }

    fun closeOverlay() {
        overlayStack = emptyList()
    }

    /** Open Login for [reason], remembering where the guest was trying to go. */
    fun askForSignIn(reason: LoginReason, destination: String) {
        // Never discard a protected tap. If restoration is still running the
        // splash covers this gate; a verified restored session resumes the route.
        val current = session.state
        pendingDestinationKey = destination
        loginReasonKey = AccessPolicy.reasonFor(reason, current).key
        authStepKey = AuthStep.Login.key
        signInErrorRes = null
        authSucceeded = false
        forgotSent = false
    }

    /** Leave the gate entirely and return to whatever was on screen before. */
    fun closeAuth() {
        verification = null
        registrationComplete = false
        registrationProvisional = false
        registrationEmail = ""
        loginReasonKey = null
        authStepKey = null
        pendingDestinationKey = null
        signInErrorRes = null
        authSucceeded = false
        forgotSent = false
        resetToken = ""
        // A token kept for linking is only useful inside this attempt at the gate.
        pendingGoogleIdToken = null
    }

    /** Move to another step inside the gate, keeping the pending destination. */
    fun goToStep(step: AuthStep) {
        authStepKey = step.key
        signInErrorRes = null
        forgotSent = false
    }

    /** The only way a bottom-bar destination may change. */
    fun privateUnavailable() {
        Toast.makeText(activityContext, R.string.qa_private_commerce_unavailable, Toast.LENGTH_SHORT).show()
    }
    fun requestTab(next: AppTab) {
        val current = session.state
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE && next in setOf(AppTab.Orders, AppTab.Cart) &&
            current.isAuthenticated && !AccessPolicy.primaryMarketplaceAllowed(current)) {
            privateUnavailable()
            return
        }
        val reason = AccessPolicy.reasonForTab(next)
        if (reason != null && !AccessPolicy.isAllowed(current)) {
            askForSignIn(reason, tabDestination(next))
            return
        }
        openTab(next)
    }

    /** The only way an overlay (including checkout) may open. */
    fun requestOverlay(key: String) {
        val current = session.state
        val primary = BuildConfig.PRIMARY_MARKETPLACE_MODE
        val reason = if (primary) AccessPolicy.primaryReasonForOverlay(key) else AccessPolicy.reasonForOverlay(key)
        if (primary && !AccessPolicy.primarySupportsOverlay(key)) {
            privateUnavailable()
            return
        }
        if (reason != null && !AccessPolicy.isAllowed(current)) {
            askForSignIn(reason, overlayDestination(key))
            return
        }
        if (primary && reason != null && !AccessPolicy.primaryMarketplaceAllowed(current)) {
            privateUnavailable()
            return
        }
        if (overlayStack.lastOrNull() != key) {
            overlayStack = overlayStack + key
        }
    }

    fun openProduct(productId: String) {
        val key = if (productId.startsWith("product:")) productId else "product:$productId"
        requestOverlay(key)
    }

    fun openCategory(slug: String) {
        val key = if (slug.startsWith("category:")) slug else "category:$slug"
        requestOverlay(key)
    }

    fun openShop(slugOrId: String) {
        val key = if (slugOrId.startsWith("shop:")) slugOrId else "shop:$slugOrId"
        requestOverlay(key)
    }

    fun openOrder(orderId: String) {
        val key = if (orderId.startsWith("order:")) orderId else "order:$orderId"
        requestOverlay(key)
    }

    verification?.let { (action, done) ->
        TurnstileDialog(action, onToken = { token ->
            if (verification != null) {
                verification = null
                done(token)
            }
        }, onCancel = { verification = null; isSubmitting = false })
    }

    /** Guest declined to sign in: stay exactly where they were. */
    fun dismissLogin() {
        closeAuth()
    }

    /** Replay the pending destination through the same gate, using the current
     * verified session rather than the composition's previous session snapshot. */
    fun applyPendingDestination(pending: String? = pendingDestinationKey) {
        pendingDestinationKey = null
        if (pending == null) return
        when {
            pending.startsWith(TAB_DESTINATION) ->
                requestTab(AppTab.fromKey(pending.removePrefix(TAB_DESTINATION)))

            pending.startsWith(OVERLAY_DESTINATION) ->
                requestOverlay(pending.removePrefix(OVERLAY_DESTINATION))
        }
    }

    fun completePrimaryAuth() {
        // Both the verified login callback and a restored-session observer may
        // arrive. Main-thread state is claimed synchronously and exactly once.
        if (loginReasonKey == null || !session.state.isAuthenticated) return
        val pending = pendingDestinationKey
        closeAuth()
        if (pending == null || !AccessPolicy.primaryMarketplaceAllowed(session.state)) {
            requestTab(AppTab.Account)
        } else {
            applyPendingDestination(pending)
        }
    }

    LaunchedEffect(sessionState) {
        val oldOwner = previousMarketplaceOwner
        previousMarketplaceOwner = cartOwner
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE && oldOwner != null && oldOwner != cartOwner) {
            if (AccessPolicy.reasonForTab(tab) != null) openTab(AppTab.Home)
            if (overlayStack.any { AccessPolicy.primaryReasonForOverlay(it) != null }) closeOverlay()
        }
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE && sessionState.isAuthenticated && loginReasonKey != null) {
            completePrimaryAuth()
        }
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE && !sessionState.isAuthenticated) {
            // Do not leave a stale private tab/overlay on screen after expiry.
            if (AccessPolicy.reasonForTab(tab) != null) openTab(AppTab.Home)
            if (overlayStack.any { AccessPolicy.primaryReasonForOverlay(it) != null }) closeOverlay()
        }
    }

    // Resolve whether Google can be offered whenever the gate opens. Cheap: the
    // client id comes from the build or from one cached config request.
    LaunchedEffect(loginReason) {
        googleAvailable = if (loginReason == null || BuildConfig.PRIMARY_MARKETPLACE_MODE) false else googleProvider.isAvailable()
    }

    /**
     * Google Sign-In.
     *
     * The provider returns an ID token; the backend verifies it. Nothing about the
     * Google account is trusted until then, so a cancellation, an offline device
     * or a misconfigured build each leave the session exactly as it was.
     */
    fun startGoogleSignIn() {
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
            signInErrorRes = R.string.login_error_qa_catalog_only
            return
        }
        if (isSubmitting || googleBusy) return
        signInErrorRes = null
        googleBusy = true
        scope.launch {
            val outcome = googleProvider.signIn()
            when (outcome) {
                is GoogleSignInOutcome.Token -> {
                    val result = session.signInWithGoogle(outcome.idToken)
                    googleBusy = false
                    when (result) {
                        is SignInResult.Success -> {
                            authStepKey = null
                            loginReasonKey = null
                            applyPendingDestination()
                        }

                        is SignInResult.Failure -> {
                            // LINK_REQUIRED is not a dead end: an account exists, so
                            // send the user to password sign-in to prove ownership.
                            // The Google token is kept so the link can be completed
                            // straight after that sign-in succeeds — the backend
                            // will not accept it before.
                            if (result.error == AuthError.LinkRequired) {
                                pendingGoogleIdToken = outcome.idToken
                                authStepKey = AuthStep.Login.key
                            }
                            signInErrorRes = authMessage(result.error)
                        }
                    }
                }

                GoogleSignInOutcome.Cancelled -> {
                    googleBusy = false
                }

                GoogleSignInOutcome.NoAccount -> {
                    googleBusy = false
                    signInErrorRes = R.string.login_error_google_no_account
                }

                is GoogleSignInOutcome.NotConfigured -> {
                    googleBusy = false
                    googleAvailable = false
                    signInErrorRes = R.string.login_error_google_unavailable
                }

                GoogleSignInOutcome.Network -> {
                    googleBusy = false
                    signInErrorRes = R.string.login_error_network
                }

                is GoogleSignInOutcome.Failed -> {
                    googleBusy = false
                    signInErrorRes = R.string.login_error_google_failed
                }
            }
        }
    }

    /**
     * Real credential sign-in. The screen only reports what was typed; the
     * repository talks to the API and the controller owns the resulting state, so
     * nothing here can mark the user signed in without a server answer.
     */
    fun submitCredentials(email: String, password: String) {
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
            if (isSubmitting) return
            isSubmitting = true
            signInErrorRes = null
            scope.launch {
                val plan = session.mobilePlan(register = false)
                if (!plan.available) { isSubmitting = false; signInErrorRes = R.string.customer_error_server; return@launch }
                val finish: (String) -> Unit = { token ->
                    scope.launch {
                        val result = session.signInMobile(email, password, token, plan)
                        isSubmitting = false
                        when (result) {
                            is SignInResult.Success -> { if (loginReasonKey != null) completePrimaryAuth() }
                            is SignInResult.Failure -> signInErrorRes = authMessage(result.error)
                        }
                    }
                }
                if (plan.turnstileRequired) {
                    verification = "mobile_password_login" to finish
                } else {
                    finish("")
                }
            }
            return
        }
        if (isSubmitting) return
        isSubmitting = true
        signInErrorRes = null
        scope.launch {
            val result = session.signIn(email, password)
            isSubmitting = false
            when (result) {
                is SignInResult.Success -> {
                    signInErrorRes = null
                    authStepKey = null
                    loginReasonKey = null
                    // Completing a link needs the session that was just created,
                    // so it runs after the sign-in, not before. Failures are
                    // reported through SessionNotice and never sign the user out.
                    pendingGoogleIdToken?.let { googleToken ->
                        pendingGoogleIdToken = null
                        session.linkGoogle(googleToken)
                    }
                    applyPendingDestination()
                }

                is SignInResult.Failure -> {
                    signInErrorRes = authMessage(result.error)
                }
            }
        }
    }

    /**
     * Registration. The API creates the customer and returns a session, so a
     * successful call leaves the app authenticated exactly like a sign-in and the
     * pending destination is applied the same way.
     */
    fun submitRegistration(name: String, email: String, password: String) {
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
            if (isSubmitting) return
            isSubmitting = true
            signInErrorRes = null
            scope.launch {
                val plan = session.mobilePlan(register = true)
                if (!plan.available) { isSubmitting = false; signInErrorRes = R.string.customer_error_server; return@launch }
                val finish: (String) -> Unit = { token ->
                    scope.launch {
                        val result = session.registerMobile(name, email, password, token, plan)
                        isSubmitting = false
                        when (result) {
                            is ApiResult.Ok -> { goToStep(AuthStep.Login); registrationEmail = email; registrationComplete = true; registrationProvisional = plan.provisional }
                            is ApiResult.Error -> signInErrorRes = authMessage(result.error)
                        }
                    }
                }
                if (plan.turnstileRequired) {
                    verification = "mobile_password_register" to finish
                } else {
                    finish("")
                }
            }
            return
        }
        if (isSubmitting) return
        isSubmitting = true
        signInErrorRes = null
        scope.launch {
            val result = session.register(name, email, password)
            isSubmitting = false
            when (result) {
                is SignInResult.Success -> {
                    signInErrorRes = null
                    authStepKey = null
                    loginReasonKey = null
                    applyPendingDestination()
                }

                is SignInResult.Failure -> {
                    signInErrorRes = authMessage(result.error)
                }
            }
        }
    }

    /**
     * Request a reset link. The success flag is set on any non-error answer: the
     * API replies uniformly so this screen cannot reveal whether an address is
     * registered.
     */
    fun submitForgotPassword(email: String) {
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
            signInErrorRes = R.string.login_error_qa_catalog_only
            return
        }
        if (isSubmitting) return
        isSubmitting = true
        signInErrorRes = null
        scope.launch {
            val result = session.requestPasswordReset(email)
            isSubmitting = false
            when (result) {
                is ApiResult.Ok -> forgotSent = true
                is ApiResult.Error -> signInErrorRes = authMessage(result.error)
            }
        }
    }

    fun submitResetPassword(token: String, password: String) {
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
            signInErrorRes = R.string.login_error_qa_catalog_only
            return
        }
        if (isSubmitting) return
        isSubmitting = true
        signInErrorRes = null
        scope.launch {
            val result = session.resetPassword(token, password)
            isSubmitting = false
            when (result) {
                is ApiResult.Ok -> authSucceeded = true
                is ApiResult.Error -> signInErrorRes = authMessage(result.error)
            }
        }
    }

    fun signOut() {
        closeAuth()
        overlayStack = emptyList()
        tabKey = AppTab.Home.key
        scope.launch { session.signOut() }
    }

    BackHandler(
        enabled = loginReason != null || overlayKey != null || tab != AppTab.Home,
    ) {
        if (isSubmitting) return@BackHandler
        val current = overlayKey
        when {
            // Inside the gate, Back returns to sign-in before it leaves the gate:
            // a user who opened Sign up by mistake should not lose the reason
            // card or the destination they were trying to reach.
            loginReason != null && authStep != null && authStep != AuthStep.Login ->
                goToStep(AuthStep.Login)

            loginReason != null -> dismissLogin()
            current != null -> popOverlay()
            tab != AppTab.Home -> openTab(AppTab.Home)
        }
    }

    // A stored token that could not be checked is not a session: it is reported
    // through SessionNotice and the app keeps browsing as a guest.
    // Discard previous-account composition state immediately on an owner change;
    // owner-scoped API responses are still independently validated by repositories.
    key(sessionState.user?.id, sessionState.user?.accountType) {
    CompositionLocalProvider(LocalWishlistSignIn provides {requestOverlay("wishlist")}){
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            // Android 16 target 36 cannot opt out of edge-to-edge. Protect
            // horizontal cutouts and landscape navigation; individual screens
            // already consume vertical status/navigation/IME insets.
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)),
    ) {
        // The security gate is an immediate destination, not a crossfade which
        // could leave two interactive screen trees in the same frame.
        val reason = loginReason
        if (reason != null) {
                when (authStep ?: AuthStep.Login) {
                    AuthStep.Login -> LoginScreen(
                        onSubmit = ::submitCredentials,
                        isSubmitting = isSubmitting,
                        errorRes = signInErrorRes,
                        onRegister = { goToStep(AuthStep.Register) },
                        onForgotPassword = { goToStep(AuthStep.Forgot) },
                        onGoogleSignIn = ::startGoogleSignIn,
                        googleAvailable = googleAvailable,
                        googleBusy = googleBusy,
                        reason = reason,
                        onDismiss = ::dismissLogin,
                        nativeQa = BuildConfig.PRIMARY_MARKETPLACE_MODE,
                        registrationComplete = registrationComplete,
                        registrationProvisional = registrationProvisional,
                        emailPrefill = registrationEmail,
                    )

                    AuthStep.Register -> RegisterScreen(
                        onSubmit = ::submitRegistration,
                        isSubmitting = isSubmitting,
                        errorRes = signInErrorRes,
                        onBackToLogin = { goToStep(AuthStep.Login) },
                        nativeQa = BuildConfig.PRIMARY_MARKETPLACE_MODE,
                        onGoogleSignIn = ::startGoogleSignIn,
                        googleAvailable = googleAvailable,
                        googleBusy = googleBusy,
                    )

                    AuthStep.Forgot -> ForgotPasswordScreen(
                        onSubmit = ::submitForgotPassword,
                        isSubmitting = isSubmitting,
                        errorRes = signInErrorRes,
                        submitted = forgotSent,
                        onBackToLogin = { goToStep(AuthStep.Login) },
                        onEnterCode = { goToStep(AuthStep.Reset) },
                    )

                    AuthStep.Reset -> ResetPasswordScreen(
                        token = resetToken,
                        onSubmit = ::submitResetPassword,
                        isSubmitting = isSubmitting,
                        errorRes = signInErrorRes,
                        submitted = authSucceeded,
                        onBackToLogin = { goToStep(AuthStep.Login) },
                    )
                }
            } else {
                Crossfade(
                    targetState = overlayKey,
                    animationSpec = tween(durationMillis = 220),
                    label = "overlayTransition",
                ) { overlay ->
                    when (overlay) {
                        null -> TabScaffold(
                            selected = tab,
                            onSelectTab = { next ->
                                if (next == AppTab.Orders) activeOrdersFilter = null
                                requestTab(next)
                            },
                            cartCount = cart.items.size,
                            ordersBadge = OrdersState.activeCount,
                        ) {
                            tabStateHolder.SaveableStateProvider(tab.key) {
                                TabContent(
                                    tab = tab,
                                    cart = cart,
                                    notifications = notifications,
                                    sessionState = sessionState,
                                    activeOrdersFilter = activeOrdersFilter,
                                    onOpenOverlay = ::requestOverlay,
                                    onOpenTab = ::requestTab,
                                    onSelectOrdersFilter = { filter ->
                                        activeOrdersFilter = filter.name
                                        requestTab(AppTab.Orders)
                                    },
                                    onPickImage = onPickImage,
                                    onSignOut = ::signOut,
                                )
                            }
                        }

                        "settings" -> SettingsScreen(
                            onBack = ::popOverlay,
                            onOpen = { page -> requestOverlay(page.key) },
                            onSignOut = ::signOut,
                        )

                        "messages" -> if(BuildConfig.PRIMARY_MARKETPLACE_MODE){
                            sessionState.user?.takeIf{it.accountType=="marketplace"}?.id?.let{owner->
                                PrimaryMessagesScreen(owner,{requestOverlay("thread:$it")},{closeOverlay();requestTab(AppTab.Home)},::popOverlay)
                            }
                        }else MessagesScreen(
                            onOpenThread = { requestOverlay("thread:$it") },
                            onBrowseProducts = {
                                closeOverlay()
                                requestTab(AppTab.Home)
                            },
                            onBack = ::popOverlay,
                        )

                        "category" -> MarketScreen(
                            initialCategorySlug = null,
                            onBack = ::popOverlay,
                            onOpenProduct = ::openProduct,
                            onOpenCategory = ::openCategory,
                        )

                        "delivery-buy-now" -> if (BuildConfig.PRIMARY_MARKETPLACE_MODE && sessionState.user?.accountType=="marketplace") {
                            PrimaryDeliveryPreviewScreen(null,previewBuyNow,::popOverlay,{requestOverlay(SettingsPage.Addresses.key)},listOfNotNull(previewBuyNowDisplay))
                        }
                        "checkout" -> if (BuildConfig.PRIMARY_MARKETPLACE_MODE && sessionState.user?.accountType=="marketplace") {
                            val ids=cart.items.filter{it.selected}.mapNotNull{it.remoteItemId}
                            PrimaryDeliveryPreviewScreen(ids,null,::popOverlay,{requestOverlay(SettingsPage.Addresses.key)},cart.items.filter{it.selected})
                        } else CheckoutScreen(
                            cartState = cart,
                            onBack = ::popOverlay,
                            onManageAddresses = { requestOverlay(SettingsPage.Addresses.key) },
                            onViewOrder = { orderId ->
                                openOrder(orderId)
                            },
                        )

                        "wishlist" -> if(BuildConfig.PRIMARY_MARKETPLACE_MODE){
                            sessionState.user?.takeIf{it.accountType=="marketplace"}?.id?.let{owner->PrimaryWishlistScreen(owner,::popOverlay,::openProduct)}
                        } else WishlistScreen(
                            cartState = cart,
                            onBack = ::popOverlay,
                            onOpenProduct = ::openProduct,
                            onExplore = {
                                closeOverlay()
                                requestTab(AppTab.Home)
                            },
                        )

                        "notifications" -> NotificationCenterScreen(
                            state = notifications,
                            onBack = ::popOverlay,
                            onOpenRoute = { route ->
                                if (route.startsWith("order:")) {
                                    openOrder(route.removePrefix("order:"))
                                } else if (route.startsWith("category:") || route == "category") {
                                    openCategory(route.removePrefix("category:"))
                                } else if (route.startsWith("product:")) {
                                    openProduct(route.removePrefix("product:"))
                                } else if (route.startsWith("settings/")) {
                                    requestOverlay(route)
                                } else {
                                    requestOverlay(route)
                                }
                            },
                        )

                        "search" -> androidx.compose.runtime.key(searchState) {
                            SearchScreen(onBack = ::popOverlay, onOpenProduct = ::openProduct, searchState = searchState)
                        }

                        else -> {
                            if (overlay.startsWith("category:")) {
                                MarketScreen(
                                    initialCategorySlug = overlay.removePrefix("category:"),
                                    onBack = ::popOverlay,
                                    onOpenProduct = ::openProduct,
                                    onOpenCategory = ::openCategory,
                                )
                            } else if (overlay.startsWith("shop:")) {
                                ShopScreen(
                                    shopSlugOrId = overlay.removePrefix("shop:"),
                                    onBack = ::popOverlay,
                                    onOpenProduct = ::openProduct,
                                    onContactSeller = if(BuildConfig.PRIMARY_MARKETPLACE_MODE) { id -> requestOverlay("chat-shop:$id") } else null,
                                )
                            } else if (overlay.startsWith("product:")) {
                                ProductDetailScreen(
                                    productId = overlay.removePrefix("product:"),
                                    purchaseBusy = productPurchaseBusy,
                                    onBack = ::popOverlay,
                                    onOpenShop = ::openShop,
                                    onOpenProduct = ::openProduct,
                                    onContactSeller = { shopId, prodId ->
                                        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
                                            if(shopId.matches(Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")))requestOverlay("chat-shop:$shopId") else privateUnavailable()
                                        } else if (!sessionState.isAuthenticated) {
                                            askForSignIn(LoginReason.Messages, overlayDestination("shop:$shopId"))
                                        } else {
                                            scope.launch {
                                                when (val conv = customer.call { api, token -> api.startConversation(token, shopId, prodId) }) {
                                                    is CustomerResult.Ok -> requestOverlay("thread:${conv.value.id}")
                                                    is CustomerResult.Failed -> requestOverlay("messages")
                                                }
                                            }
                                        }
                                    },
                                    onAddToCart = add@ { product, variant, qty, imageUrl ->
                                        if (productPurchaseBusy) return@add
                                        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
                                            if (!sessionState.isAuthenticated) {
                                                askForSignIn(LoginReason.Cart, tabDestination(AppTab.Cart))
                                            } else if (sessionState.user?.accountType != "marketplace") privateUnavailable()
                                            else {
                                                productPurchaseBusy = true
                                                scope.launch {
                                                    try {
                                                        val result = cart.addRemote(customer, product.id, variant?.id, qty)
                                                        val message = when (result) {
                                                            is CustomerResult.Ok -> activityContext.getString(R.string.product_added_to_cart, product.name)
                                                            is CustomerResult.Failed -> activityContext.getString(R.string.customer_error_rejected)
                                                        }
                                                        Toast.makeText(activityContext, message, Toast.LENGTH_SHORT).show()
                                                    } finally { productPurchaseBusy = false }
                                                }
                                            }
                                        } else if (sessionState.isAuthenticated) {
                                            productPurchaseBusy = true
                                            scope.launch {
                                                try { cart.addRemote(repository = customer, productId = product.id, variantId = variant?.id, quantity = qty) }
                                                finally { productPurchaseBusy = false }
                                            }
                                        } else {
                                            cart.add(
                                                productId = product.id,
                                                name = product.name,
                                                storeName = product.shopName,
                                                imageUrl = imageUrl ?: product.images.firstOrNull()?.url,
                                                variantId = variant?.id,
                                                variantName = variant?.title ?: variant?.name,
                                                price = variant?.price ?: product.displayPrice,
                                                currency = product.currency,
                                                quantity = qty,
                                                maxStock = variant?.stock ?: product.availableStock,
                                            )
                                        }
                                    },
                                    onBuyNow = buy@ { product, variant, qty, imageUrl ->
                                        if (productPurchaseBusy) return@buy
                                        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) {
                                            if(!sessionState.isAuthenticated) askForSignIn(LoginReason.Checkout,tabDestination(AppTab.Cart))
                                            else if(sessionState.user?.accountType!="marketplace") privateUnavailable()
                                            else {
                                                previewBuyNow=CheckoutLine(product.id,variant?.id,qty)
                                                previewBuyNowDisplay=com.velnox.app.feature.cart.CartItem(id="buy-now-"+product.id,productId=product.id,quantity=qty,selected=true,name=product.name,storeName=product.shopName,imageUrl=imageUrl?:product.images.firstOrNull()?.url,variantId=variant?.id,variantName=variant?.title?:variant?.name,price=variant?.price?:product.displayPrice,currency=product.currency)
                                                requestOverlay("delivery-buy-now")
                                            }
                                        }
                                        else if (sessionState.isAuthenticated) {
                                            productPurchaseBusy = true
                                            scope.launch {
                                                try {
                                                    val added = cart.addRemote(
                                                        repository = customer,
                                                        productId = product.id,
                                                        variantId = variant?.id,
                                                        quantity = qty,
                                                    )
                                                    if (added is CustomerResult.Ok) requestOverlay("checkout")
                                                } finally { productPurchaseBusy = false }
                                            }
                                        } else {
                                            cart.add(
                                                productId = product.id,
                                                name = product.name,
                                                storeName = product.shopName,
                                                imageUrl = imageUrl ?: product.images.firstOrNull()?.url,
                                                variantId = variant?.id,
                                                variantName = variant?.title ?: variant?.name,
                                                price = variant?.price ?: product.displayPrice,
                                                currency = product.currency,
                                                quantity = qty,
                                                maxStock = variant?.stock ?: product.availableStock,
                                            )
                                            requestOverlay("checkout")
                                        }
                                    },
                                    onOpenCart = {
                                        closeOverlay()
                                        requestTab(AppTab.Cart)
                                    },
                                )
                            } else {
                                val page = SettingsPage.fromKey(overlay)
                                if (page != null) {
                                    SettingsDetailScreen(
                                        page = page,
                                        onBack = ::popOverlay,
                                        onOpenSupportChat = { threadId -> if(BuildConfig.PRIMARY_MARKETPLACE_MODE)privateUnavailable()else requestOverlay("thread:$threadId") },
                                    )
                                } else if (overlay.startsWith("order:")) {
                                    if(BuildConfig.PRIMARY_MARKETPLACE_MODE){
                                        val owner=sessionState.user?.takeIf{it.accountType=="marketplace"}?.id
                                        if(owner!=null)PrimaryOrderDetailReadScreen(owner,overlay.removePrefix("order:"),::popOverlay,{closeOverlay();requestTab(AppTab.Cart)},::openProduct)
                                    }else OrderDetailScreen(
                                        orderId = overlay.removePrefix("order:"),
                                        cartState = cart,
                                        onOpenCart = {
                                            closeOverlay()
                                            requestTab(AppTab.Cart)
                                        },
                                        onBack = ::popOverlay,
                                        onOpenProduct = ::openProduct,
                                        onContactSeller = { shopId, prodId ->
                                            if (!sessionState.isAuthenticated) {
                                                askForSignIn(LoginReason.Messages, overlayDestination("shop:$shopId"))
                                            } else {
                                                scope.launch {
                                                    when (val conv = customer.call { api, token -> api.startConversation(token, shopId, prodId) }) {
                                                        is CustomerResult.Ok -> requestOverlay("thread:${conv.value.id}")
                                                        is CustomerResult.Failed -> requestOverlay("messages")
                                                    }
                                                }
                                            }
                                        },
                                    )
                                } else if (overlay.startsWith("chat-shop:") && BuildConfig.PRIMARY_MARKETPLACE_MODE) {
                                    sessionState.user?.takeIf{it.accountType=="marketplace"}?.id?.let{owner->
                                        PrimaryChatStartScreen(owner,overlay.removePrefix("chat-shop:"),{id->popOverlay();requestOverlay("thread:$id")},::popOverlay)
                                    }
                                } else if (overlay.startsWith("thread:")) {
                                    if(BuildConfig.PRIMARY_MARKETPLACE_MODE){
                                        sessionState.user?.takeIf{it.accountType=="marketplace"}?.id?.let{owner->
                                            PrimaryConversationScreen(owner,overlay.removePrefix("thread:"),::popOverlay)
                                        }
                                    }else ConversationScreen(
                                        threadId = overlay.removePrefix("thread:"),
                                        onOpenProduct = ::openProduct,
                                        onBack = ::popOverlay,
                                        onPickImage = onPickImage,
                                        onPickVideo = onPickVideo,
                                    )
                                } else {
                                    PlaceholderDestination(
                                        overlayKey = overlay,
                                        onBack = ::popOverlay,
                                    )
                                }
                            }
                        }
                    }
                }
            }

        val activeNotice = session.notice
        // Do not display "session_unverified" (offline) to customers; it runs and retries silently in background
        if (activeNotice != null && activeNotice != SessionNotice.NetworkUnavailable && !isSplashVisible && sessionState !is SessionState.Loading) {
            SessionStatusPill(
                textRes = noticeMessage(activeNotice),
                showSpinner = false,
                onClick = session::acknowledgeNotice,
            )
        }

        AnimatedVisibility(
            visible = isSplashVisible,
            enter = fadeIn(tween(0)),
            exit = fadeOut(tween(500)),
        ) {
            VelnoxSplashScreen()
        }
    }
    }
    }
}

/** Full-screen luxury emerald/obsidian splash shown while stored session is being verified. */
@Composable
private fun VelnoxSplashScreen() {
    val transition = rememberInfiniteTransition(label = "velnoxSplash")
    val pulse by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "velnoxSplashPulse",
    )
    val floatAnim by transition.animateFloat(
        initialValue = -3f,
        targetValue = 3f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1800, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "velnoxSplashFloat",
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(
                        Color(0xFF070B14),
                        Color(0xFF0A151F),
                        Color(0xFF070B14),
                    ),
                ),
            ),
        contentAlignment = Alignment.Center,
    ) {
        // Ethereal ambient radial glow behind the emblem
        Box(
            modifier = Modifier
                .size(280.dp)
                .graphicsLayer {
                    val scale = 0.90f + 0.15f * pulse
                    scaleX = scale
                    scaleY = scale
                    alpha = 0.50f + 0.35f * pulse
                }
                .background(
                    Brush.radialGradient(
                        colors = listOf(
                            VelnoxBrand.copy(alpha = 0.28f),
                            Color(0xFF047857).copy(alpha = 0.12f),
                            Color.Transparent,
                        ),
                    ),
                ),
        )

        // Main Brand Presentation: Official Velnox Mark + Geometric Wordmark
        Column(
            modifier = Modifier
                .graphicsLayer {
                    val scale = 0.97f + 0.03f * pulse
                    scaleX = scale
                    scaleY = scale
                    translationY = floatAnim
                },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Official Velnox 4-band Mark in crisp white
            Image(
                painter = painterResource(R.drawable.ic_velnox_mark_white),
                contentDescription = "Velnox Emblem",
                modifier = Modifier
                    .size(width = 84.dp, height = 64.dp)
                    .graphicsLayer {
                        alpha = 0.95f + 0.05f * pulse
                    },
            )

            Spacer(Modifier.height(22.dp))

            // Official Velnox Wordmark SVG path (replaces generic font)
            Image(
                painter = painterResource(R.drawable.ic_velnox_wordmark_white),
                contentDescription = "VELNOX",
                modifier = Modifier
                    .size(width = 168.dp, height = 35.dp)
                    .graphicsLayer {
                        alpha = 0.95f
                    },
            )

            Spacer(Modifier.height(14.dp))

            // Premium brand lockup subtitle with subtle glowing accents
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                Box(
                    modifier = Modifier
                        .width(22.dp)
                        .height(1.dp)
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(Color.Transparent, VelnoxBrand.copy(alpha = 0.7f)),
                            ),
                        ),
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = "MARKETPLACE",
                    style = Text2xs.copy(
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = 4.5.sp,
                    ),
                    color = VelnoxBrand,
                )
                Spacer(Modifier.width(10.dp))
                Box(
                    modifier = Modifier
                        .width(22.dp)
                        .height(1.dp)
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(VelnoxBrand.copy(alpha = 0.7f), Color.Transparent),
                            ),
                        ),
                )
            }
        }

        // Bottom status / verification indicator
        Box(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(bottom = 32.dp),
            contentAlignment = Alignment.Center,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .clip(Circle)
                        .background(VelnoxBrand.copy(alpha = 0.4f + 0.6f * pulse)),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "SECURE ECOSYSTEM",
                    style = Text2xs.copy(
                        letterSpacing = 2.sp,
                        fontWeight = FontWeight.Medium,
                    ),
                    color = Color(0xFF64748B),
                )
            }
        }
    }
}

/**
 * A small, non-blocking status pill in the top corner.
 *
 * While a stored session is being verified it says so without covering the
 * catalogue — blocking the whole screen to ask "were you signed in?" would be the
 * startup screen this part set out to remove. If the API could not be reached it
 * says the session could not be verified, and tapping it dismisses the message.
 */
@Composable
private fun BoxScope.SessionStatusPill(
    textRes: Int,
    showSpinner: Boolean,
    onClick: (() -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .statusBarsPadding()
            .padding(top = VelnoxSpacing.sm, end = PageGutter)
            .align(Alignment.TopEnd)
            .clip(Squircle)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .then(
                if (onClick != null) {
                    Modifier.velnoxClickable(onClick = onClick)
                } else {
                    Modifier
                },
            )
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (showSpinner) {
            CircularProgressIndicator(
                modifier = Modifier.size(12.dp),
                strokeWidth = 1.5.dp,
                color = VelnoxBrand,
            )
            Spacer(Modifier.width(6.dp))
        }
        Text(
            text = stringResource(textRes),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/**
 * What the status pill says for each notice.
 *
 * Each notice is a different sentence to the user: "we could not verify your
 * session" is not "your Google account is now connected", and neither is "it could
 * not be connected".
 */
private fun noticeMessage(notice: SessionNotice): Int = when (notice) {
    SessionNotice.NetworkUnavailable -> R.string.session_unverified
    SessionNotice.GoogleLinked -> R.string.google_link_success
    SessionNotice.GoogleLinkFailed -> R.string.login_error_google_link_failed
}

/**
 * Maps a failed sign-in to a message resource.
 *
 * Network and server failures say "try again", credential failures say "check
 * your details": a user must never be told their password is wrong because the
 * phone was offline.
 */
private fun authMessage(error: AuthError): Int = when (error) {
    AuthError.InvalidCredentials -> R.string.login_error_invalid_credentials
    AuthError.Network -> R.string.login_error_network
    AuthError.RateLimited -> R.string.login_error_rate_limited
    AuthError.AccountDisabled -> R.string.login_error_account_disabled
    AuthError.Validation -> R.string.login_error_validation
    AuthError.BotVerificationFailed -> R.string.qa_bot_verification_failed
    AuthError.ValidationOrVerification -> R.string.qa_form_or_verification_failed
    AuthError.EmailExists -> R.string.register_error_email_exists
    AuthError.EmailNotConfigured -> R.string.login_error_email_not_configured
    AuthError.InvalidResetToken -> R.string.login_error_invalid_reset_token
    AuthError.InvalidProviderToken -> R.string.login_error_google_failed
    AuthError.ProviderUnavailable -> R.string.login_error_google_unavailable
    AuthError.LinkRequired -> R.string.login_error_google_link_required
    AuthError.EmailMismatch -> R.string.login_error_google_email_mismatch
    AuthError.IdentityConflict -> R.string.login_error_google_identity_conflict
    else -> R.string.login_error_generic
}

@Composable
private fun TabContent(
    tab: AppTab,
    cart: CartState,
    notifications: NotificationsState,
    sessionState: SessionState,
    activeOrdersFilter: String?,
    onOpenOverlay: (String) -> Unit,
    onOpenTab: (AppTab) -> Unit,
    onSelectOrdersFilter: (OrdersFilter) -> Unit,
    onSignOut: () -> Unit,
    onPickImage: (((Uri?) -> Unit) -> Unit)? = null,
) {
    when (tab) {
        AppTab.Home -> HomeScreen(
            onOpenCategoryHub = { onOpenOverlay("category") },
            onOpenListing = { categoryId ->
                // "All" is the hub, not a category of its own.
                if (categoryId == ALL_CATEGORY) {
                    onOpenOverlay("category")
                } else {
                    onOpenOverlay("category:$categoryId")
                }
            },
            onOpenProduct = { onOpenOverlay("product:$it") },
            onOpenMessages = { onOpenOverlay("messages") },
            onOpenNotifications = { onOpenOverlay("notifications") },
            unreadNotificationsCount = notifications.unreadBadgeCount(
                showOrders = LocalPreferences.current.current.notifyOrderUpdates,
                showPromotions = LocalPreferences.current.current.notifyPromotions,
            ),
            onOpenSearch = { onOpenOverlay("search") },
        )

        AppTab.Market -> MarketScreen(
            initialCategorySlug = null,
            onBack = null,
            onOpenProduct = { onOpenOverlay("product:$it") },
            onOpenCategory = { slug -> onOpenOverlay("category:$slug") },
        )

        AppTab.Orders -> if(BuildConfig.PRIMARY_MARKETPLACE_MODE){
            val owner=sessionState.user?.takeIf{it.accountType=="marketplace"}?.id
            if(owner!=null)PrimaryOrdersReadScreen(
                owner, {onOpenOverlay("order:$it")}, {onOpenTab(AppTab.Home)},
                initialFilter = OrdersFilter.entries.firstOrNull { it.name == activeOrdersFilter } ?: OrdersFilter.All,
            )
        }else OrdersScreen(
            onOpenOrder = { onOpenOverlay("order:$it") },
            onBrowseProducts = { onOpenTab(AppTab.Home) },
            initialFilter = OrdersFilter.entries.firstOrNull { it.name == activeOrdersFilter } ?: OrdersFilter.All,
        )

        AppTab.Cart -> CartScreen(
            state = cart,
            onCheckout = { onOpenOverlay("checkout") },
            onBrowseProducts = { onOpenTab(AppTab.Home) },
            onOpenProduct = { onOpenOverlay("product:$it") },
        )

        AppTab.Account -> {
            // The Account tab is protected by AccessPolicy, so a missing user
            // means the session ended between the tap and this frame. Render
            // nothing rather than an account that is not real.
            val user = sessionState.user
            if (user != null) {
                if (BuildConfig.PRIMARY_MARKETPLACE_MODE && user.accountType != "marketplace") {
                    Column(modifier = Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(stringResource(if (user.accountType == "marketplace") R.string.qa_account_title else R.string.qa_provisional_account_title), style = MaterialTheme.typography.headlineSmall)
                        Text(user.name, style = MaterialTheme.typography.titleLarge)
                        Text(user.email, style = MaterialTheme.typography.bodyMedium)
                        if (user.emailVerified == false) Text(stringResource(R.string.qa_email_unverified), style = MaterialTheme.typography.bodyMedium)
                        if (user.accountType == "marketplace") {
                            Button(onClick = { onOpenTab(AppTab.Cart) }) { Text(stringResource(R.string.cart_title)) }
                            Button(onClick = { onOpenOverlay(SettingsPage.Addresses.key) }) { Text(stringResource(R.string.settings_addresses)) }
                        }
                        Text(stringResource(R.string.qa_private_commerce_unavailable), style = MaterialTheme.typography.bodySmall)
                        Button(onClick = onSignOut) { Text(stringResource(R.string.qa_mobile_sign_out)) }
                    }
                } else ProfileScreen(
                    user = user,
                    onOpenSettings = { onOpenOverlay("settings") },
                    onOpenEditProfile = { onOpenOverlay(SettingsPage.EditProfile.key) },
                    onOpenAddresses = { onOpenOverlay(SettingsPage.Addresses.key) },
                    onOpenOrders = { onSelectOrdersFilter(OrdersFilter.All) },
                    onOpenWishlist = { onOpenOverlay("wishlist") },
                    onOpenMessages = { onOpenOverlay("messages") },
                    onOpenHelpCenter = { onOpenOverlay(SettingsPage.HelpCenter.key) },
                    onPickImage = onPickImage,
                    onOpenOrdersWithFilter = onSelectOrdersFilter,
                )
            }
        }
    }
}
