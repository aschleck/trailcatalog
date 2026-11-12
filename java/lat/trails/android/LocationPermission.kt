package lat.trails.android

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

/** Asks for precise location, which both recording and NativeLocation need. */
class LocationPermission(private val activity: ComponentActivity) {

  private val waiting = mutableListOf<(Boolean) -> Unit>()

  private val launcher =
      activity.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val granted = isGranted()
        val callbacks = waiting.toList()
        waiting.clear()
        callbacks.forEach { it(granted) }
      }

  // Coarse alone would put us a kilometer away.
  fun isGranted(): Boolean =
      activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
          PackageManager.PERMISSION_GRANTED

  /** Asks unless we already have it, along with notifications when the caller shows some. */
  fun request(notifications: Boolean, then: (Boolean) -> Unit) {
    if (isGranted()) {
      then(true)
      return
    }

    waiting.add(then)
    if (waiting.size > 1) {
      return
    }
    val asks =
        mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
    if (notifications && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      asks.add(Manifest.permission.POST_NOTIFICATIONS)
    }
    launcher.launch(asks.toTypedArray())
  }
}
