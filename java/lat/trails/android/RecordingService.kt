package lat.trails.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.location.altitude.AltitudeConverter
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import androidx.core.app.ServiceCompat
import java.io.IOException
import kotlin.math.roundToInt
import lat.trails.wire.FIX_INTERVAL_MS
import lat.trails.wire.MAX_ACCURACY_M

private const val ACTION_STOP = "lat.trails.android.STOP_RECORDING"
private const val EXTRA_COLLECTION = "lat.trails.android.COLLECTION"
private const val CHANNEL = "recording"
private const val NOTIFICATION = 1
private const val BATCH_MS = 5 * 60 * 1000L
// GPS can miss a single fix without fused ones mixing in, but a longer silence gets filled.
private const val FUSED_GAP_MS = 2 * FIX_INTERVAL_MS

// A fix from either provider waiting until we know whether GPS covered its time
private class Candidate(val location: Location, val gps: Boolean)

/**
 * Records GPS fixes into Recording while the page and its screen are off. Where GPS goes quiet or
 * inaccurate, fixes from the fused provider fill in.
 */
class RecordingService : Service(), LocationListener {

  companion object {
    // Whether somebody is looking at the page, which wants each fix as it comes in. Main thread
    // only, like running.
    var live = false
      private set
    private var running: RecordingService? = null

    /** Starts a track that goes into the collection, unless one is already recording. */
    fun start(context: Context, collectionId: String) {
      context.startForegroundService(
          Intent(context, RecordingService::class.java)
              .putExtra(EXTRA_COLLECTION, collectionId))
    }

    /** Resumes the track the process died while recording. */
    fun resume(context: Context) {
      context.startForegroundService(Intent(context, RecordingService::class.java))
    }

    fun stop(context: Context) {
      context.startService(Intent(context, RecordingService::class.java).setAction(ACTION_STOP))
    }

    /** Delivers fixes as they come while live, and lets the GPS batch them while not. */
    fun setLive(live: Boolean) {
      if (this.live != live) {
        this.live = live
        running?.takeIf { it.listening }?.requestUpdates()
      }
    }
  }

  private lateinit var thread: HandlerThread
  private lateinit var handler: Handler
  private var altitudes: AltitudeConverter? = null
  private var listening = false
  // Null on phones without a fused provider, which record GPS alone
  private var fused: LocationListener? = null
  // How long either provider may hold a fix before delivering it, which is how long we wait to hear
  // from a provider before trusting that it had nothing
  @Volatile private var maxDelayMillis = 0L

  // Everything below is only touched on thread.
  // Oldest first
  private val pending = ArrayList<Candidate>()
  // The newest fix each provider delivered, accurate or not, since nothing older can still arrive
  private var gpsDeliveredMillis = 0L
  private var fusedDeliveredMillis = 0L
  private var lastGpsMillis = 0L
  private var committedMillis = 0L
  private val settleLater = Runnable { settle() }

