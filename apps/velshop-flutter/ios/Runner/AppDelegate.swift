import Flutter
import UIKit
import WebKit
import CoreFoundation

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

/// Native credentials; WKWebView is used only for the genuine challenge.
@available(iOS 13.0, *)
private final class QAMobileAuth: NSObject {
  private struct Tokens {
    let access: String
    let refresh: String?
    let provisional: Bool
    let expiresAt: Date
  }

  private weak var window: UIWindow?
  private var challenge: ChallengeController?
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
  private func unavailable(_ result: @escaping FlutterResult) {
    result(FlutterError(code: "UNAVAILABLE", message: nil, details: nil))
  }

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "login", "register":
      guard let args = call.arguments as? [String: String] else { unavailable(result); return }
      authenticate(call.method, args: args, result: result)
    case "commerce":
      guard let args = call.arguments as? [String: Any] else { unavailable(result); return }
      commerce(args, result: result)
    case "account":
      guard !busy, let t = tokens else { result(nil); return }
      if t.provisional && t.expiresAt <= Date() { tokens = nil; result(nil); return }
      busy = true
      account(t, result: result, retry: true)
    case "logout":
      guard !busy else { unavailable(result); return }
      guard let t = tokens else { result(nil); return }
      // Local signout is immediate even if the provider is unreachable.
      tokens = nil
      busy = true
      request(t.provisional ? "provisional/logout" : "logout",
        body: t.provisional ? nil : ["refreshToken": t.refresh ?? ""], bearer: t.access) { [weak self] _, _ in
        self?.busy = false
        result(nil)
      }
    default: result(FlutterMethodNotImplemented)
    }
  }

  private func authenticate(_ route: String, args: [String: String], result: @escaping FlutterResult) {
    guard !busy, tokens == nil, let email = args["email"], !email.isEmpty,
      let password = args["password"], !password.isEmpty,
      route != "register" || ((8...128).contains(password.utf16.count) &&
        password.range(of: "[A-Za-z]", options: .regularExpression) != nil &&
        password.range(of: "[0-9]", options: .regularExpression) != nil &&
        !(args["name"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty),
      let presenter = window?.rootViewController else { unavailable(result); return }
    var top = presenter
    while let next = top.presentedViewController { top = next }
    busy = true
    var provisional = false
    let submit: (String?) -> Void = { [weak self] token in
      guard let self = self else { result(FlutterError(code: "UNAVAILABLE", message: nil, details: nil)); return }
      self.challenge = nil
      guard let token = token else { self.busy = false; result(nil); return }
      if provisional && token.isEmpty { self.busy = false; self.unavailable(result); return }
      var body = ["email": email, "password": password, "turnstileToken": token]
      if route == "register" { body["name"] = args["name"]! }
      self.request(provisional ? "provisional/" + route : route, body: body, bearer: nil) { status, data in
        self.busy = false
        if route == "register" {
          if provisional {
            guard status == 202, self.exactBool(data?["accepted"], true),
              self.exactBool(data?["emailVerified"], false) else { self.unavailable(result); return }
          } else {
            guard status == 201, data != nil else { self.unavailable(result); return }
          }
          result(true); return
        }
        guard status == 200, let data = data,
          let t = provisional ? self.parseProvisionalTokens(data) : self.parseTokens(data["tokens"] as? [String: Any]),
          let user = provisional ? self.parseProvisionalUser(data["user"] as? [String: Any]) : self.parseUser(data["user"] as? [String: Any]) else { self.unavailable(result); return }
        self.tokens = t
        result(user)
      }
    }
    let presentChallenge = { [weak self] in
      guard let self = self else { result(FlutterError(code: "UNAVAILABLE", message: nil, details: nil)); return }
      let controller = ChallengeController(action: route == "login" ? "mobile_password_login" : "mobile_password_register", completion: submit)
      self.challenge = controller
      controller.modalPresentationStyle = .fullScreen
      top.present(controller, animated: true)
    }
    // Each native auth attempt reads current canonical server policy. Missing or
    // malformed status always falls back to the genuine challenge.
    request("provisional/status", body: nil, bearer: nil) { status, data in
      guard status == 200, self.exactBool(data?["enabled"], true),
        self.exactBool(data?["turnstileRequired"], true),
        data?["accountType"] as? String == "marketplace" else {
        self.busy = false; self.unavailable(result); return
      }
      provisional = true
      presentChallenge()
    }
  }

  private func commerce(_ args: [String: Any], result: @escaping FlutterResult) {
    guard !busy, let t = tokens, t.provisional, t.expiresAt > Date(),
      let operation = args["operation"] as? String else { unavailable(result); return }
    func id(_ value: Any?) -> String? {
      guard let raw = value as? String, UUID(uuidString: raw) != nil,
        raw.range(of: "^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$", options: .regularExpression) != nil else { return nil }
      return raw
    }
    var path = "", method = "GET"
    var body: [String: Any]?
    switch operation {
      case "cart": path = "cart"
      case "addresses": path = "addresses"
      case "add":
        guard let product = id(args["productId"]), let qty = args["quantity"] as? Int, (1...99).contains(qty) else { unavailable(result); return }
        path = "cart/add"; method = "POST"; body = ["productId":product, "quantity":qty]
      case "quantity":
        guard let item = id(args["id"]), let qty = args["quantity"] as? Int, (1...99).contains(qty) else { unavailable(result); return }
        path = "cart/item/" + item; method = "PUT"; body = ["quantity":qty]
      case "remove":
        guard let item = id(args["id"]) else { unavailable(result); return }
        path = "cart/item/" + item; method = "DELETE"
      case "saveAddress":
        guard let input = args["input"] as? [String:Any] else { unavailable(result); return }
        let allowed = Set(["addressId","label","recipientName","phone","line1","line2","subdistrict","district","province","postalCode","country","isDefault","latitude","longitude"])
        guard Set(input.keys).isSubset(of: allowed), input["country"] as? String == "TH" else { unavailable(result); return }
        if input["addressId"] != nil && id(input["addressId"]) == nil { unavailable(result); return }
        path = "addresses/create"; method = "POST"; body = input
      case "deleteAddress":
        guard let address = id(args["id"]) else { unavailable(result); return }
        path = "addresses/" + address; method = "DELETE"
      default: unavailable(result); return
    }
    busy = true
    // Verify this exact canonical account before any private action, never pass
    // a bearer token to Dart or to a legacy route.
    request("provisional/me", body: nil, bearer: t.access) { status, data in
      guard status == 200, self.parseProvisionalUser(data?["user"] as? [String:Any]) != nil else {
        if status == 401 || status == 403 { self.tokens = nil }
        self.busy = false; self.unavailable(result); return
      }
      self.request("provisional/commerce/" + path, body: body, bearer: t.access, method: method) { status, data in
        self.busy = false
        if status == 401 { self.tokens = nil }
        guard (status == 200 || status == 201), let data = data,
          self.exactBool(data["testOnly"], false) else { self.unavailable(result); return }
        // Only documented commerce fields, no session credential or arbitrary envelope.
        var safe: [String:Any] = ["testOnly":false]
        let cartFields = Set(["id","productId","variantId","quantity","variantName","variantSku","productName","unit","priceSnapshot","availableStock","shopId","shopName","productImageUrl","eligible"])
        let addressFields = Set(["id","label","recipientName","phone","line1","line2","subdistrict","district","province","postalCode","country","latitude","longitude","isDefault","createdAt"])
        let fields = path.hasPrefix("addresses") ? addressFields : cartFields
        if let items = data["items"] as? [[String:Any]], items.count <= 100 {
          safe["items"] = items.map { $0.filter { fields.contains($0.key) } }
        }
        if let item = data["item"] as? [String:Any] { safe["item"] = item.filter { fields.contains($0.key) } }
        if let deleted = data["deleted"] as? Bool { safe["deleted"] = deleted }
        result(safe)
      }
    }
  }

  private func exactBool(_ value: Any?, _ expected: Bool) -> Bool {
    guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return false }
    return n.boolValue == expected
  }
  private func parseProvisionalUser(_ data: [String: Any]?) -> [String: String]? {
    guard let data = data, (exactBool(data["emailVerified"], false) || exactBool(data["emailVerified"], true)),
      data["accountType"] as? String == "marketplace", data["scope"] as? String == "provisional-browse",
      let id = data["accountId"] as? String, UUID(uuidString: id) != nil,
      let email = data["email"] as? String, !email.isEmpty,
      let name = data["name"] as? String else { return nil }
    return ["id": id, "email": email, "name": name, "role": "customer",
            "scope": "provisional-browse", "accountType": "marketplace",
            "emailVerified": exactBool(data["emailVerified"], true) ? "true" : "false"]
  }
  private func parseProvisionalTokens(_ data: [String: Any]) -> Tokens? {
    guard data["tokenType"] as? String == "Bearer",
      let access = data["accessToken"] as? String,
      access.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil,
      data["refreshToken"] == nil || data["refreshToken"] is NSNull,
      let expires = data["expiresIn"] as? Int, (1...86400).contains(expires) else { return nil }
    return Tokens(access: access, refresh: nil, provisional: true, expiresAt: Date().addingTimeInterval(Double(expires)))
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
    return Tokens(access: access, refresh: refresh, provisional: false, expiresAt: Date().addingTimeInterval(Double(expires)))
  }

  private func request(_ route: String, body: [String: Any]?, bearer: String?, method: String? = nil, completion: @escaping (Int, [String: Any]?) -> Void) {
    var request = URLRequest(url: URL(string: "https://velshop.pages.dev/api/mobile-auth/" + route)!)
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
    if let bearer = bearer { request.setValue("Bearer " + bearer, forHTTPHeaderField: "Authorization") }
    request.httpMethod = method ?? (route == "provisional/logout" ? "POST" : body == nil ? "GET" : "POST")
    if let body = body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      guard let encoded = try? JSONSerialization.data(withJSONObject: body) else { completion(400, nil); return }
      request.httpBody = encoded
    }
    http.dataTask(with: request) { bytes, response, error in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      guard error == nil, (status == 200 || status == 201 || status == 202), let bytes = bytes, bytes.count <= 64 * 1024,
        let json = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
        json["success"] as? Bool == true else { completion(status, nil); return }
      completion(status, json["data"] as? [String: Any] ?? [:])
    }.resume()
  }

  private func account(_ t: Tokens, result: @escaping FlutterResult, retry: Bool) {
    request(t.provisional ? "provisional/me" : "me", body: nil, bearer: t.access) { [weak self] status, data in
      guard let self = self else { result(nil); return }
      if status == 200, let user = t.provisional ? self.parseProvisionalUser(data?["user"] as? [String: Any]) : self.parseUser(data?["user"] as? [String: Any]) {
        self.busy = false
        result(user)
      } else if status == 401 && retry && !t.provisional, let refresh = t.refresh {
        self.request("refresh", body: ["refreshToken": refresh], bearer: nil) { status, data in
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


// Non-persistent WebView with no JS message handler. Poll only the exact trusted page.
private final class ChallengeController: UIViewController, WKNavigationDelegate {
  private let url: URL
  private var completion: ((String?) -> Void)?
  private let web: WKWebView
  private var timer: Timer?
  private var deadline = Date()
  init(action: String, completion: @escaping (String?) -> Void) {
    self.url = URL(string: "https://velshop.pages.dev/mobile-verify.html?action=" + action)!
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    self.web = WKWebView(frame: .zero, configuration: config)
    self.completion = completion
    super.init(nibName: nil, bundle: nil)
  }
  required init?(coder: NSCoder) { fatalError("Unsupported") }
  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    let button = UIButton(type: .system)
    button.setTitle("ยกเลิก", for: .normal)
    button.addTarget(self, action: #selector(cancel), for: .touchUpInside)
    let stack = UIStackView(arrangedSubviews: [button, web])
    stack.axis = .vertical
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor)
    ])
    web.navigationDelegate = self
    deadline = Date().addingTimeInterval(300)
    web.load(URLRequest(url: url))
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.poll() }
  }
  @objc private func cancel() { finish(nil) }
  private func finish(_ token: String?) {
    guard let done = completion else { return }
    completion = nil
    timer?.invalidate(); timer = nil
    web.stopLoading()
    dismiss(animated: true) { done(token) }
  }
  private func poll() {
    if Date() >= deadline { finish(nil); return }
    guard web.url == url, !web.isLoading else { return }
    web.evaluateJavaScript("(function(){const t=window.__velnoxTurnstileToken;if(typeof t==='string'&&t.length){window.__velnoxTurnstileToken=null;return t}return null})()") { [weak self] data, error in
      guard let self = self, self.web.url == self.url, error == nil,
        let token = data as? String, (1...2048).contains(token.count) else { return }
      self.finish(token)
    }
  }
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if action.targetFrame == nil || (action.targetFrame?.isMainFrame == true && action.request.url != url) { decisionHandler(.cancel) }
    else { decisionHandler(.allow) }
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(nil) }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(nil) }
  func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    completionHandler(.performDefaultHandling, nil)
  }
}
