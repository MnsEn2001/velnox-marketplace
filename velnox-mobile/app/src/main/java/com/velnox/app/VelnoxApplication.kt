package com.velnox.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.velnox.app.core.auth.MobileBrowserAuthApi
import androidx.compose.runtime.mutableStateOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import com.velnox.app.core.auth.AuthError
import com.velnox.app.core.auth.AuthApi
import com.velnox.app.core.auth.AuthRemoteDataSource
import com.velnox.app.core.auth.AuthRepository
import com.velnox.app.core.auth.GoogleClientIdSource
import com.velnox.app.core.auth.TokenRefresher
import com.velnox.app.core.catalog.CatalogRemoteDataSource
import com.velnox.app.core.catalog.CatalogRepository
import com.velnox.app.core.customer.CustomerRemoteDataSource
import com.velnox.app.core.customer.CustomerRepository
import com.velnox.app.core.customer.PrimaryCustomerApi
import com.velnox.app.core.network.CanonicalProductImage
import com.velnox.app.core.network.BackendEndpointRouter
import com.velnox.app.core.preferences.PreferencesRepository
import com.velnox.app.core.session.SessionController
import com.velnox.app.core.session.SessionManager
import com.velnox.app.core.session.SessionVault

/**
 * Application entry point. Owns the process-scoped singletons so they outlive a
 * composition and a configuration change:
 *
 * - [preferences] — language, appearance and notification switches (DataStore).
 * - [session] — authentication state, resolved once at startup.
 * - [googleClientId] — resolves the public Web OAuth client id for Google
 *   Sign-In, from the build or from the API's config probe.
 * - [catalog] — the public product catalogue, cached in memory across screens.
 * - [customer] — the authenticated customer API (profile, addresses, cart, orders…).
 * - [backendRouter] — dynamic host failover router (workers.dev -> api.velnox.live).
 * - [tokenRefresher] — single-flight mutex token refresh coordinator.
 *
 * Wiring, in one place: `SessionVault` (Android Keystore) → `SessionManager`
 * (single in-memory token + expiry) → `AuthRemoteDataSource` (OkHttp) →
 * `AuthRepository` (rules) → `SessionController` (Compose state).
 */
class VelnoxApplication : Application(), ImageLoaderFactory {

    lateinit var preferences: PreferencesRepository
        private set

    lateinit var session: SessionController
        private set

    /** Dynamic host failover and dialect routing coordinator. */
    lateinit var backendRouter: BackendEndpointRouter
        private set

    /** Single-flight mutex token refresh coordinator preventing concurrent token reuse. */
    lateinit var tokenRefresher: TokenRefresher
        private set

    /** Shared by the repository and the Google flow, so there is one client. */
    lateinit var authApi: AuthApi
        private set

    lateinit var googleClientId: GoogleClientIdSource
        private set

    /**
     * The public catalogue. One instance for the process, so the product list and
     * its images survive tab switches without re-requesting them, and the app has
     * a single place that knows the API base URL.
     */
    lateinit var catalog: CatalogRepository
        private set

    /** Authenticated customer data; attaches the session token and reacts to a 401. */
    lateinit var customer: CustomerRepository
        private set

    override fun onCreate() {
        super.onCreate()
        // Keep Android's default fatal-exception handling intact. Swallowing
        // an uncaught main-thread exception can leave a dead, frozen app.
        val defaultHandler = Thread.getDefaultUncaughtExceptionHandler()
        if (defaultHandler != null) {
            Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
                try {
                    android.util.Log.e("VelnoxCrash", "Uncaught exception: ${throwable.javaClass.simpleName}")
                } finally {
                    defaultHandler.uncaughtException(thread, throwable)
                }
            }
        }
        preferences = PreferencesRepository(this)

        val sharedClient = BackendEndpointRouter.defaultClient()
        val router = BackendEndpointRouter(client = sharedClient)
        backendRouter = router

        val api: AuthApi = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) MobileBrowserAuthApi(sharedClient) else AuthRemoteDataSource(client = sharedClient, router = router)
        authApi = api
        googleClientId = GoogleClientIdSource(api)

        catalog = CatalogRepository(CatalogRemoteDataSource(client = sharedClient, router = router))

        val sessions = SessionManager(SessionVault(this))
        val refresher = TokenRefresher(api = api, sessions = sessions)
        tokenRefresher = refresher

        session = SessionController(
            repository = AuthRepository(
                api = api,
                sessions = sessions,
                tokenRefresher = refresher,
            ),
        )

        customer = CustomerRepository(
            api = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) PrimaryCustomerApi(sharedClient) { session.state.user?.id } else CustomerRemoteDataSource(context = this, client = sharedClient, router = router),
            token = {
                if (!BuildConfig.PRIMARY_MARKETPLACE_MODE) sessions.current()
                else if (session.state.user?.accountType == "marketplace") {
                    sessions.currentSession()?.takeIf {
                        it.backendFlavor == com.velnox.app.core.auth.PROVISIONAL_MOBILE_FLAVOR &&
                        !sessions.hasExpiredDeadline(it)
                    }?.token
                } else null
            },
            onUnauthorized = { session.onUnauthorized() },
            tokenRefresher = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) null else refresher,
            sessions = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) null else sessions,
            rejectChangedSession = BuildConfig.PRIMARY_MARKETPLACE_MODE,
            accountOwner = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) ({ session.state.user?.takeIf { it.accountType == "marketplace" }?.id }) else null,
            onUnauthorizedForToken = if (BuildConfig.PRIMARY_MARKETPLACE_MODE) ({ token -> session.onUnauthorized(token) }) else null,
        )
        if (BuildConfig.PRIMARY_MARKETPLACE_MODE) com.velnox.app.feature.profile.AddressBookState.configureOwnerScope { session.state.user?.takeIf { it.accountType == "marketplace" }?.id }
    }

    /**
     * Optimized ImageLoader for e-commerce performance:
     * - Strict memory cache cap (15% max available heap) prevents memory pressure and crashes on low-RAM phones.
     * - 50MB LRU disk cache caches product thumbnails and promotional banners across sessions.
     * - allowRgb565(true) uses 2 bytes per pixel instead of 4 for opaque product photos on low memory devices.
     * - Respect cache headers so a private or expired image is not forced into the disk cache.
     */
    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .components { add(CanonicalProductImage.ImageInterceptor()) }
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.15)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("image_cache"))
                    .maxSizeBytes(50L * 1024 * 1024)
                    .build()
            }
            .respectCacheHeaders(true)
            .allowRgb565(true)
            .build()
    }
}
