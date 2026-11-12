package lat.trails.wire

// RFC 8252 asks native apps for a scheme made from a domain they own, reversed.
// https://www.rfc-editor.org/rfc/rfc8252#section-7.1
const val APP_LOGIN_SCHEME = "lat.trails"
const val APP_LOGIN_CALLBACK = "$APP_LOGIN_SCHEME:/signed-in"

// The type of each login message on APP_BRIDGE, see app_login.ts for the rest of each message.
// The page sends this.
const val LOGIN_OPEN = "login.open"
// The apps send these.
const val LOGIN_SIGNED_IN = "login.signedIn"
const val LOGIN_CANCELLED = "login.cancelled"
