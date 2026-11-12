import Foundation

/** Where a fix was, with its elevation above sea level when the phone could tell. */
struct Fix {
  let latE7: Int32
  let lngE7: Int32
  let elevationCm: Int32?
  let timeSeconds: Int64
}

/** A track's identity and the collection it goes into. */
struct TrackInfo {
  let id: String
  let startedMillis: Int64
  let collectionId: String
}

protocol RecordingListener: AnyObject {
  func tracksChanged()
  // fixes is what append wrote to the fixes file, and index is where its first fix sits in the
  // track
  func fixesAdded(_ fixes: Data, index: Int)
}

/**
 * Holds the track being recorded and the finished ones until the page says each saved. Everything
 * lives in files so that a track outlives the process and the page. Main thread only.
 */
enum Recording {

  // started_millis
  private static let meta = "meta"
  // Present while recording, so a track the process died during resumes instead of finishing
  private static let activeMarker = "active"
  // The id of the collection the track goes into
  private static let collection = "collection"
  // See FIX_BYTES for the layout
  private static let fixesFile = "fixes"

  static weak var listener: RecordingListener?
  // Read from disk once, because append needs it for every fix
  private static var activeId: String?
  private static var activeLoaded = false

  /** Returns the track being recorded, if any. */
  static func active() -> TrackInfo? {
    getActiveId().map { info(root.appendingPathComponent($0)) }
  }

  /** Returns the finished tracks the page hasn't saved, oldest first. */
  static func finished() -> [TrackInfo] {
    tracks()
        .filter { !exists($0.appendingPathComponent(activeMarker)) }
        .map(info)
        .sorted { $0.startedMillis < $1.startedMillis }
  }

  /** Returns the track's fixes file as written, see TrackFixes#decode. */
  static func fixes(id: String) -> Data {
    (try? Data(contentsOf: root.appendingPathComponent(id).appendingPathComponent(fixesFile)))
        ?? Data()
  }

  /** Starts a track that goes into the collection, unless one is already recording. */
  static func begin(collectionId: String) {
    if active() != nil {
      return
    }
    let id = UUID().uuidString.lowercased()
    let directory = root.appendingPathComponent(id)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let started = Int64(Date().timeIntervalSince1970 * 1000)
    try? String(started).write(
        to: directory.appendingPathComponent(meta), atomically: true, encoding: .utf8)
    try? collectionId.write(
        to: directory.appendingPathComponent(collection), atomically: true, encoding: .utf8)
    FileManager.default.createFile(
        atPath: directory.appendingPathComponent(activeMarker).path, contents: nil)
    activeId = id
    notifyTracks()
  }

  /** Appends fixes in one write. */
  static func append(_ fixes: [Fix]) {
    guard let id = getActiveId() else {
      return
    }
    let file = root.appendingPathComponent(id).appendingPathComponent(fixesFile)
    if !exists(file) {
      FileManager.default.createFile(atPath: file.path, contents: nil)
    }
    guard let handle = try? FileHandle(forUpdating: file) else {
      return
    }
    defer {
      try? handle.close()
    }
    // A write cut short by the process dying leaves a partial record, which would misalign
    // everything after it.
    let length = (try? handle.seekToEnd()) ?? 0
    let whole = length - length % UInt64(FIX_BYTES)
    if whole != length {
      try? handle.truncate(atOffset: whole)
    }
    var data = Data()
    for fix in fixes {
      appendBigEndian(&data, fix.latE7)
      appendBigEndian(&data, fix.lngE7)
      appendBigEndian(&data, fix.elevationCm ?? NO_ELEVATION)
      appendBigEndian(&data, fix.timeSeconds)
    }
    try? handle.write(contentsOf: data)

    let first = Int(whole) / FIX_BYTES
    listener?.fixesAdded(data, index: first)
  }

  static func finish() {
    guard let id = getActiveId() else {
      return
    }
    try? FileManager.default.removeItem(
        at: root.appendingPathComponent(id).appendingPathComponent(activeMarker))
    activeId = nil
    notifyTracks()
  }

  /** Forgets a finished track. The page asks for this and already knows, so it notifies nobody. */
  static func clear(id: String) {
    // The id comes from the page, so it has to name a finished track and nothing else.
    guard finished().contains(where: { $0.id == id }) else {
      return
    }
    try? FileManager.default.removeItem(at: root.appendingPathComponent(id))
  }

  private static var root: URL {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("tracks")
  }

  private static func getActiveId() -> String? {
    if !activeLoaded {
      activeId =
          tracks().first { exists($0.appendingPathComponent(activeMarker)) }?.lastPathComponent
      activeLoaded = true
    }
    return activeId
  }

  // The collection is written last, so a directory without it never finished beginning.
  private static func tracks() -> [URL] {
    let contents =
        (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil))
            ?? []
    return contents.filter { exists($0.appendingPathComponent(collection)) }
  }

  private static func info(_ directory: URL) -> TrackInfo {
    let started =
        (try? String(contentsOf: directory.appendingPathComponent(meta), encoding: .utf8))
            .flatMap { Int64($0) } ?? 0
    let collectionId =
        (try? String(contentsOf: directory.appendingPathComponent(collection), encoding: .utf8))
            ?? ""
    return TrackInfo(
        id: directory.lastPathComponent, startedMillis: started, collectionId: collectionId)
  }

  private static func notifyTracks() {
    listener?.tracksChanged()
  }
}

private func exists(_ url: URL) -> Bool {
  FileManager.default.fileExists(atPath: url.path)
}

private func appendBigEndian<T: FixedWidthInteger>(_ data: inout Data, _ value: T) {
  withUnsafeBytes(of: value.bigEndian) { data.append(contentsOf: $0) }
}

