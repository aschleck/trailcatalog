package lat.trails.android

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Message
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import lat.trails.wire.PRODUCTION_HOST
import lat.trails.wire.PRODUCTION_ORIGIN
import lat.trails.wire.SERVER_PATHS

// The page claims trails.lat as its origin so that the API, its cookies, and the basemap's origin
// allowlist treat it the same as the website.

// A debuggable build can load the page from a dev server instead, which also serves the client so
// that it needs no reinstall:
//   adb reverse tcp:7069 tcp:7069
//   adb shell am start -S -n lat.trails.android/.MainActivity --es origin http://localhost:7069
// An empty origin goes back to trails.lat.
private const val ORIGIN_EXTRA = "origin"

class MainActivity : ComponentActivity() {

  private lateinit var webView: WebView
  private lateinit var recorder: RecorderBridge
  private lateinit var login: LoginBridge
  private lateinit var location: NativeLocation

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
      WebView.setWebContentsDebuggingEnabled(true)
    }
    val origin = getOrigin()

    val loader =
        WebViewAssetLoader.Builder()
            .setDomain(PRODUCTION_HOST)
            .addPathHandler("/static/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    val back = object : OnBackPressedCallback(/* enabled= */ false) {
      override fun handleOnBackPressed() {
        webView.goBack()
      }
    }
    onBackPressedDispatcher.addCallback(this, back)

    webView = WebView(this)
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    // Without it window.open replaces the page in this WebView instead of reaching onCreateWindow.
    webView.settings.setSupportMultipleWindows(true)
    webView.webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(
          view: WebView,
          request: WebResourceRequest,
      ): WebResourceResponse? {
        if (request.url.host != PRODUCTION_HOST) {
          return null
        }
        // The server answers SERVER_PATHS, and the client renders every other route itself, so
        // every other page gets the same document.
        if (request.isForMainFrame) {
          val path = request.url.path.orEmpty()
          if (SERVER_PATHS.any(path::startsWith)) {
            return null
          }
          return WebResourceResponse("text/html", "utf-8", assets.open("index.html"))
        }
        // Anything that isn't a bundled file, like /api/, goes to the network
        return loader.shouldInterceptRequest(request.url)
      }

      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (request.url.host == Uri.parse(origin).host) {
          return false
        }
        startActivity(Intent(Intent.ACTION_VIEW, request.url))
        return true
      }

      override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        location.reset()
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
        back.isEnabled = view.canGoBack()
      }
    }

    // The page only comes in light, so the bars over it keep dark icons even in dark mode
    enableEdgeToEdge(
        statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
        navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
    )
    val style = PageStyle(this, webView, origin)
    val bridge = PageBridge(webView, origin)
    val permission = LocationPermission(this)
    recorder = RecorderBridge(this, permission, bridge)
    login = LoginBridge(this, bridge, origin)
    location = NativeLocation(this, permission, bridge)
    webView.webChromeClient = object : WebChromeClient() {
      // window.open goes to the browser, the same as on iOS. The new window only learns its URL
      // once it starts loading, so it gets a WebView that hands its first navigation off.
      override fun onCreateWindow(
          view: WebView,
          isDialog: Boolean,
          isUserGesture: Boolean,
          resultMsg: Message,
      ): Boolean {
        val window = WebView(this@MainActivity)
        window.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(
              view: WebView,
              request: WebResourceRequest,
          ): Boolean {
            startActivity(Intent(Intent.ACTION_VIEW, request.url))
            view.destroy()
            return true
          }
        }
        (resultMsg.obj as WebView.WebViewTransport).webView = window
        resultMsg.sendToTarget()
        return true
      }
    }
    val container = FrameLayout(this)
    container.addView(webView)
    ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
      val bars =
          insets.getInsets(
              WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      // The keyboard shrinks the page rather than covering it, and covers the navigation bar
      view.setPadding(0, 0, 0, ime.bottom)
      val density = resources.displayMetrics.density
      style.setInsets(
          top = bars.top / density,
          right = bars.right / density,
          bottom = if (ime.bottom > 0) 0f else bars.bottom / density,
          left = bars.left / density,
      )
      WindowInsetsCompat.CONSUMED
    }
    setContentView(container)

    if (savedInstanceState == null) {
      webView.loadUrl("$origin/")
    } else {
      webView.restoreState(savedInstanceState)
    }
  }

  // The fallback Custom Tab's login callback, see LoginBridge. The launcher's intent has no data.
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    intent.data?.let(login::callbackReceived)
  }

  // Kept across launches, so that the launcher icon opens the dev server too
  private fun getOrigin(): String {
    val production = PRODUCTION_ORIGIN
    if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) {
      return production
    }
    val preferences = getSharedPreferences("debug", MODE_PRIVATE)
    intent.getStringExtra(ORIGIN_EXTRA)?.let {
      preferences.edit().putString(ORIGIN_EXTRA, it.ifEmpty { null }).apply()
    }
    return preferences.getString(ORIGIN_EXTRA, null) ?: production
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    webView.saveState(outState)
  }

  override fun onResume() {
    super.onResume()
    webView.onResume()
    webView.resumeTimers()
    RecordingService.setLive(true)
    location.setResumed(true)
  }

  override fun onPause() {
    location.setResumed(false)
    RecordingService.setLive(false)
    webView.onPause()
    webView.pauseTimers()
    super.onPause()
  }

  override fun onDestroy() {
    recorder.dispose()
    webView.destroy()
    super.onDestroy()
  }
}
