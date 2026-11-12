import UIKit
import WebKit

/** Holds the WebView that the whole app lives in. */
final class PageViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {

  private let backend = getBackend()
  private var webView: WKWebView!
  private var recorder: RecorderBridge!
  private var login: LoginBridge!

  override func loadView() {
    let configuration = WKWebViewConfiguration()
    let web = Bundle.main.resourceURL!.appendingPathComponent("app_page")
    configuration.setURLSchemeHandler(
        PageSchemeHandler(backend: backend, web: web), forURLScheme: pageScheme)
    let bridge = PageBridge(controller: configuration.userContentController)

    webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    webView.uiDelegate = self
    // The page draws under the bars and pads itself by env(safe-area-inset-*).
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.scrollView.bounces = false
    #if DEBUG
    webView.isInspectable = true
    #endif
    bridge.webView = webView
    recorder = RecorderBridge(bridge: bridge)
    login = LoginBridge(bridge: bridge, backend: backend)
    DeviceLocation.shared.attach(bridge)
    view = webView

    let center = NotificationCenter.default
    center.addObserver(
        forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) {
          [weak self] _ in
          self?.recorder.setVisible(false)
          DeviceLocation.shared.setVisible(false)
        }
    center.addObserver(
        forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) {
          [weak self] _ in
          self?.recorder.setVisible(true)
          DeviceLocation.shared.setVisible(true)
        }

    webView.load(URLRequest(url: URL(string: "\(pageScheme)://\(pageHost)/")!))
  }

  // The page only comes in light.
  override var preferredStatusBarStyle: UIStatusBarStyle {
    .darkContent
  }

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    DeviceLocation.shared.resetPage()
  }

  // Links off the page open in Safari.
  func webView(
      _ webView: WKWebView,
      decidePolicyFor navigationAction: WKNavigationAction,
      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.cancel)
      return
    }
    if (url.scheme == pageScheme && url.host == pageHost) || url.scheme == "about" {
      decisionHandler(.allow)
    } else {
      UIApplication.shared.open(url)
      decisionHandler(.cancel)
    }
  }

  // window.open goes to Safari too.
  func webView(
      _ webView: WKWebView,
      createWebViewWith configuration: WKWebViewConfiguration,
      for navigationAction: WKNavigationAction,
      windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = navigationAction.request.url {
      UIApplication.shared.open(getSafariUrl(url))
    }
    return nil
  }

  // Safari can't open our scheme, so a link on the page goes to the same path on the backend.
  private func getSafariUrl(_ url: URL) -> URL {
    guard url.scheme == pageScheme && url.host == pageHost,
          var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
      return url
    }
    components.scheme = backend.scheme
    components.host = backend.host
    components.port = backend.port
    return components.url ?? url
  }
}
