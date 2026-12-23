import Flutter
import UIKit
import AuthenticationServices
import CryptoKit
import Security

@main
@objc class AppDelegate: FlutterAppDelegate {
  private var qaMobileAuth: Any?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    GeneratedPluginRegistrant.register(with: self)
    if #available(iOS 13.0, *), let controller = window?.rootViewController as? FlutterViewController {
      let auth = QAMobileAuth(window: window)
      qaMobileAuth = auth
      let channel = FlutterMethodChannel(name: "velnox/qa_mobile_auth", binaryMessenger: controller.binaryMessenger)
      channel.setMethodCallHandler { [weak auth] call, result in
        guard let auth = auth else { result(FlutterError(code: "UNAVAILABLE", message: nil, details: nil)); return }
        auth.handle(call, result: result)
      }
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask,
                  willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

/// iOS-only browser authorization foundation. Credentials stay native and in
/// process memory, never in Flutter storage. A process restart requires sign-in.
@available(iOS 13.0, *)
private final class QAMobileAuth: NSObject, ASWebAuthenticationPresentationContextProviding {
  private struct Pending {
    let verifier: String
    let state: String
    let expiry: Date
  }
  private struct Tokens {
    let access: String
    let refresh: String
  }

  private weak var window: UIWindow?
  private var pending: Pending?
  private var browser: ASWebAuthenticationSession?
  private var tokens: Tokens?
  private var busy = false
  private let delegate = NoRedirectDelegate()
  private lazy var http: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.httpShouldSetCookies = false
    config.httpCookieStorage = nil
    config.urlCache = nil
    config.timeoutIntervalForRequest = 15
    return URLSession(configuration: config, delegate: delegate, delegateQueue: .main)
  }()

