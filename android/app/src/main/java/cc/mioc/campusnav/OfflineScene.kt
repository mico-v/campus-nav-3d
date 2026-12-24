package cc.mioc.campusnav

import android.annotation.SuppressLint
import android.webkit.*
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebViewAssetLoader

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun OfflineScene(campus: String, building: String, from: String, to: String, extra: String) {
    AndroidView(modifier = Modifier.fillMaxSize(), factory = { context ->
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context)).build()
        WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse =
                    loader.shouldInterceptRequest(request.url) ?: WebResourceResponse("text/plain","UTF-8",404,"Missing",emptyMap(),null)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    return uri.scheme != "https" || uri.host != "appassets.androidplatform.net" ||
                        uri.path !in setOf("/assets/map/demo.html","/assets/map/structure.html")
                }
            }
            val query = when {
                building.isNotEmpty() -> "&building=$building"
                from.isNotEmpty() && to.isNotEmpty() -> "&from=$from&to=$to$extra"
                else -> ""
            }
            loadUrl("https://appassets.androidplatform.net/assets/map/demo.html?shell=1&campus=$campus&view=3d$query")
        }
    }, onRelease = { it.stopLoading(); it.destroy() }, update = {})
}
