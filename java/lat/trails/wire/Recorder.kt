package lat.trails.wire

// How often the apps keep a fix while recording
const val FIX_INTERVAL_MS = 5_000L
// The apps drop fixes whose horizontal accuracy is worse than this
const val MAX_ACCURACY_M = 50.0

// The apps record fixes to a file as big endian lat_e7,lng_e7,elevation_cm,time_seconds in
// int,int,int,long, and send it to the page in snapshots, see TrackFixes#decode.
const val FIX_BYTES = 3 * Int.SIZE_BYTES + Long.SIZE_BYTES
// The elevation_cm of a fix without an elevation
const val NO_ELEVATION = Int.MIN_VALUE

// The type of each recorder message on APP_BRIDGE, see recorder.ts for the rest of each message.
// The page sends these.
const val RECORDER_HELLO = "recorder.hello"
const val RECORDER_START = "recorder.start"
const val RECORDER_STOP = "recorder.stop"
const val RECORDER_FORGET = "recorder.forget"
// The apps send these.
const val RECORDER_SNAPSHOT = "recorder.snapshot"
const val RECORDER_FIXES = "recorder.fixes"
const val RECORDER_DENIED = "recorder.denied"
