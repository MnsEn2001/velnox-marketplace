package com.velnox.app.feature.auth

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.http.SslError
import android.webkit.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.velnox.app.R
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONTokener
import kotlin.coroutines.resume

/** A single accepted token belongs to this exact attempt. Never log or persist it. */
internal class OneTimeTurnstileToken {
    private var sent = false
    fun accept(raw: String?): String? {
        if (sent || raw == null) return null
        val token = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull()
        if (token == null || token.isBlank() || token.length !in 1..2048 || token.any { it.isISOControl() }) return null
        sent = true
        return token
    }
}

/** Only the trusted challenge page is top-level. Credentials never enter this WebView. */
@Composable
@SuppressLint("SetJavaScriptEnabled")
fun TurnstileDialog(action: String, onToken: (String) -> Unit, onCancel: () -> Unit) {
    require(action == "mobile_password_login" || action == "mobile_password_register")
    val url = "https://velshop.pages.dev/mobile-verify.html?action=$action"
    var retryKey by remember(url) { mutableIntStateOf(0) }
    val tokenCallback by rememberUpdatedState(onToken)
    Dialog(onDismissRequest = onCancel,properties = DialogProperties(usePlatformDefaultWidth=false)) {
        Surface(shape=MaterialTheme.shapes.large, color=MaterialTheme.colorScheme.surface,
            tonalElevation=4.dp, modifier=Modifier.padding(horizontal=16.dp).widthIn(max=344.dp).fillMaxWidth()) {
            Column(modifier=Modifier.padding(16.dp), verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.qa_bot_title),style=MaterialTheme.typography.titleMedium)
                Text(stringResource(R.string.qa_bot_subtitle),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                key(retryKey) {
                    VerificationWebView(url,onToken={tokenCallback(it)},onRetry={retryKey++})
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.End) {
                    TextButton(onClick=onCancel) { Text(stringResource(android.R.string.cancel)) }
                }
            }
        }
    }
}

@Composable
@SuppressLint("SetJavaScriptEnabled")
private fun VerificationWebView(url:String,onToken:(String)->Unit,onRetry:()->Unit) {
    var failed by remember(url){mutableStateOf(false)}
    var loaded by remember(url){mutableStateOf(false)}
    var view by remember(url){mutableStateOf<WebView?>(null)}
    val gate=remember(url){OneTimeTurnstileToken()}
    val tokenCallback by rememberUpdatedState(onToken)
    DisposableEffect(url) {
        onDispose { view?.let { it.stopLoading();it.destroy() } }
    }
    LaunchedEffect(url) { delay(300_000); failed=true }
    LaunchedEffect(url,loaded) { if(!loaded){delay(30_000);failed=true} }
    LaunchedEffect(view,loaded,failed) {
        val web=view?:return@LaunchedEffect
        if(!loaded||failed)return@LaunchedEffect
        while(loaded&&!failed) {
            if(web.url!=url){failed=true;return@LaunchedEffect}
            // Do not erase the page token before the native callback has accepted it.
            // Await one JS reply at a time, and dispatch at most once.
            val raw=withTimeoutOrNull(2000) {
                suspendCancellableCoroutine<String?> { continuation ->
                    web.evaluateJavascript("(typeof window.__velnoxTurnstileToken==='string'?window.__velnoxTurnstileToken:null)") { value ->
                        if(continuation.isActive) continuation.resume(value)
                    }
                }
            }
            if(!failed&&loaded&&web.url==url){
                val token=gate.accept(raw)
                if(token!=null){tokenCallback(token);return@LaunchedEffect}
            }
            delay(250)
        }
    }
    if(failed){
        Column(horizontalAlignment=Alignment.CenterHorizontally,modifier=Modifier.fillMaxWidth()){
            Text(stringResource(R.string.qa_bot_load_failed),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.error)
            TextButton(onClick=onRetry){Text(stringResource(R.string.qa_bot_retry))}
        }
    }else{
        Surface(shape=MaterialTheme.shapes.medium,color=androidx.compose.ui.graphics.Color.White,modifier=Modifier.fillMaxWidth()){
            Column {
                if(!loaded)LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                AndroidView(modifier=Modifier.fillMaxWidth().height(214.dp),factory={ context->
                    WebView(context).apply {
                        setBackgroundColor(android.graphics.Color.WHITE)
                        settings.javaScriptEnabled=true
                        settings.domStorageEnabled=true
                        settings.allowFileAccess=false
                        settings.allowContentAccess=false
                        settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
                        settings.setSupportMultipleWindows(false)
                        CookieManager.getInstance().setAcceptCookie(true)
                        CookieManager.getInstance().setAcceptThirdPartyCookies(this,true)
                        webViewClient=object:WebViewClient(){
                            override fun shouldOverrideUrlLoading(w:WebView,r:WebResourceRequest):Boolean =
                                r.isForMainFrame && r.url.toString()!=url
                            override fun onPageStarted(w:WebView,u:String?,icon:Bitmap?){
                                loaded=false
                                if(u!=url){failed=true;w.stopLoading()}
                            }
                            override fun onPageFinished(w:WebView,u:String?){
                                if(!failed&&u==url&&w.url==url)loaded=true
                            }
                            override fun onReceivedSslError(w:WebView,h:SslErrorHandler,e:SslError){h.cancel();failed=true}
                            override fun onReceivedError(w:WebView,r:WebResourceRequest,e:WebResourceError){if(r.isForMainFrame)failed=true}
                            override fun onReceivedHttpError(w:WebView,r:WebResourceRequest,e:WebResourceResponse){if(r.isForMainFrame)failed=true}
                        }
                        view=this
                        loadUrl(url)
                    }
                })
            }
        }
    }
}
