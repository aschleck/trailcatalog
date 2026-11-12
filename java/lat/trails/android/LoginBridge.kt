package lat.trails.android

import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.browser.auth.AuthTabIntent
import lat.trails.wire.APP_LOGIN_SCHEME
import lat.trails.wire.LOGIN_CANCELLED
import lat.trails.wire.LOGIN_OPEN
import lat.trails.wire.LOGIN_SIGNED_IN
import org.json.JSONObject

/**
 * Opens the page's logins in an Auth Tab and hands it back the callback. See
 * app_login.ts for the messages.
 *
 * Chrome before 137 falls back to a Custom Tab, which sends the callback to MainActivity's intent
 * filter instead of the launcher, so MainActivity passes it to callbackReceived.
 */
class LoginBridge(
    activity: ComponentActivity,
    private val bridge: PageBridge,
    private val origin: String,
) {

  // Registered before the activity starts, as ActivityResultCaller requires
  private val launcher =
      AuthTabIntent.registerActivityResultLauncher(activity) { result ->
        val uri = result.resultUri
        if (result.resultCode == AuthTabIntent.RESULT_OK && uri != null) {
          callbackReceived(uri)
        } else {
          bridge.send(JSONObject().put("type", LOGIN_CANCELLED))
        }
      }

  init {
    bridge.handle(LOGIN_OPEN, ::opened)
  }

  // Passes uri to the page, where app_login.ts checks that it's the login callback
  fun callbackReceived(uri: Uri) {
    bridge.send(JSONObject().put("type", LOGIN_SIGNED_IN).put("url", uri.toString()))
  }

  private fun opened(message: JSONObject) {
    val path = message.optString("path")
    // Only a path, so the page can't send the Auth Tab off our origin
    if (path.startsWith("/login/")) {
      AuthTabIntent.Builder().build().launch(launcher, Uri.parse(origin + path), APP_LOGIN_SCHEME)
    }
  }
}
