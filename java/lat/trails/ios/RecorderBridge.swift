import UIKit

/**
 * Lets the page start, stop, and save tracks, and tells it about the
 * track and every fix as they come in. See recorder.ts for the messages.
 */
final class RecorderBridge: RecordingListener {

  private let bridge: PageBridge
  // A backgrounded WebView runs no JavaScript and would queue every message for a burst on
  // resume, so we send nothing until it comes back and the page asks for a snapshot.
  private var visible = true

  init(bridge: PageBridge) {
    self.bridge = bridge
    bridge.handle(RECORDER_HELLO) { [weak self] _ in
      self?.sendSnapshot()
    }
    bridge.handle(RECORDER_START) { [weak self] message in
      guard let collectionId = message["collectionId"] as? String else {
        return
      }
      DeviceLocation.shared.requestPermission { granted in
        if granted {
          DeviceLocation.shared.start(collectionId: collectionId)
        } else {
          self?.send(["type": RECORDER_DENIED])
        }
      }
    }
    bridge.handle(RECORDER_STOP) { _ in
      DeviceLocation.shared.stop()
    }
    bridge.handle(RECORDER_FORGET) { message in
      if let id = message["id"] as? String {
        Recording.clear(id: id)
      }
    }
    Recording.listener = self
    if Recording.active() != nil && DeviceLocation.shared.isAllowed {
      DeviceLocation.shared.start(collectionId: nil)
    }
  }

  func setVisible(_ visible: Bool) {
    self.visible = visible
  }

  func tracksChanged() {
    sendSnapshot()
  }

  func fixesAdded(_ fixes: Data, index: Int) {
    send(["type": RECORDER_FIXES, "fixes": fixes.base64EncodedString(), "index": index])
  }

  private func sendSnapshot() {
    var snapshot: [String: Any] = [
      "type": RECORDER_SNAPSHOT,
      "finished": Recording.finished().map(getTrackJson),
    ]
    if let active = Recording.active() {
      snapshot["active"] = getTrackJson(active)
    }
    send(snapshot)
  }

  private func getTrackJson(_ track: TrackInfo) -> [String: Any] {
    [
      "id": track.id,
      "startedMillis": track.startedMillis,
      "collectionId": track.collectionId,
      "fixes": Recording.fixes(id: track.id).base64EncodedString(),
    ]
  }

  private func send(_ message: [String: Any]) {
    if visible {
      bridge.send(message)
    }
  }
}
