package com.velnox.app

import android.net.Uri
import android.content.Intent
import kotlinx.coroutines.launch
import com.velnox.app.core.auth.SignInResult
import com.velnox.app.core.auth.AuthError
import com.velnox.app.core.session.SessionState
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import com.velnox.app.navigation.VelnoxApp

class MainActivity : ComponentActivity() {

    private var imagePickerCallback: ((Uri?) -> Unit)? = null
    private var videoPickerCallback: ((Uri?) -> Unit)? = null

    // Register ActivityResult launcher strictly during Activity initialization before STARTED state.
    // Completely decouples image picking from Compose lifecycle and LocalActivityResultRegistryOwner.
    private val pickImageLauncher = registerForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri: Uri? ->
        val cb = imagePickerCallback
        imagePickerCallback = null
        cb?.invoke(uri)
    }

    private val pickVideoLauncher = registerForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri: Uri? ->
        val cb = videoPickerCallback
        videoPickerCallback = null
        cb?.invoke(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        handleBrowserCallback(intent)
        setContent {
            VelnoxApp(
                onPickImage = { callback ->
                    imagePickerCallback = callback
                    try {
                        pickImageLauncher.launch("image/*")
                    } catch (_: Exception) {
                        imagePickerCallback = null
                    }
                },
                onPickVideo = { callback ->
                    videoPickerCallback = callback
                    try {
                        pickVideoLauncher.launch("video/*")
                    } catch (_: Exception) {
                        videoPickerCallback = null
                    }
                },
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleBrowserCallback(intent)
    }

    private fun handleBrowserCallback(intent: Intent?) {
        if (!BuildConfig.QA_CATALOG_ONLY || intent?.action != Intent.ACTION_VIEW) return
        val received = intent.dataString ?: return
        val app = application as VelnoxApplication
        val exchange = app.browserLogin.consume(received) ?: return
        // Do not retain authorization codes in the Activity's launch intent.
        intent.data = null
        if (app.browserLoginBusy.value) return
        app.browserLoginBusy.value = true
        app.browserLoginError.value = null
        app.browserScope.launch {
            try {
                // Initial restore must finish before accepting a new account.
                while (app.session.state is SessionState.Loading) kotlinx.coroutines.delay(20)
                val result = app.session.signInWithBrowser(exchange.code, exchange.verifier)
                if (result is SignInResult.Failure) app.browserLoginError.value = result.error
            } finally {
                app.browserLoginBusy.value = false
            }
        }
    }

    override fun onPause() {
        super.onPause()
        // Clear focus so switching windows or returning to the app never automatically pops up the keyboard
        currentFocus?.clearFocus()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) {
            currentFocus?.clearFocus()
        }
    }
}
