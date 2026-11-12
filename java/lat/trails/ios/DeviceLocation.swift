import CoreLocation
import UIKit

/**
 * Owns the app's one CLLocationManager, which records tracks into Recording and tells the page
 * where the device is and which way it points, see locator.ts#AppLocation.
 *
 * Starting to record in the foreground with allowsBackgroundLocationUpdates keeps the app running
 * behind the blue location pill, which needs only When In Use permission. iOS has no batching like
 * Android's setMaxUpdateDelayMillis since it deprecated deferred updates, so we keep every fifth
 * second's fix and let the rest go.
 */
final class DeviceLocation: NSObject, CLLocationManagerDelegate {

  static let shared = DeviceLocation()

  private static let fixIntervalSeconds = TimeInterval(FIX_INTERVAL_MS) / 1000

  private let manager = CLLocationManager()
  private weak var bridge: PageBridge?
  private var session: CLBackgroundActivitySession?
  private var permissionWaiters: [(Bool) -> Void] = []
  private var recording = false
  private var lastFix: Date?
  private var pagePosition = false
  private var pageHeading = false
  // A backgrounded WebView runs no JavaScript and would queue every message for a burst on resume,
  // so we neither watch for the page nor send to it until it comes back.
  private var visible = true

  private override init() {
    super.init()
    manager.delegate = self
    manager.activityType = .fitness
    manager.desiredAccuracy = kCLLocationAccuracyBest
    manager.distanceFilter = kCLDistanceFilterNone
    manager.headingFilter = HEADING_STEP_DEGREES
    manager.pausesLocationUpdatesAutomatically = false
  }

  var isAllowed: Bool {
    isPreciseLocationAllowed(manager)
  }

  /** Watches for the page's LOCATION_WATCH and sends it positions and headings. */
  func attach(_ bridge: PageBridge) {
    self.bridge = bridge
    bridge.handle(LOCATION_WATCH) { [weak self] message in
      self?.watched(message)
    }
  }

  /** Asks for When In Use location unless we have it. Approximate location is a refusal. */
  func requestPermission(_ then: @escaping (Bool) -> Void) {
    switch manager.authorizationStatus {
    case .notDetermined:
      permissionWaiters.append(then)
      manager.requestWhenInUseAuthorization()
    default:
      then(isAllowed)
    }
  }

  /**
   * Starts a track that goes into the collection, or resumes the one the process died while
   * recording when collectionId is nil.
   */
  func start(collectionId: String?) {
    if let collectionId {
      Recording.begin(collectionId: collectionId)
    }
    recording = true
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = true
    session = session ?? CLBackgroundActivitySession()
    apply()
  }

  func stop() {
    recording = false
    manager.allowsBackgroundLocationUpdates = false
    session?.invalidate()
    session = nil
    lastFix = nil
    Recording.finish()
    apply()
  }

  func setVisible(_ visible: Bool) {
    self.visible = visible
    apply()
  }

  /** Stops watching for a page that's loading, which asks again for what it wants. */
  func resetPage() {
    pagePosition = false
    pageHeading = false
    apply()
  }

  private func watched(_ message: [String: Any]) {
    pagePosition = message["position"] as? Bool ?? false
    pageHeading = message["heading"] as? Bool ?? false
    if pagePosition {
      requestPermission { [weak self] _ in
        self?.apply()
      }
    } else {
      apply()
    }
  }

  private func apply() {
    if visible && pagePosition && !isAllowed && manager.authorizationStatus != .notDetermined {
      pagePosition = false
      bridge?.send(["type": LOCATION_DENIED])
    }
    if isAllowed && (recording || (pagePosition && visible)) {
      manager.startUpdatingLocation()
    } else {
      manager.stopUpdatingLocation()
    }
    if pageHeading && visible && CLLocationManager.headingAvailable() {
      manager.startUpdatingHeading()
    } else {
      manager.stopUpdatingHeading()
    }
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if manager.authorizationStatus == .notDetermined {
      return
    }
    let waiters = permissionWaiters
    permissionWaiters = []
    waiters.forEach { $0(isAllowed) }
    apply()
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    // A negative accuracy means the coordinate is invalid.
    let valid = locations.filter { $0.horizontalAccuracy >= 0 }
    if recording {
      record(valid)
    }
    if visible && pagePosition, let location = valid.last {
      bridge?.send([
        "type": LOCATION_POSITION,
        "latDegrees": location.coordinate.latitude,
        "lngDegrees": location.coordinate.longitude,
        "accuracyMeters": location.horizontalAccuracy,
      ])
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateHeading heading: CLHeading) {
    if heading.headingAccuracy < 0 {
      return
    }
    let degrees = heading.trueHeading >= 0 ? heading.trueHeading : heading.magneticHeading
    let orientation = bridge?.webView?.window?.windowScene?.interfaceOrientation
    let screen = getScreenRotationDegrees(orientation)
    bridge?.send([
      "type": LOCATION_HEADING,
      "degrees": (degrees + screen).truncatingRemainder(dividingBy: 360),
    ])
  }

  private func record(_ locations: [CLLocation]) {
    var fixes: [Fix] = []
    for location in locations where location.horizontalAccuracy <= MAX_ACCURACY_M {
      if let lastFix, location.timestamp.timeIntervalSince(lastFix) < Self.fixIntervalSeconds {
        continue
      }
      lastFix = location.timestamp
      fixes.append(Fix(
          latE7: Int32((location.coordinate.latitude * 1e7).rounded()),
          lngE7: Int32((location.coordinate.longitude * 1e7).rounded()),
          // CLLocation's altitude is above sea level, unlike Android's.
          elevationCm: location.verticalAccuracy >= 0
              ? Int32((location.altitude * 100).rounded())
              : nil,
          timeSeconds: Int64(location.timestamp.timeIntervalSince1970)))
    }
    if !fixes.isEmpty {
      Recording.append(fixes)
    }
  }
}

// CoreLocation measures from the top of the device held upright, and the top of a landscape screen
// is a side of the device. Landscape right puts the home side on the right, so the screen's top is
// the device's right side.
private func getScreenRotationDegrees(_ orientation: UIInterfaceOrientation?) -> Double {
  switch orientation {
  case .landscapeRight:
    return 90
  case .portraitUpsideDown:
    return 180
  case .landscapeLeft:
    return 270
  default:
    return 0
  }
}

// Approximate location is a refusal, the same as on Android, because it can be kilometers off.
private func isPreciseLocationAllowed(_ manager: CLLocationManager) -> Bool {
  let status = manager.authorizationStatus
  return (status == .authorizedWhenInUse || status == .authorizedAlways)
      && manager.accuracyAuthorization == .fullAccuracy
}
