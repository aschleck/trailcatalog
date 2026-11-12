package lat.trails.wire

// The production site, which the apps load from unless a debug build points them elsewhere
const val PRODUCTION_HOST = "trails.lat"
const val PRODUCTION_ORIGIN = "https://$PRODUCTION_HOST"

// The paths the server answers itself, which the apps pass through rather than answering with the
// bundled page
val SERVER_PATHS = listOf("/.well-known/", "/api/", "/login", "/logout", "/privacy")

// The page redraws the location's heading only once it turns this far, so the apps report no finer.
const val HEADING_STEP_DEGREES = 2.0

// The window property each app puts its bridge at, see app_host.ts#Bridge. Every message on it has
// a type, prefixed by the feature that handles it.
const val APP_BRIDGE = "trails_lat_app"

// The type of each location message, see locator.ts#AppLocation for the rest of each message.
// The page sends this.
const val LOCATION_WATCH = "location.watch"
// The apps send these.
const val LOCATION_POSITION = "location.position"
const val LOCATION_HEADING = "location.heading"
const val LOCATION_DENIED = "location.denied"
