package lat.trails.wire

fun main() {
  println("let PRODUCTION_ORIGIN = \"${PRODUCTION_ORIGIN}\"")
  println("let HEADING_STEP_DEGREES: Double = ${HEADING_STEP_DEGREES}")
  println("let APP_BRIDGE = \"${APP_BRIDGE}\"")
  println("let LOCATION_WATCH = \"${LOCATION_WATCH}\"")
  println("let LOCATION_POSITION = \"${LOCATION_POSITION}\"")
  println("let LOCATION_HEADING = \"${LOCATION_HEADING}\"")
  println("let LOCATION_DENIED = \"${LOCATION_DENIED}\"")
  println("let APP_LOGIN_SCHEME = \"${APP_LOGIN_SCHEME}\"")
  println("let SERVER_PATHS = [${SERVER_PATHS.joinToString { "\"$it\"" }}]")
  println("let RECORDER_HELLO = \"${RECORDER_HELLO}\"")
  println("let RECORDER_START = \"${RECORDER_START}\"")
  println("let RECORDER_STOP = \"${RECORDER_STOP}\"")
  println("let RECORDER_FORGET = \"${RECORDER_FORGET}\"")
  println("let RECORDER_SNAPSHOT = \"${RECORDER_SNAPSHOT}\"")
  println("let RECORDER_FIXES = \"${RECORDER_FIXES}\"")
  println("let RECORDER_DENIED = \"${RECORDER_DENIED}\"")
  println("let LOGIN_OPEN = \"${LOGIN_OPEN}\"")
  println("let LOGIN_SIGNED_IN = \"${LOGIN_SIGNED_IN}\"")
  println("let LOGIN_CANCELLED = \"${LOGIN_CANCELLED}\"")

  println("let FIX_INTERVAL_MS: Int64 = ${FIX_INTERVAL_MS}")
  println("let MAX_ACCURACY_M: Double = ${MAX_ACCURACY_M}")
  println("let FIX_BYTES = ${FIX_BYTES}")
  println("let NO_ELEVATION: Int32 = ${NO_ELEVATION}")
}
