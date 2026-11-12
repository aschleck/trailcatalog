package lat.trails.android

import android.content.Context
import android.os.Handler
import android.os.Looper
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID
import lat.trails.wire.FIX_BYTES
import lat.trails.wire.NO_ELEVATION

/** Where a fix was, with its elevation above sea level when the phone could tell. */
data class Fix(val latE7: Int, val lngE7: Int, val elevationCm: Int?, val timeSeconds: Long)

/** A track's identity and the collection it goes into. */
data class TrackInfo(val id: String, val startedMillis: Long, val collectionId: String)

/**
 * Holds the track being recorded and the finished ones until the page says each saved. Everything
 * lives in files so that a track outlives the process and the page.
 */
object Recording {

  // started_millis
  private const val META = "meta"
  // Present while recording, so a track the process died during resumes instead of finishing
  private const val ACTIVE = "active"
  // The id of the collection the track goes into
  private const val COLLECTION = "collection"
  // See FIX_BYTES for the layout
  private const val FIXES = "fixes"

  interface Listener {
    fun tracksChanged()
    // fixes is what append wrote to the fixes file, and index is where its first fix sits in the
    // track
    fun fixesAdded(fixes: ByteArray, index: Long)
  }

  private val main = Handler(Looper.getMainLooper())
  private var listener: Listener? = null
  // Read from disk once, because append needs it for every fix
  private var activeId: String? = null
  private var activeLoaded = false

  fun setListener(listener: Listener) {
    synchronized(this) { this.listener = listener }
  }

  // An old activity's onDestroy can run after the new one's onCreate, so it only clears its own.
  fun clearListener(listener: Listener) {
    synchronized(this) {
      if (this.listener === listener) {
        this.listener = null
      }
    }
  }

  /** Returns the track being recorded, if any. */
  @Synchronized
  fun active(context: Context): TrackInfo? =
      activeId(context)?.let { info(File(root(context), it)) }

  /** Returns the finished tracks the page hasn't saved, oldest first. */
  @Synchronized
  fun finished(context: Context): List<TrackInfo> =
      tracks(context)
          .filter { !File(it, ACTIVE).exists() }
          .map(::info)
          .sortedBy { it.startedMillis }

  /** Returns the track's fixes file as written, see TrackFixes#decode. */
  @Synchronized
  fun fixes(context: Context, id: String): ByteArray {
    val file = File(File(root(context), id), FIXES)
    return if (file.exists()) file.readBytes() else ByteArray(0)
  }

  /** Starts a track that goes into the collection, unless one is already recording. */
  fun begin(context: Context, collectionId: String) {
    synchronized(this) {
      if (active(context) != null) {
        return
      }
      val id = UUID.randomUUID().toString()
      val dir = File(root(context), id)
      dir.mkdirs()
      File(dir, META).writeText(System.currentTimeMillis().toString())
      File(dir, COLLECTION).writeText(collectionId)
      File(dir, ACTIVE).createNewFile()
      activeId = id
    }
    notifyTracks()
  }

  /** Appends fixes in one write, since they arrive batched while nobody watches. */
  fun append(context: Context, fixes: List<Fix>) {
    val buffer = ByteArrayOutputStream(fixes.size * FIX_BYTES)
    DataOutputStream(buffer).use {
      for (fix in fixes) {
        it.writeInt(fix.latE7)
        it.writeInt(fix.lngE7)
        it.writeInt(fix.elevationCm ?: NO_ELEVATION)
        it.writeLong(fix.timeSeconds)
      }
    }
    val bytes = buffer.toByteArray()
    val first =
        synchronized(this) {
          val id = activeId(context) ?: return
          val file = File(File(root(context), id), FIXES)
          // A write cut short by the process dying leaves a partial record, which would misalign
          // everything after it.
          val whole = file.length() - file.length() % FIX_BYTES
          if (whole != file.length()) {
            RandomAccessFile(file, "rw").use { it.setLength(whole) }
          }
          FileOutputStream(file, /* append= */ true).use { it.write(bytes) }
          whole / FIX_BYTES
        }
    val current = synchronized(this) { listener }
    main.post { current?.fixesAdded(bytes, first) }
  }

  fun finish(context: Context) {
    synchronized(this) {
      val id = activeId(context) ?: return
      File(File(root(context), id), ACTIVE).delete()
      activeId = null
    }
    notifyTracks()
  }

  /** Forgets a finished track. The page asks for this and already knows, so it notifies nobody. */
  fun clear(context: Context, id: String) {
    synchronized(this) {
      // The id comes from the page, so it has to name a finished track and nothing else.
      if (finished(context).any { it.id == id }) {
        File(root(context), id).deleteRecursively()
      }
    }
  }

  private fun activeId(context: Context): String? {
    if (!activeLoaded) {
      activeId = tracks(context).firstOrNull { File(it, ACTIVE).exists() }?.name
      activeLoaded = true
    }
    return activeId
  }

  private fun notifyTracks() {
    val current = synchronized(this) { listener }
    main.post { current?.tracksChanged() }
  }

  // COLLECTION is written last, so a directory without it never finished beginning.
  private fun tracks(context: Context): List<File> =
      root(context).listFiles()?.filter { File(it, COLLECTION).exists() } ?: listOf()

  private fun info(dir: File): TrackInfo =
      TrackInfo(
          id = dir.name,
          startedMillis = File(dir, META).readText().toLong(),
          collectionId = File(dir, COLLECTION).readText(),
      )

  private fun root(context: Context) = File(context.filesDir, "tracks")
}
