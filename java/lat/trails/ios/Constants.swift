import Foundation

// The page's origin. WebKit counts localhost as potentially trustworthy, so the page is a secure
// context.
let pageScheme = "trails-lat"
let pageHost = "localhost"
// Where the page sends its https fetches, see PageSchemeHandler
let proxyPrefix = "/proxy/"

/// Returns the server that SERVER_PATHS go to, which a debug build can point at a dev server:
///   xcrun simctl launch booted lat.trails.ios -backend http://localhost:7069
func getBackend() -> URL {
  #if DEBUG
  if let backend = UserDefaults.standard.string(forKey: "backend"), let url = URL(string: backend) {
    return url
  }
  #endif
  return URL(string: PRODUCTION_ORIGIN)!
}
