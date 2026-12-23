package com.velnox.app.feature.auth

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.http.SslError
import android.webkit.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay
import org.json.JSONTokener

/** Only the trusted challenge page is top-level. Credentials never enter this WebView. */
@Composable
@SuppressLint("SetJavaScriptEnabled")
fun TurnstileDialog(action: String, onToken: (String) -> Unit, onCancel: () -> Unit) {
    require(action == "mobile_password_login" || action == "mobile_password_register")
    val url = "https://velshop.pages.dev/mobile-verify.html?action=$action"
    var failed by remember(url) { mutableStateOf(false) }
    var loaded by remember(url) { mutableStateOf(false) }
    var view by remember(url) { mutableStateOf<WebView?>(null) }
    val tokenCallback by rememberUpdatedState(onToken)
    DisposableEffect(url) {
        onDispose { view?.let { it.stopLoading(); it.destroy() } }
    }
    LaunchedEffect(url) { delay(300_000); failed = true }
    LaunchedEffect(url, loaded) { if (!loaded) { delay(30_000); failed = true } }
    LaunchedEffect(view, loaded, failed) {
        val web = view ?: return@LaunchedEffect
        if (!loaded || failed) return@LaunchedEffect
        repeat(300) {
            if (web.url != url || failed) { failed = true; return@LaunchedEffect }
            web.evaluateJavascript("(function(){const t=window.__velnoxTurnstileToken;if(typeof t==='string'&&t.length>0){window.__velnoxTurnstileToken=null;return t}return null})()") { raw ->
                if (!failed && loaded && web.url == url) {
                    val token = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull()
                    if (token != null && token.length in 1..2048) { loaded = false; tokenCallback(token) }
                }
            }
            delay(1000)
            if (!loaded) return@LaunchedEffect
        }
        failed = true
    }
    AlertDialog(onDismissRequest = onCancel,
        title = { Text("ยืนยันว่าไม่ใช่บอท") },
        text = {
            if (failed) Text("ยืนยันไม่สำเร็จ กรุณาปิดแล้วลองใหม่")
            else AndroidView(modifier = Modifier.fillMaxWidth().height(300.dp), factory = { context ->
                WebView(context).apply {
                    setBackgroundColor(android.graphics.Color.WHITE)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    settings.setSupportMultipleWindows(false)
                    CookieManager.getInstance().setAcceptCookie(true)
                    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(w: WebView, r: WebResourceRequest): Boolean =
                            r.isForMainFrame && r.url.toString() != url
                        override fun onPageStarted(w: WebView, u: String?, icon: Bitmap?) {
                            loaded = false
                            if (u != url) { failed = true; w.stopLoading() }
                        }
                        override fun onPageFinished(w: WebView, u: String?) {
                            if (!failed && u == url && w.url == url) loaded = true
                        }
                        override fun onReceivedSslError(w: WebView, handler: SslErrorHandler, error: SslError) {
                            handler.cancel(); failed = true
                        }
                        override fun onReceivedError(w: WebView, r: WebResourceRequest, e: WebResourceError) {
                            if (r.isForMainFrame) failed = true
                        }
                        override fun onReceivedHttpError(w: WebView, r: WebResourceRequest, e: WebResourceResponse) {
                            if (r.isForMainFrame) failed = true
                        }
                    }
                    view = this
                    loadUrl(url)
                }
            })
        }, confirmButton = { TextButton(onClick = onCancel) { Text("ยกเลิก") } })
}
