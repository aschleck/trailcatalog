package lat.trails.android

import android.util.Base64
import androidx.activity.ComponentActivity
import lat.trails.wire.RECORDER_DENIED
import lat.trails.wire.RECORDER_FIXES
import lat.trails.wire.RECORDER_FORGET
import lat.trails.wire.RECORDER_HELLO
import lat.trails.wire.RECORDER_SNAPSHOT
import lat.trails.wire.RECORDER_START
import lat.trails.wire.RECORDER_STOP
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lets the page start, stop, and save tracks, and tells it about the
 * track and every fix as they come in. See recorder.ts for the messages.
 */
class RecorderBridge(
    private val activity: ComponentActivity,
    private val location: LocationPermission,
    private val bridge: PageBridge,
) : Recording.Listener {

  init {
    bridge.handle(RECORDER_HELLO) { sendSnapshot() }
    bridge.handle(RECORDER_START) { message ->
      val collectionId = message.getString("collectionId")
      location.request(notifications = true) { granted ->
        if (granted) {
          RecordingService.start(activity, collectionId)
        } else {
          // The answer arrives before onResume makes us live, so send would drop it.
          bridge.send(JSONObject().put("type", RECORDER_DENIED))
        }
      }
    }
    bridge.handle(RECORDER_STOP) { RecordingService.stop(activity) }
    bridge.handle(RECORDER_FORGET) { message -> Recording.clear(activity, message.getString("id")) }
    Recording.setListener(this)
    if (Recording.active(activity) != null && location.isGranted()) {
      RecordingService.resume(activity)
    }
  }

  fun dispose() {
    Recording.clearListener(this)
  }

  override fun tracksChanged() {
    sendSnapshot()
  }

  override fun fixesAdded(fixes: ByteArray, index: Long) {
    send(
        JSONObject()
            .put("type", RECORDER_FIXES)
            .put("fixes", Base64.encodeToString(fixes, Base64.NO_WRAP))
            .put("index", index))
  }

  private fun sendSnapshot() {
    val snapshot = JSONObject().put("type", RECORDER_SNAPSHOT)
    Recording.active(activity)?.let { snapshot.put("active", toJson(it)) }
    snapshot.put("finished", JSONArray(Recording.finished(activity).map(::toJson)))
    send(snapshot)
  }

  private fun toJson(track: TrackInfo): JSONObject =
      JSONObject()
          .put("id", track.id)
          .put("startedMillis", track.startedMillis)
          .put("collectionId", track.collectionId)
          .put(
              "fixes",
              Base64.encodeToString(Recording.fixes(activity, track.id), Base64.NO_WRAP))

  // The WebView is paused while the activity is, and would queue every message for a burst on
  // resume, so we send nothing until it comes back and the page asks for a snapshot.
  private fun send(message: JSONObject) {
    if (RecordingService.live) {
      bridge.send(message)
    }
  }
}
