package lat.trails.android

import android.content.Context
import android.os.Build
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

private const val SHEET = "trailsLatPageStyle"

/** Hands the page the system's dynamic colors and the insets of the bars it draws under. */
class PageStyle(context: Context, private val webView: WebView, private val origin: String) {

  private val colors = systemColors(context)
  private var insets = mapOf<String, Float>()
  private var script: ScriptHandler? = null

  // Every inset is in CSS pixels
  fun setInsets(top: Float, right: Float, bottom: Float, left: Float) {
    insets = mapOf("top" to top, "right" to right, "bottom" to bottom, "left" to left)
    apply()
  }

  // A script that runs at document start reaches the page before its first paint, but it only
  // applies to pages loaded after it's added, so the page already up gets it evaluated too.
  //
  // At document start there is no <html> to put a style on yet, so the properties go in a sheet
  // the document adopts, which the cascade puts after the page's own.
  private fun apply() {
    val properties =
        colors.map { (name, color) -> "--m3-$name: $color;" } +
            insets.map { (side, px) -> "--inset-$side: ${px}px;" }
    val source =
        """
        if (!window.$SHEET) {
          window.$SHEET = new CSSStyleSheet();
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, window.$SHEET];
        }
        window.$SHEET.replaceSync(':root { ${properties.joinToString(separator = " ")} }');
        """.trimIndent()
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      script?.remove()
      script = WebViewCompat.addDocumentStartJavaScript(webView, source, setOf(origin))
    }
    webView.evaluateJavascript(source, null)
  }
}

// Android 14 is the first to name its dynamic colors by Material 3 role.
private fun systemColors(context: Context): List<Pair<String, String>> {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
    return listOf()
  }

  return listOf(
      "primary" to android.R.color.system_primary_light,
      "on-primary" to android.R.color.system_on_primary_light,
      "primary-container" to android.R.color.system_primary_container_light,
      "on-primary-container" to android.R.color.system_on_primary_container_light,
      "secondary-container" to android.R.color.system_secondary_container_light,
      "on-secondary-container" to android.R.color.system_on_secondary_container_light,
      "surface" to android.R.color.system_surface_light,
      "on-surface" to android.R.color.system_on_surface_light,
      "on-surface-variant" to android.R.color.system_on_surface_variant_light,
      "surface-container-low" to android.R.color.system_surface_container_low_light,
      "surface-container" to android.R.color.system_surface_container_light,
      "surface-container-high" to android.R.color.system_surface_container_high_light,
      "surface-container-highest" to android.R.color.system_surface_container_highest_light,
      "outline" to android.R.color.system_outline_light,
      "outline-variant" to android.R.color.system_outline_variant_light,
  ).map { (name, id) -> name to "#%06x".format(context.getColor(id) and 0xffffff) }
}
