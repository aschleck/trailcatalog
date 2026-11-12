import AuthenticationServices
import UIKit

/**
 * Opens the page's logins in an ASWebAuthenticationSession and hands it
 * back the callback. See app_login.ts for the messages and oidc.ts#addAppExchange for the rest.
 */
final class LoginBridge: NSObject, ASWebAuthenticationPresentationContextProviding {

  private let bridge: PageBridge
  private let backend: URL

  init(bridge: PageBridge, backend: URL) {
    self.bridge = bridge
    self.backend = backend
    super.init()
    bridge.handle(LOGIN_OPEN) { [weak self] message in
      self?.opened(message)
    }
  }

  private func opened(_ message: [String: Any]) {
    // Only a path, so the page can't send the session off our backend
    guard let path = message["path"] as? String,
          path.hasPrefix("/login/"),
          let url = URL(string: backend.absoluteString + path) else {
      return
    }

    let session =
        ASWebAuthenticationSession(url: url, callback: .customScheme(APP_LOGIN_SCHEME)) {
          [weak self] callback, _ in
          DispatchQueue.main.async {
            if let callback {
              self?.bridge.send(["type": LOGIN_SIGNED_IN, "url": callback.absoluteString])
            } else {
              self?.bridge.send(["type": LOGIN_CANCELLED])
            }
          }
        }
    session.presentationContextProvider = self
    session.start()
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    UIApplication.shared.connectedScenes
        .compactMap { ($0 as? UIWindowScene)?.keyWindow }
        .first ?? ASPresentationAnchor()
  }
}
