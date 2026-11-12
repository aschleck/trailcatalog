import WebKit

/**
 * The channel the page sees at APP_BRIDGE, shaped like what Android's
 * WebViewCompat.addWebMessageListener puts there, so that the page talks to both apps the same
 * way. See app_host.ts#Bridge.
 */
final class PageBridge: NSObject, WKScriptMessageHandler {

  weak var webView: WKWebView?
  private var handlers: [String: ([String: Any]) -> Void] = [:]

  init(controller: WKUserContentController) {
    super.init()
    let quoted = quoteForJavaScript(APP_BRIDGE)
    let source = """
        (() => {
          const listeners = new Set();
          window[\(quoted)] = {
            proxyPrefix: \(quoteForJavaScript(proxyPrefix)),
            postMessage: message => {
              window.webkit.messageHandlers[\(quoted)].postMessage(message);
            },
            addEventListener: (type, listener) => {
              if (type === 'message') {
                listeners.add(listener);
              }
            },
            removeEventListener: (type, listener) => {
              listeners.delete(listener);
            },
            deliver: data => {
              for (const listener of [...listeners]) {
                listener({data});
              }
            },
          };
        })();
        """
    controller.addUserScript(
        WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    controller.add(self, name: APP_BRIDGE)
  }

  /** Calls handler with every message of the type. */
  func handle(_ type: String, _ handler: @escaping ([String: Any]) -> Void) {
    handlers[type] = handler
  }

  func userContentController(
      _ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame,
          let body = message.body as? String,
          let data = body.data(using: .utf8),
          let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let type = parsed["type"] as? String else {
      return
    }
    handlers[type]?(parsed)
  }

  func send(_ message: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: message),
          let json = String(data: data, encoding: .utf8) else {
      return
    }
    webView?.evaluateJavaScript(
        "window[\(quoteForJavaScript(APP_BRIDGE))]?.deliver(\(quoteForJavaScript(json)))")
  }
}

func quoteForJavaScript(_ s: String) -> String {
  let data = try! JSONSerialization.data(withJSONObject: s, options: .fragmentsAllowed)
  return String(data: data, encoding: .utf8)!
}