  override fun onCreate() {
    super.onCreate()
    // AltitudeConverter reads its geoid model from disk, which it refuses to do on the main thread.
    thread = HandlerThread("recording")
    thread.start()
    handler = Handler(thread.looper)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      altitudes = AltitudeConverter()
    }
    running = this
  }

  override fun onBind(intent: Intent?): IBinder? = null

  // We don't ask to be restarted, because Android 14 won't let a restarted service hold location
  // from the background. The activity resumes a track the next time it opens.
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      finish()
      return START_NOT_STICKY
    }

    intent?.getStringExtra(EXTRA_COLLECTION)?.let { Recording.begin(this, it) }
    ServiceCompat.startForeground(
        this, NOTIFICATION, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    if (!listening) {
      requestUpdates()
    }
    return START_NOT_STICKY
  }

  // Batching lets the CPU sleep between deliveries while the GPS keeps fixing. Requesting again
  // with the same listener replaces the request, and going live flushes the batch so the page
  // sees the track as it is.
  private fun requestUpdates() {
    val manager = getSystemService(LocationManager::class.java)
    listening = true
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      maxDelayMillis = if (live) 0 else BATCH_MS
      val request =
          LocationRequest.Builder(FIX_INTERVAL_MS)
              .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
              .setMaxUpdateDelayMillis(maxDelayMillis)
              .build()
      manager.requestLocationUpdates(
          LocationManager.GPS_PROVIDER, request, { handler.post(it) }, this)
      if (manager.hasProvider(LocationManager.FUSED_PROVIDER)) {
        val listener = fused ?: FusedListener().also { fused = it }
        manager.requestLocationUpdates(
            LocationManager.FUSED_PROVIDER, request, { handler.post(it) }, listener)
      }
      if (live) {
        manager.requestFlush(LocationManager.GPS_PROVIDER, this, /* requestCode= */ 0)
        fused?.let {
          manager.requestFlush(LocationManager.FUSED_PROVIDER, it, /* requestCode= */ 0)
        }
      }
    } else {
      manager.requestLocationUpdates(
          LocationManager.GPS_PROVIDER,
          FIX_INTERVAL_MS,
          /* minDistanceM= */ 0f,
          this,
          thread.looper)
    }
  }

  private inner class FusedListener : LocationListener {
    override fun onLocationChanged(location: Location) {
      onLocationChanged(listOf(location))
    }

    override fun onLocationChanged(locations: List<Location>) {
      received(locations, gps = false)
    }
  }

  override fun onLocationChanged(location: Location) {
    onLocationChanged(listOf(location))
  }

  override fun onLocationChanged(locations: List<Location>) {
    received(locations, gps = true)
  }

  private fun received(locations: List<Location>, gps: Boolean) {
    val newest = locations.maxOf { it.time }
    if (gps) {
      gpsDeliveredMillis = maxOf(gpsDeliveredMillis, newest)
    } else {
      fusedDeliveredMillis = maxOf(fusedDeliveredMillis, newest)
    }
    for (location in locations) {
      // A fix older than what we wrote would land out of order, and its time was already settled.
      if (location.time > committedMillis
          && location.hasAccuracy()
          && location.accuracy <= MAX_ACCURACY_M) {
        pending.add(Candidate(location, gps))
      }
    }
    pending.sortBy { it.location.time }
    settle()
  }

  // Writes the fixes whose time both providers have delivered past, or that waited longer than
  // either may hold one. Each provider batches on its own, so GPS fixes wait for fused ones too or
  // else a fused batch landing second would find its gaps already written over.
  private fun settle(horizonMillis: Long = getSettledMillis()) {
    handler.removeCallbacks(settleLater)
    val count = pending.indexOfFirst { it.location.time > horizonMillis }.let {
      if (it < 0) pending.size else it
    }
    val ready = pending.subList(0, count).toList()
    pending.subList(0, count).clear()

    val gpsTimes = ready.filter { it.gps }.map { it.location.time }
    var nextGps = 0
    val kept = ArrayList<Location>()
    for (candidate in ready) {
      val time = candidate.location.time
      if (candidate.gps) {
        kept.add(candidate.location)
        lastGpsMillis = time
        nextGps += 1
      } else if (time - lastGpsMillis > FUSED_GAP_MS
          && (gpsTimes.getOrNull(nextGps) ?: Long.MAX_VALUE) - time > FUSED_GAP_MS) {
        kept.add(candidate.location)
      }
    }
    ready.lastOrNull()?.let { committedMillis = it.location.time }
    if (kept.isNotEmpty()) {
      Recording.append(
          this,
          kept.map {
            Fix(
                latE7 = (it.latitude * 1e7).roundToInt(),
                lngE7 = (it.longitude * 1e7).roundToInt(),
                elevationCm = mslAltitudeCm(it),
                timeSeconds = it.time / 1000,
            )
          })
    }

    pending.firstOrNull()?.let {
      val waitMillis = it.location.time + maxDelayMillis + FUSED_GAP_MS - System.currentTimeMillis()
      handler.postDelayed(settleLater, waitMillis.coerceAtLeast(0))
    }
  }

  // GPS can't be ahead of itself, but a provider that went silent can't hold us back longer than it
  // may delay a fix.
  private fun getSettledMillis(): Long {
    val delivered =
        if (fused == null) gpsDeliveredMillis else minOf(gpsDeliveredMillis, fusedDeliveredMillis)
    return maxOf(delivered, System.currentTimeMillis() - maxDelayMillis - FUSED_GAP_MS)
  }

  // GPS altitude is above the WGS84 ellipsoid, which is tens of meters off sea level in most
  // places, so we only keep altitudes we could convert.
  private fun mslAltitudeCm(location: Location): Int? {
    val converter = altitudes ?: return null
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || !location.hasAltitude()) {
      return null
    }
    try {
      converter.addMslAltitudeToLocation(this, location)
    } catch (e: IOException) {
      return null
    }
    return (location.mslAltitudeMeters * 100).roundToInt()
  }

  private fun finish() {
    if (listening) {
      removeUpdates()
      listening = false
    }
    // The fixes still waiting on the other provider go in before the track closes.
    handler.post {
      settle(Long.MAX_VALUE)
      Recording.finish(this)
    }
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    running = null
    if (listening) {
      removeUpdates()
    }
    thread.quitSafely()
    super.onDestroy()
  }

  private fun removeUpdates() {
    val manager = getSystemService(LocationManager::class.java)
    manager.removeUpdates(this)
    fused?.let { manager.removeUpdates(it) }
  }

  private fun notification(): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Recording", NotificationManager.IMPORTANCE_LOW))
    val open =
        PendingIntent.getActivity(
            this,
            /* requestCode= */ 0,
            Intent(this, MainActivity::class.java)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE)
    val stop =
        PendingIntent.getService(
            this,
            /* requestCode= */ 0,
            Intent(this, RecordingService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE)
    return Notification.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.ic_recording)
        .setContentTitle("Recording")
        .setWhen(Recording.active(this)?.startedMillis ?: System.currentTimeMillis())
        .setUsesChronometer(true)
        .setOngoing(true)
        .setContentIntent(open)
        .addAction(Notification.Action.Builder(null, "Stop", stop).build())
        .build()
  }
}