  init(window: UIWindow?) { self.window = window }
  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    return window ?? ASPresentationAnchor()
  }

  private func randomSecret() -> String? {
    var bytes = [UInt8](repeating: 0, count: 32)
    let status = bytes.withUnsafeMutableBytes { ptr in SecRandomCopyBytes(kSecRandomDefault, 32, ptr.baseAddress!) }
    guard status == errSecSuccess else { return nil }
    return b64(Data(bytes))
  }
  private func b64(_ data: Data) -> String {
    return data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }
  private func unavailable(_ result: @escaping FlutterResult) {
    result(FlutterError(code: "UNAVAILABLE", message: nil, details: nil))
  }

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "prepare":
      guard !busy, let verifier = randomSecret(), let state = randomSecret() else { unavailable(result); return }
      pending = Pending(verifier: verifier, state: state, expiry: Date().addingTimeInterval(600))
      result(String(state.prefix(6)).uppercased())
    case "cancel":
      if !busy { pending = nil }
      result(nil)
    case "open":
      open(result)
    case "account":
      guard !busy, let t = tokens else { result(nil); return }
      busy = true
      account(t, result: result, retry: true)
    case "logout":
      guard !busy else { unavailable(result); return }
      pending = nil
      guard let t = tokens else { result(nil); return }
      // Local signout is immediate even if the provider is unreachable.
      tokens = nil
      busy = true
      request("logout", body: ["refreshToken": t.refresh], bearer: t.access) { [weak self] _, _ in
        self?.busy = false
        result(nil)
      }
    default: result(FlutterMethodNotImplemented)
    }
  }

  private func open(_ result: @escaping FlutterResult) {
    guard !busy, let attempt = pending, Date() < attempt.expiry else { pending = nil; unavailable(result); return }
    pending = nil
    let challenge = b64(Data(SHA256.hash(data: Data(attempt.verifier.utf8))))
    var components = URLComponents(string: "https://velshop.pages.dev/auth")!
    components.queryItems = [URLQueryItem(name: "qa", value: "1"),
      URLQueryItem(name: "mobile_challenge", value: challenge),
      URLQueryItem(name: "mobile_state", value: attempt.state)]
    guard let url = components.url else { unavailable(result); return }
    busy = true
    let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "com.velnox.app.qa") { [weak self] response, _ in
      DispatchQueue.main.async {
        guard let self = self else { result(FlutterError(code: "UNAVAILABLE", message: nil, details: nil)); return }
        self.browser = nil
        guard Date() < attempt.expiry, let callback = response,
          let parsed = URLComponents(url: callback, resolvingAgainstBaseURL: false),
          parsed.scheme == "com.velnox.app.qa", parsed.host == nil, parsed.user == nil,
          parsed.password == nil, parsed.port == nil, parsed.path == "/oauth/callback",
          parsed.fragment == nil, let query = parsed.queryItems, query.count == 2,
          query.filter({ $0.name == "state" }).count == 1,
          query.filter({ $0.name == "code" }).count == 1,
          query.first(where: { $0.name == "state" })?.value == attempt.state,
          let code = query.first(where: { $0.name == "code" })?.value,
          code.range(of: "^[0-9a-fA-F]{64}$", options: .regularExpression) != nil
        else { self.busy = false; self.unavailable(result); return }

        self.request("exchange", body: ["code": code, "verifier": attempt.verifier], bearer: nil) { status, data in
          self.busy = false
          guard status == 200, let data = data, let t = self.parseTokens(data["tokens"] as? [String: Any]),
                let user = self.parseUser(data["user"] as? [String: Any]) else { self.unavailable(result); return }
          self.tokens = t
          result(user)
        }
      }
    }
    session.presentationContextProvider = self
    session.prefersEphemeralWebBrowserSession = false
    browser = session
    if !session.start() {
      browser = nil
      busy = false
      unavailable(result)
    }
  }

  private func parseUser(_ data: [String: Any]?) -> [String: String]? {
    guard let data = data, data["role"] as? String == "customer",
          let id = data["id"] as? String, !id.isEmpty,
          let email = data["email"] as? String, !email.isEmpty else { return nil }
    return ["id": id, "email": email, "name": data["name"] as? String ?? "", "role": "customer"]
  }
  private func parseTokens(_ data: [String: Any]?) -> Tokens? {
    guard let data = data, data["tokenType"] as? String == "Bearer",
      let access = data["accessToken"] as? String, !access.isEmpty,
      let refresh = data["refreshToken"] as? String, !refresh.isEmpty,
      let expires = data["expiresIn"] as? Int, (1...900).contains(expires) else { return nil }
    return Tokens(access: access, refresh: refresh)
  }

  private func request(_ route: String, body: [String: Any]?, bearer: String?, completion: @escaping (Int, [String: Any]?) -> Void) {
    var request = URLRequest(url: URL(string: "https://velshop.pages.dev/api/mobile-auth/" + route)!)
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
    if let bearer = bearer { request.setValue("Bearer " + bearer, forHTTPHeaderField: "Authorization") }
    if let body = body {
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      guard let encoded = try? JSONSerialization.data(withJSONObject: body) else { completion(400, nil); return }
      request.httpBody = encoded
    }
    http.dataTask(with: request) { bytes, response, error in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      guard error == nil, status == 200, let bytes = bytes, bytes.count <= 64 * 1024,
        let json = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
        json["success"] as? Bool == true else { completion(status, nil); return }
      completion(status, json["data"] as? [String: Any])
    }.resume()
  }

  private func account(_ t: Tokens, result: @escaping FlutterResult, retry: Bool) {
    request("me", body: nil, bearer: t.access) { [weak self] status, data in
      guard let self = self else { result(nil); return }
      if status == 200, let user = self.parseUser(data?["user"] as? [String: Any]) {
        self.busy = false
        result(user)
      } else if status == 401 && retry {
        self.request("refresh", body: ["refreshToken": t.refresh], bearer: nil) { status, data in
          if status == 200, let fresh = self.parseTokens(data) {
            self.tokens = fresh
            self.account(fresh, result: result, retry: false)
          } else {
            self.tokens = nil
            self.busy = false
            self.unavailable(result)
          }
        }
      } else {
        if status == 401 || status == 403 { self.tokens = nil }
        self.busy = false
        self.unavailable(result)
      }
    }
  }
}
