package lat.trails.android

import android.net.Uri
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import lat.trails.wire.APP_BRIDGE
import org.json.JSONObject

/**
 * The channel the page sees at APP_BRIDGE, see ios/PageBridge.swift. Messages go back to the page
 * that last sent one.
 */
class PageBridge(webView: WebView, origin: String) {

  private val handlers = mutableMapOf<String, (JSONObject) -> Unit>()
  private var page: JavaScriptReplyProxy? = null

  init {
    // Without the listener the page has no APP_BRIDGE and behaves as it does in a browser.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
      WebViewCompat.addWebMessageListener(webView, APP_BRIDGE, setOf(origin)) {
          _: WebView, message: WebMessageCompat, _: Uri, isMainFrame: Boolean,
          reply: JavaScriptReplyProxy ->
        if (isMainFrame) {
          page = reply
          val parsed = JSONObject(message.data ?: return@addWebMessageListener)
          handlers[parsed.getString("type")]?.invoke(parsed)
        }
      }
    }
  }

  /** Calls handler with every message of the type. */
  fun handle(type: String, handler: (JSONObject) -> Unit) {
    handlers[type] = handler
  }

  fun send(message: JSONObject) {
    page?.postMessage(message.toString())
  }
}
