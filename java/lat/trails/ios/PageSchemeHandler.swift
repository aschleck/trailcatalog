import UniformTypeIdentifiers
import WebKit

/**
 * Serves the bundled page at trails-lat://localhost so that it opens offline, passes SERVER_PATHS
 * through to the backend, and fetches /proxy/<host>/<path> from https://<host>, see
 * fetch_proxy.ts. WebKit keeps http and https to itself, so the page can't claim
 * https://trails.lat the way Android's does.
 *
 * Proxied requests go through URLSession's shared cookie storage, which is where the login cookie
 * lives. The page never reads it because it's httpOnly.
 */
final class PageSchemeHandler: NSObject, WKURLSchemeHandler {

  private let backend: URL
  // The bundled index.html and everything under /static
  private let web: URL
  private var running: [ObjectIdentifier: URLSessionTask] = [:]

  init(backend: URL, web: URL) {
    self.backend = backend
    self.web = web
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url else {
      task.didFailWithError(URLError(.badURL))
      return
    }

    let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath ?? ""
    if SERVER_PATHS.contains(where: path.hasPrefix) {
      proxy(task, url: url, to: backend, path: path, site: nil)
    } else if path.hasPrefix(proxyPrefix) {
      // Tile servers allow trails.lat, and never our scheme, as an origin, and ours also checks
      // the referrer.
      let rest = path.dropFirst(proxyPrefix.count)
      guard let slash = rest.firstIndex(of: "/"),
            let server = URL(string: "https://\(rest[..<slash])") else {
        respond(task, url: url, status: 404, headers: [:], body: Data())
        return
      }
      proxy(task, url: url, to: server, path: String(rest[slash...]), site: PRODUCTION_ORIGIN)
    } else if path.hasPrefix("/static/") {
      serve(task, url: url, file: web.appendingPathComponent(String(url.path.dropFirst("/static/".count))))
    } else {
      // The client renders every route itself, so any page gets the same document.
      serve(task, url: url, file: web.appendingPathComponent("index.html"))
    }
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
    if let request = running.removeValue(forKey: ObjectIdentifier(task)) {
      request.cancel()
    }
  }

  private func serve(_ task: WKURLSchemeTask, url: URL, file: URL) {
    // The path comes from the page, so it has to stay inside the bundled directory.
    guard file.standardizedFileURL.path.hasPrefix(web.standardizedFileURL.path),
          let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
      respond(task, url: url, status: 404, headers: [:], body: Data())
      return
    }
    let type =
        UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
            ?? "application/octet-stream"
    respond(task, url: url, status: 200, headers: ["Content-Type": type], body: data)
  }

  private func proxy(
      _ task: WKURLSchemeTask, url: URL, to server: URL, path: String, site: String?) {
    var components = URLComponents(url: server, resolvingAgainstBaseURL: false)!
    components.percentEncodedPath = path
    components.percentEncodedQuery = URLComponents(url: url, resolvingAgainstBaseURL: false)?
        .percentEncodedQuery
    var request = URLRequest(url: components.url!)
    request.httpMethod = task.request.httpMethod
    for (name, value) in task.request.allHTTPHeaderFields ?? [:]
        where !["cookie", "host", "origin", "referer"].contains(name.lowercased()) {
      request.setValue(value, forHTTPHeaderField: name)
    }
    if let site {
      request.setValue(site, forHTTPHeaderField: "Origin")
      request.setValue("\(site)/", forHTTPHeaderField: "Referer")
    }
    request.httpBody = task.request.httpBody ?? task.request.httpBodyStream.map(readAll)

    let id = ObjectIdentifier(task)
    let upstream = URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      DispatchQueue.main.async {
        // WebKit throws if we answer a task it already stopped.
        guard let self, self.running.removeValue(forKey: id) != nil else {
          return
        }
        guard let response = response as? HTTPURLResponse, let data else {
          task.didFailWithError(error ?? URLError(.badServerResponse))
          return
        }
        // URLSession already decoded the body and kept the cookies.
        var headers: [String: String] = [:]
        for case let (name as String, value as String) in response.allHeaderFields
            where !["content-encoding", "content-length", "set-cookie", "transfer-encoding"]
                .contains(name.lowercased()) {
          headers[name] = value
        }
        self.respond(task, url: url, status: response.statusCode, headers: headers, body: data)
      }
    }
    running[id] = upstream
    upstream.resume()
  }

  private func respond(
      _ task: WKURLSchemeTask, url: URL, status: Int, headers: [String: String], body: Data) {
    let response =
        HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
    task.didReceive(response)
    task.didReceive(body)
    task.didFinish()
  }
}

private func readAll(_ stream: InputStream) -> Data {
  var data = Data()
  stream.open()
  defer {
    stream.close()
  }
  var buffer = [UInt8](repeating: 0, count: 64 * 1024)
  while true {
    let read = stream.read(&buffer, maxLength: buffer.count)
    if read <= 0 {
      break
    }
    data.append(buffer, count: read)
  }
  return data
}
