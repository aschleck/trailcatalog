package lat.trails.android

import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.os.Build
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat
import kotlin.math.abs
import lat.trails.wire.HEADING_STEP_DEGREES
import lat.trails.wire.LOCATION_DENIED
import lat.trails.wire.LOCATION_HEADING
import lat.trails.wire.LOCATION_POSITION
import lat.trails.wire.LOCATION_WATCH
import org.json.JSONObject

private const val POSITION_INTERVAL_MS = 1000L

/** Tells the page where the device is and which way it points, see locator.ts#AppLocation. */
class NativeLocation(
    private val activity: ComponentActivity,
    private val permission: LocationPermission,
    private val bridge: PageBridge,
) : LocationListener, SensorEventListener {

  private val locations = activity.getSystemService(LocationManager::class.java)
  private val sensors = activity.getSystemService(SensorManager::class.java)
  // Fuses the gyroscope and magnetometer, so it turns smoothly and points at magnetic north
  private val rotationSensor: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
  private var wantsPosition = false
  private var wantsHeading = false
  // A paused WebView runs no JavaScript, so we stop listening rather than queue for it.
  private var resumed = false
  private var listeningPosition = false
  private var listeningHeading = false
  // Between magnetic and true north where the newest fix was, in degrees
  private var declination = 0f
  private var sentHeading: Double? = null
  private val rotationMatrix = FloatArray(9)
  private val orientation = FloatArray(3)

  init {
    bridge.handle(LOCATION_WATCH, ::watched)
  }

  fun setResumed(resumed: Boolean) {
    this.resumed = resumed
    apply()
  }

  /** Stops watching for a page that's loading, which asks again for what it wants. */
  fun reset() {
    wantsPosition = false
    wantsHeading = false
    apply()
  }

  private fun watched(message: JSONObject) {
    wantsPosition = message.optBoolean("position")
    wantsHeading = message.optBoolean("heading")
    if (wantsPosition && !permission.isGranted()) {
      permission.request(notifications = false) { granted ->
        if (!granted) {
          wantsPosition = false
          bridge.send(JSONObject().put("type", LOCATION_DENIED))
        }
        apply()
      }
    }
    apply()
  }

  private fun apply() {
    val position = resumed && wantsPosition && permission.isGranted()
    if (position && !listeningPosition) {
      requestPosition()
    } else if (!position && listeningPosition) {
      locations.removeUpdates(this)
    }
    listeningPosition = position

    val heading = resumed && wantsHeading && rotationSensor != null
    if (heading && !listeningHeading) {
      sensors.registerListener(this, rotationSensor, SensorManager.SENSOR_DELAY_UI)
    } else if (!heading && listeningHeading) {
      sensors.unregisterListener(this)
      sentHeading = null
    }
    listeningHeading = heading
  }

  // Fused fixes faster indoors and under trees, and this only places the dot. Recording keeps GPS
  // first, see RecordingService. The request without a LocationRequest gets fused's balanced
  // accuracy, which can be a block off.
  private fun requestPosition() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
        && locations.hasProvider(LocationManager.FUSED_PROVIDER)) {
      val request =
          LocationRequest.Builder(POSITION_INTERVAL_MS)
              .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
              .build()
      locations.requestLocationUpdates(
          LocationManager.FUSED_PROVIDER, request, activity.mainExecutor, this)
    } else {
      locations.requestLocationUpdates(
          LocationManager.GPS_PROVIDER,
          POSITION_INTERVAL_MS,
          /* minDistanceM= */ 0f,
          this,
          Looper.getMainLooper())
    }
  }

  override fun onLocationChanged(location: Location) {
    if (!location.hasAccuracy()) {
      return
    }
    declination =
        GeomagneticField(
                location.latitude.toFloat(),
                location.longitude.toFloat(),
                location.altitude.toFloat(),
                location.time)
            .declination
    bridge.send(
        JSONObject()
            .put("type", LOCATION_POSITION)
            .put("latDegrees", location.latitude)
            .put("lngDegrees", location.longitude)
            .put("accuracyMeters", location.accuracy.toDouble()))
  }

  override fun onSensorChanged(event: SensorEvent) {
    SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
    SensorManager.getOrientation(rotationMatrix, orientation)
    // The azimuth points from the device's top, and the screen draws rotated by its rotation, so
    // the top of the screen points that much further clockwise.
    val screen = 90 * ContextCompat.getDisplayOrDefault(activity).rotation
    val degrees =
        (Math.toDegrees(orientation[0].toDouble()) + screen + declination).mod(360.0)
    val sent = sentHeading
    if (sent != null && abs((degrees - sent + 540).mod(360.0) - 180) < HEADING_STEP_DEGREES) {
      return
    }
    sentHeading = degrees
    bridge.send(JSONObject().put("type", LOCATION_HEADING).put("degrees", degrees))
  }

  override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) {}
}
