import Flutter
import UIKit
import WebKit
import CoreFoundation
import CryptoKit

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
private final class QAMobileAuth: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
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
  private var chatTask: URLSessionDataTask?
  private var chatRequestId: String?
  private var chatCancelled = false
  private var wishlistTask: URLSessionDataTask?
  private var wishlistRequestId: String?
  private var wishlistCancelled = false
  private var photoCompletion: ((UIImage?) -> Void)?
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
    case "primaryPersonalization":
      guard let args=call.arguments as? [String:String] else {unavailable(result);return}
      primaryPersonalization(args,result:result)
    case "primaryReorder":
      guard let args=call.arguments as? [String:String] else {unavailable(result);return}
      primaryReorder(args,result:result)
    case "customerSupport":
      guard let args=call.arguments as? [String:String] else {unavailable(result);return}
      customerSupport(args,result:result)
    case "sessionManagementAvailable":
      request("provisional/status",body:nil,bearer:nil){status,data in
        result(status==200 && self.exactBool(data?["enabled"],true) && data?["accountType"] as? String=="marketplace" && self.exactBool(data?["sessionManagement"],true))
      }
    case "sessionSummary","revokeOtherSessions":
      guard let args=call.arguments as? [String:String] else {unavailable(result);return}
      manageSessions(args,revoke:call.method=="revokeOtherSessions",result:result)
    case "passwordChangeAvailable":
      request("provisional/status", body:nil, bearer:nil) { status,data in
        result(status==200 && self.exactBool(data?["enabled"],true) && data?["accountType"] as? String=="marketplace" && self.exactBool(data?["passwordChange"],true))
      }
    case "changePassword":
      guard let args=call.arguments as? [String:String] else {unavailable(result);return}
      changePassword(args,result:result)
    case "profile":
      guard let args = call.arguments as? [String:Any] else { unavailable(result); return }
      profile(args, result: result)
    case "primaryChat":
      guard let args=call.arguments as? [String:Any] else { unavailable(result);return }
      primaryChat(args,result:result)
    case "cancelPrimaryChat":
      if let args=call.arguments as? [String:Any],let id=args["requestId"] as? String,chatRequestId==id {
        chatCancelled=true;chatTask?.cancel()
      }
      result(nil)
    case "primaryWishlist":
      guard let args=call.arguments as? [String:Any] else { unavailable(result);return }
      primaryWishlist(args,result:result)
    case "cancelPrimaryWishlist":
      if let args=call.arguments as? [String:Any],let id=args["requestId"] as? String,wishlistRequestId==id {
        wishlistCancelled=true;wishlistTask?.cancel()
      }
      result(nil)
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

  private func primaryPersonalization(_ args:[String:String],result:@escaping FlutterResult){
    func valid(_ v:String)->Bool{v.range(of:"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",options:.regularExpression) != nil}
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),let owner=args["owner"],valid(owner) else {unavailable(result);return}
    var body:[String:Any]?=nil
    if let action=args["action"]{
      if ["enable","disable","clear"].contains(action),args.count==2{body=["action":action]}
      else if action=="view",args.count==3,let product=args["productId"],valid(product){body=["action":action,"productId":product]}
      else{unavailable(result);return}
    }else if args.count != 1{unavailable(result);return}
    busy=true
    request("provisional/me",body:nil,bearer:token.access){status,data in
      guard self.tokens?.access==token.access,status==200,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else {
        self.busy=false;if status==401 && self.tokens?.access==token.access{self.tokens=nil}
        result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return
      }
      self.request("provisional/personalization",body:body,bearer:token.access,personalizationOwner:owner){status,data in
        self.busy=false
        guard self.tokens?.access==token.access else{result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status==401||status==403{result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        guard status==200,let d=data,d["owner"] as? String==owner,let enabled=d["enabled"] as? NSNumber,
          CFGetTypeID(enabled)==CFBooleanGetTypeID(),d["windowDays"] as? Int==30 else {self.unavailable(result);return}
        func rows(_ key:String,recent:Bool)->[[String:Any]]?{
          guard let items=d[key] as? [[String:Any]],items.count<=12 else{return nil}
          var ids=Set<String>(),safe=[[String:Any]]()
          for row in items{
            guard let id=row["productId"] as? String,valid(id),ids.insert(id).inserted,
              let name=row["name"] as? String,!name.isEmpty,name.utf16.count<=400,
              let shop=row["shopName"] as? String,!shop.isEmpty,shop.utf16.count<=400 else{return nil}
            var value:[String:Any]=["productId":id,"name":name,"shopName":shop]
            if recent{guard let date=row["viewedAt"] as? String,date.count<=40 else{return nil};value["viewedAt"]=date}
            safe.append(value)
          }
          return safe
        }
        guard let recent=rows("recent",recent:true),let rec=rows("recommendations",recent:false),
          enabled.boolValue || (recent.isEmpty&&rec.isEmpty),
          Set(recent.compactMap{$0["productId"] as? String}).isDisjoint(with:Set(rec.compactMap{$0["productId"] as? String})) else {self.unavailable(result);return}
        result(["owner":owner,"enabled":enabled.boolValue,"windowDays":30,"recent":recent,"recommendations":rec])
      }
    }
  }

  private func primaryReorder(_ args:[String:String],result:@escaping FlutterResult){
    func valid(_ v:String)->Bool{v.range(of:"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",options:.regularExpression) != nil}
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),args.count==3,
      let owner=args["owner"],valid(owner),let order=args["orderId"],valid(order),let client=args["requestId"],valid(client) else {unavailable(result);return}
    busy=true
    request("provisional/me",body:nil,bearer:token.access){status,data in
      guard self.tokens?.access==token.access,status==200,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else{
        self.busy=false;if status==401 && self.tokens?.access==token.access{self.tokens=nil}
        result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return
      }
      self.request("provisional/reorder",body:["orderId":order,"requestId":client],bearer:token.access,reorderOwner:owner){status,data in
        self.busy=false
        guard self.tokens?.access==token.access else{result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status==401||status==403{result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status != 200{
          let code=data?["errorCode"] as? String ?? ""
          result(FlutterError(code:["PRODUCT_UNAVAILABLE","STOCK_UNAVAILABLE","CART_CHANGED","CART_LIMIT"].contains(code) ? "CART_UNAVAILABLE":"UNAVAILABLE",message:nil,details:nil));return
        }
        guard let d=data,d["owner"] as? String==owner,d["orderId"] as? String==order,d["requestId"] as? String==client,self.exactBool(d["cartOnly"],true),
          let applied=d["alreadyApplied"] as? NSNumber,CFGetTypeID(applied)==CFBooleanGetTypeID(),
          let lines=d["addedLines"] as? NSNumber,CFGetTypeID(lines) != CFBooleanGetTypeID(),lines.doubleValue==Double(lines.intValue),(1...100).contains(lines.intValue),
          let units=d["addedUnits"] as? NSNumber,CFGetTypeID(units) != CFBooleanGetTypeID(),units.doubleValue==Double(units.intValue),(lines.intValue...(lines.intValue*99)).contains(units.intValue) else{self.unavailable(result);return}
        result(["owner":owner,"orderId":order,"requestId":client,"cartOnly":true,"alreadyApplied":applied.boolValue,"addedLines":lines.intValue,"addedUnits":units.intValue])
      }
    }
  }

  private func customerSupport(_ args:[String:String],result:@escaping FlutterResult){
    func validId(_ v:String)->Bool {v.range(of:"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",options:.regularExpression) != nil}
    func plain(_ v:String,min:Int,max:Int)->Bool {
      v==v.trimmingCharacters(in:.whitespacesAndNewlines) && (min...max).contains(v.unicodeScalars.count) &&
        !v.unicodeScalars.contains(where:{$0.value<32 || (127...159).contains($0.value)})
    }
    let categories=["account","shopping","payment","delivery","other"],states=["open","acknowledged","withdrawn","closed"]
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),let owner=args["owner"],validId(owner) else{unavailable(result);return}
    var body:[String:Any]?=nil
    if let action=args["action"]{
      if action=="submit",args.count==5,let client=args["clientId"],validId(client),let category=args["category"],categories.contains(category),let description=args["description"],plain(description,min:10,max:500){
        body=["action":action,"clientId":client,"category":category,"description":description]
      }else if action=="withdraw",args.count==3,let ticket=args["ticketId"],validId(ticket){
        body=["action":action,"ticketId":ticket]
      }else{unavailable(result);return}
    }else if args.count != 1 {unavailable(result);return}
    busy=true
    request("provisional/me",body:nil,bearer:token.access){status,data in
      guard self.tokens?.access==token.access,status==200,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else{
        self.busy=false;if status==401 && self.tokens?.access==token.access{self.tokens=nil}
        result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return
      }
      self.request("provisional/customer-support",body:body,bearer:token.access,supportOwner:owner){status,data in
        self.busy=false
        guard self.tokens?.access==token.access else {result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status==401||status==403{result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status != 200 {result(FlutterError(code:status==429 ? "RATE_LIMITED":status==409 ? "CONFLICT":"UNAVAILABLE",message:nil,details:nil));return}
        guard let d=data,d["owner"] as? String==owner,let items=d["items"] as? [[String:Any]],items.count<=30 else {self.unavailable(result);return}
        var ids=Set<String>(),safe=[[String:Any]]()
        for row in items {
          guard let id=row["id"] as? String,validId(id),ids.insert(id).inserted,let category=row["category"] as? String,categories.contains(category),
            let description=row["description"] as? String,plain(description,min:10,max:500),let state=row["state"] as? String,states.contains(state),
            let created=row["createdAt"] as? String,created.count<=40,let updated=row["updatedAt"] as? String,updated.count<=40,
            let response=row["response"] else {self.unavailable(result);return}
          if let text=response as? String {if !plain(text,min:1,max:500)||state=="open"{self.unavailable(result);return}}
          else if !(response is NSNull)||state=="acknowledged"||state=="closed"{self.unavailable(result);return}
          safe.append(["id":id,"category":category,"description":description,"state":state,"response":response,"createdAt":created,"updatedAt":updated])
        }
        result(["owner":owner,"items":safe])
      }
    }
  }

  private func manageSessions(_ args:[String:String],revoke:Bool,result:@escaping FlutterResult){
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),let owner=args["owner"],UUID(uuidString:owner) != nil,
      args.count==(revoke ? 2:1),!revoke || (!(args["currentPassword"] ?? "").isEmpty && (args["currentPassword"] ?? "").utf16.count<=128) else {unavailable(result);return}
    busy=true
    request("provisional/me",body:nil,bearer:token.access){status,data in
      guard self.tokens?.access==token.access,status==200,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else{
        self.busy=false;if status==401 && self.tokens?.access==token.access{self.tokens=nil}
        result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return
      }
      let body:[String:Any]?=revoke ? ["currentPassword":args["currentPassword"]!] : nil
      self.request(revoke ? "provisional/revoke-other-sessions":"provisional/session-summary",body:body,bearer:token.access,sessionOwner:owner){status,data in
        self.busy=false
        guard self.tokens?.access==token.access else {result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status==401||status==409{self.tokens=nil;result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status != 200{
          let code=data?["errorCode"] as? String
          result(FlutterError(code:code=="INVALID_CURRENT_PASSWORD" ? "INVALID_CURRENT_PASSWORD":status==429 ? "RATE_LIMITED":"UNAVAILABLE",message:nil,details:nil));return
        }
        guard let d=data,d["owner"] as? String==owner,d["currentSurface"] as? String=="mobile",let expiry=d["currentExpiresAt"] as? String else{self.unavailable(result);return}
        var safe:[String:Any]=["owner":owner,"currentSurface":"mobile","currentExpiresAt":expiry]
        let fields=["webCount","mobileCount","sellerCount","otherCount"]+(revoke ? ["revokedCount"]:[])
        for field in fields{
          guard let n=d[field] as? NSNumber,CFGetTypeID(n) != CFBooleanGetTypeID(),n.doubleValue==Double(n.intValue),n.intValue>=0,n.intValue<=100000000 else{self.unavailable(result);return}
          safe[field]=n.intValue
        }
        guard let web=safe["webCount"] as? Int,let mobile=safe["mobileCount"] as? Int,let seller=safe["sellerCount"] as? Int,let other=safe["otherCount"] as? Int,mobile>=1,web+mobile+seller==other+1 else{self.unavailable(result);return}
        result(safe)
      }
    }
  }

  private func changePassword(_ args:[String:String],result:@escaping FlutterResult) {
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),args.count==3,
      let owner=args["owner"],UUID(uuidString:owner) != nil,
      let current=args["currentPassword"],!current.isEmpty,current.utf16.count<=128,
      let next=args["newPassword"],next.unicodeScalars.count>=8,next.utf16.count<=128,current != next,
      next.range(of:"[A-Za-z]",options:.regularExpression) != nil,next.range(of:"[0-9]",options:.regularExpression) != nil else {unavailable(result);return}
    busy=true
    request("provisional/me",body:nil,bearer:token.access) { status,data in
      guard self.tokens?.access==token.access,status==200,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else {
        self.busy=false
        if status==401 && self.tokens?.access==token.access {self.tokens=nil}
        result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return
      }
      self.request("provisional/change-password",body:["currentPassword":current,"newPassword":next],bearer:token.access,passwordOwner:owner) { status,data in
        self.busy=false
        guard self.tokens?.access==token.access else {result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        if status==200 && data?["owner"] as? String==owner && self.exactBool(data?["changed"],true) && self.exactBool(data?["reauthenticate"],true) {
          self.tokens=nil;result(true);return
        }
        if status==401||status==409 {self.tokens=nil;result(FlutterError(code:"ACCOUNT_CHANGED",message:nil,details:nil));return}
        let code=data?["errorCode"] as? String
        result(FlutterError(code:code=="INVALID_CURRENT_PASSWORD" ? "INVALID_CURRENT_PASSWORD" : status==429 ? "RATE_LIMITED":"UNAVAILABLE",message:nil,details:nil))
      }
    }
  }

  private func authenticate(_ route: String, args: [String: String], result: @escaping FlutterResult) {
    guard !busy, tokens == nil, let email = args["email"], !email.isEmpty,
      let password = args["password"], !password.isEmpty,
      route != "register" || (password.unicodeScalars.count >= 8 && password.utf16.count <= 128 &&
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
        if status >= 400 {
          let code = data?["errorCode"] as? String
          let safe = code == "BOT_VERIFICATION_FAILED" ? "BOT_VERIFICATION_FAILED" :
             status == 400 ? "VALIDATION_OR_VERIFICATION" : status == 401 ? "INVALID_CREDENTIALS" :
             status == 429 ? "RATE_LIMITED" : "UNAVAILABLE"
          result(FlutterError(code:safe,message:nil,details:nil)); return
        }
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
      controller.modalPresentationStyle = .pageSheet
      controller.isModalInPresentation = true
      controller.preferredContentSize = CGSize(width:344,height:320)
      if #available(iOS 16.0, *) {
        controller.sheetPresentationController?.detents = [.custom { _ in 340 }]
      } else if #available(iOS 15.0, *) {
        controller.sheetPresentationController?.detents = [.medium()]
      }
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

  private let mediaPattern = "^/api/mobile-auth/provisional/commerce/media/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$"
  private func validMedia(_ path: String) -> Bool {
    return path.range(of: mediaPattern, options: .regularExpression) != nil
  }
  private func profile(_ args: [String:Any], result: @escaping FlutterResult) {
    guard !busy, let t = tokens, t.provisional, t.expiresAt > Date(),
      let operation = args["operation"] as? String else { unavailable(result); return }
    busy = true
    let finishError = { self.busy = false; self.unavailable(result) }
    request("provisional/me", body:nil, bearer:t.access) { status, data in
      guard status == 200, let user = self.parseProvisionalUser(data?["user"] as? [String:Any]), let owner = user["id"] else {
        if status == 401 || status == 403 { self.tokens = nil }; finishError(); return
      }
      func complete(_ status:Int, _ data:[String:Any]?) {
        self.busy = false
        if status == 401 { self.tokens = nil }
        guard (status == 200 || status == 201), let data = data,
          data["id"] as? String == owner, data["email"] as? String == user["email"],
          let name = data["name"] as? String, !name.isEmpty,
          self.exactBool(data["emailVerified"],true) || self.exactBool(data["emailVerified"],false)
        else { self.unavailable(result); return }
        var safe:[String:Any] = ["id":owner, "email":user["email"]!, "name":name, "emailVerified":self.exactBool(data["emailVerified"],true)]
        if let phone=data["phone"] as? String { safe["phone"]=phone }
        if let since=data["memberSince"] as? NSNumber { safe["memberSince"]=since }
        for field in ["avatarUrl","coverUrl"] {
          if let path = data[field] as? String {
            guard self.validMedia(path) else { self.unavailable(result); return }
            safe[field]=path
          }
        }
        result(safe)
      }
      switch operation {
        case "get":
          self.request("provisional/commerce/profile",body:nil,bearer:t.access,profileOwner:owner,completion:complete)
        case "update":
          guard let name=args["name"] as? String, let phone=args["phone"] as? String,
            (2...80).contains(name.trimmingCharacters(in:.whitespacesAndNewlines).count),
            phone.isEmpty || phone.range(of:"^[0-9+() -]{6,20}$",options:.regularExpression) != nil else { finishError(); return }
          self.request("provisional/commerce/profile",body:["name":name,"phone":phone],bearer:t.access,method:"PUT",profileOwner:owner,completion:complete)
        case "media":
          guard let path=args["path"] as? String, self.validMedia(path) else { finishError(); return }
          var req=URLRequest(url:URL(string:"https://velshop.pages.dev"+path)!)
          req.setValue("Bearer "+t.access,forHTTPHeaderField:"Authorization")
          req.setValue(owner,forHTTPHeaderField:"X-Velnox-Profile-Owner")
          req.setValue("no-store",forHTTPHeaderField:"Cache-Control")
          self.http.dataTask(with:req) { bytes,res,error in
            self.busy=false
            guard error==nil,let response=res as? HTTPURLResponse,response.statusCode==200,
              let data=bytes, (1...5242880).contains(data.count),
              ["image/png","image/jpeg","image/webp"].contains(response.mimeType ?? ""),
              UIImage(data:data) != nil else { self.unavailable(result); return }
            result(FlutterStandardTypedData(bytes:data))
          }.resume()
        case "pickUpload":
          guard let kind=args["kind"] as? String, ["avatar","cover"].contains(kind),
            let presenter=self.window?.rootViewController,
            UIImagePickerController.isSourceTypeAvailable(.photoLibrary) else { finishError(); return }
          var top=presenter
          while let next=top.presentedViewController {top=next}
          self.photoCompletion={ image in
            guard let image=image else {self.busy=false; result(nil);return}
            let scale=min(1.0,CGFloat(kind=="avatar" ? 800 : 1600)/max(image.size.width,image.size.height))
            let size=CGSize(width:max(1,image.size.width*scale),height:max(1,image.size.height*scale))
            let format=UIGraphicsImageRendererFormat();format.scale=1
            let resized=UIGraphicsImageRenderer(size:size,format:format).image { _ in image.draw(in:CGRect(origin:.zero,size:size)) }
            guard let bytes=resized.jpegData(compressionQuality:0.85),(1...5242880).contains(bytes.count) else {finishError();return}
            var req=URLRequest(url:URL(string:"https://velshop.pages.dev/api/mobile-auth/provisional/commerce/upload/"+kind)!)
            req.httpMethod="POST";req.httpBody=bytes;req.setValue("image/jpeg",forHTTPHeaderField:"Content-Type")
            req.setValue("Bearer "+t.access,forHTTPHeaderField:"Authorization")
          req.setValue(owner,forHTTPHeaderField:"X-Velnox-Profile-Owner")
            req.setValue("no-store",forHTTPHeaderField:"Cache-Control")
            self.http.dataTask(with:req){ raw,response,error in
              let status=(response as? HTTPURLResponse)?.statusCode ?? 0
              guard error==nil,status==201,let raw=raw,raw.count<=65536,
                let json=(try? JSONSerialization.jsonObject(with:raw)) as? [String:Any],
                self.exactBool(json["success"],true),let data=json["data"] as? [String:Any] else {finishError();return}
              complete(status,data)
            }.resume()
          }
          let picker=UIImagePickerController();picker.sourceType = .photoLibrary;picker.delegate=self
          top.present(picker,animated:true)
        default: finishError()
      }
    }
  }
  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    let callback=photoCompletion;photoCompletion=nil
    picker.dismiss(animated:true){callback?(nil)}
  }
  func imagePickerController(_ picker: UIImagePickerController,didFinishPickingMediaWithInfo info:[UIImagePickerController.InfoKey:Any]) {
    let callback=photoCompletion;photoCompletion=nil
    let image=info[.originalImage] as? UIImage
    picker.dismiss(animated:true){callback?(image)}
  }

  // Dedicated native primary chat: no provider credentials leave Swift.
  private func primaryChat(_ args:[String:Any],result:@escaping FlutterResult) {
    func id(_ value:Any?)->String? {
      guard let raw=value as? String,raw.range(of:"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",options:.regularExpression) != nil else{return nil};return raw
    }
    func text(_ value:Any?)->String? { guard let v=value as? String,!v.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,v.utf16.count<=4000,v.utf8.count<=16000,!v.utf8.contains(0) else{return nil};return v }
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),let requestId=id(args["requestId"]),let owner=id(args["ownerId"]),let op=args["operation"] as? String else{unavailable(result);return}
    var path="threads",body:[String:Any]?
    var threadId:String?,shopId:String?,clientId:String?,draft:String?
    if op=="thread" || op=="send" {
      guard let thread=id(args["threadId"]) else{unavailable(result);return}
      threadId=thread;path="threads/"+thread+"/messages"
    }
    if op=="start" {
      guard let shop=id(args["shopId"]) else{unavailable(result);return}
      shopId=shop;path="threads/start";body=["shopId":shop]
    } else if op=="send" {
      guard let client=id(args["clientId"]),let content=text(args["body"]),content==content.trimmingCharacters(in:.whitespacesAndNewlines) else{unavailable(result);return}
      clientId=client;draft=content;body=["clientId":client,"body":content]
    } else if op=="list" || op=="thread" {
      if let value=args["cursor"] {guard let cursor=id(value) else{unavailable(result);return};path+="?cursor="+cursor}
    } else {unavailable(result);return}
    func cleanThread(_ raw:Any?)->[String:Any]?{
      guard let r=raw as? [String:Any],let i=id(r["id"]),let s=id(r["shopId"]),let name=text(r["shopName"]),let other=text(r["counterpartyName"]),let date=r["lastMessageAt"] as? String,date.count<=45 else{return nil}
      return ["id":i,"shopId":s,"shopName":name,"counterpartyName":other,"lastMessageAt":date]
    }
    func cleanMessage(_ raw:Any?)->[String:Any]?{
      guard let r=raw as? [String:Any],let i=id(r["id"]),let thread=id(r["threadId"]),thread==threadId,let content=text(r["body"]),let date=r["createdAt"] as? String,date.count<=45,
        self.exactBool(r["own"],true)||self.exactBool(r["own"],false) else{return nil}
      let own=self.exactBool(r["own"],true)
      guard r["senderRole"] as? String == (own ? "buyer":"seller"), (own ? id(r["clientId"]) != nil : r["clientId"] is NSNull) else{return nil}
      return ["id":i,"threadId":thread,"clientId":r["clientId"] ?? NSNull(),"own":own,"senderRole":own ? "buyer":"seller","body":content,"createdAt":date]
    }
    busy=true;chatRequestId=requestId;chatCancelled=false
    func finish(_ value:[String:Any]?){
      let cancelled=self.chatCancelled
      self.chatTask=nil;self.chatRequestId=nil;self.chatCancelled=false;self.busy=false
      guard !cancelled,let value=value,self.tokens?.access==token.access else{self.unavailable(result);return}
      var output=value;output["ownerId"]=owner;result(output)
    }
    chatTask=request("provisional/me",body:nil,bearer:token.access){status,data in
      guard !self.chatCancelled,status==200,self.tokens?.access==token.access,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else{finish(nil);return}
      self.chatTask=self.request("provisional/commerce/chat/"+path,body:body,bearer:token.access,chatOwner:owner){status,data in
        guard !self.chatCancelled,(status==200||status==201),let data=data,self.tokens?.access==token.access else{finish(nil);return}
        if op=="start" {
          guard let r=cleanThread(data["thread"]),r["shopId"] as? String==shopId else{finish(nil);return}
          finish(["thread":r]);return
        }
        if op=="send" {
          guard let r=cleanMessage(data["message"]),r["clientId"] as? String==clientId,r["body"] as? String==draft,self.exactBool(r["own"],true) else{finish(nil);return}
          finish(["message":r]);return
        }
        let max=op=="list" ? 30:50
        guard let raw=data["items"] as? [[String:Any]],raw.count<=max else{finish(nil);return}
        let clean=op=="list" ? raw.compactMap{cleanThread($0)} : raw.compactMap{cleanMessage($0)}
        let ids=clean.compactMap{$0["id"] as? String}
        guard clean.count==raw.count,Set(ids).count==ids.count,
          data["nextCursor"] is NSNull || (id(data["nextCursor"]) != nil && raw.count==max && id(data["nextCursor"])==ids.last) else{finish(nil);return}
        var value:[String:Any]=["items":clean,"nextCursor":data["nextCursor"] ?? NSNull()]
        if op=="thread"{guard let r=cleanThread(data["thread"]),r["id"] as? String==threadId else{finish(nil);return};value["thread"]=r}
        finish(value)
      }
    }
  }

  // Identity assertion is never a credential. The server checks it atomically
  // against the private native bearer principal before read or mutation.
  private func primaryWishlist(_ args:[String:Any],result:@escaping FlutterResult){
    func id(_ value:Any?)->String?{
      guard let raw=value as? String,raw.range(of:"^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$",options:.regularExpression) != nil else{return nil};return raw
    }
    func text(_ value:Any?)->String?{
      guard let v=value as? String,!v.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,v.utf16.count<=4000 else{return nil};return v
    }
    guard !busy,let token=tokens,token.provisional,token.expiresAt>Date(),
      let requestId=id(args["requestId"]),let owner=id(args["ownerId"]),let op=args["operation"] as? String else{unavailable(result);return}
    var path="items",body:[String:Any]?,product:String?,saved:Bool?
    if op=="list"{
      if let raw=args["cursor"]{guard let cursor=id(raw) else{unavailable(result);return};path+="?cursor="+cursor}
    }else if op=="set"{
      guard let p=id(args["productId"]),exactBool(args["saved"],true)||exactBool(args["saved"],false) else{unavailable(result);return}
      product=p;saved=exactBool(args["saved"],true);path="items/state";body=["productId":p,"saved":saved!]
    }else{unavailable(result);return}
    func row(_ raw:Any?)->[String:Any]?{
      guard let r=raw as? [String:Any],let item=id(r["productId"]),let date=text(r["savedAt"]),date.count<=45 else{return nil}
      if r["product"] is NSNull{return ["productId":item,"savedAt":date,"product":NSNull()]}
      guard let p=r["product"] as? [String:Any],id(p["id"])==item,let shop=id(p["shopId"]),let name=text(p["name"]),let store=text(p["shopName"]),
        p["currency"] as? String=="THB",let price=p["priceSatang"] as? String,
        price.range(of:"^[0-9]{1,16}$",options:.regularExpression) != nil,let amount=Int64(price),amount<=9007199254740991,
        self.exactBool(p["inStock"],true)||self.exactBool(p["inStock"],false),
        p["imageMediaId"] is NSNull||id(p["imageMediaId"]) != nil else{return nil}
      return ["productId":item,"savedAt":date,"product":["id":item,"shopId":shop,"name":name,"shopName":store,"currency":"THB","priceSatang":price,"inStock":self.exactBool(p["inStock"],true),"imageMediaId":p["imageMediaId"] ?? NSNull()]]
    }
    busy=true;wishlistRequestId=requestId;wishlistCancelled=false
    func finish(_ value:[String:Any]?){
      let cancelled=self.wishlistCancelled
      self.wishlistTask=nil;self.wishlistRequestId=nil;self.wishlistCancelled=false;self.busy=false
      guard !cancelled,let value=value,self.tokens?.access==token.access else{self.unavailable(result);return}
      var output=value;output["ownerId"]=owner;result(output)
    }
    wishlistTask=request("provisional/me",body:nil,bearer:token.access){status,data in
      guard !self.wishlistCancelled,status==200,self.tokens?.access==token.access,self.parseProvisionalUser(data?["user"] as? [String:Any])?["id"]==owner else{finish(nil);return}
      self.wishlistTask=self.request("provisional/commerce/wishlist/"+path,body:body,bearer:token.access,wishlistOwner:owner){status,data in
        guard !self.wishlistCancelled,status==200,let data=data,self.tokens?.access==token.access else{finish(nil);return}
        if op=="set"{
          guard let p=product,let expected=saved,id(data["productId"])==p,self.exactBool(data["saved"],expected) else{finish(nil);return}
          finish(["productId":p,"saved":expected]);return
        }
        guard let raw=data["items"] as? [[String:Any]],raw.count<=30 else{finish(nil);return}
        let clean=raw.compactMap{row($0)},ids=clean.compactMap{$0["productId"] as? String}
        guard clean.count==raw.count,Set(ids).count==ids.count,
          data["nextCursor"] is NSNull||(id(data["nextCursor"]) != nil&&raw.count==30&&id(data["nextCursor"])==ids.last) else{finish(nil);return}
        finish(["items":clean,"nextCursor":data["nextCursor"] ?? NSNull()])
      }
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
    guard let expectedOwner=id(args["ownerId"]) else { unavailable(result); return }
    var path = "", method = "GET"
    var body: [String: Any]?
    var expectedAmount: Int?
    var expectedBatch: String?
    switch operation {
      case "deliveryPreview", "deliveryReview", "testDeliveryReview", "checkoutQuote", "testPurchaseIssue":
        guard let address = id(args["addressId"]),
          let selections = args["selections"] as? [[String:Any]], selections.count <= 100 else { unavailable(result); return }
        var selected:[[String:String]] = []
        for selection in selections {
          guard let shop=id(selection["shopId"]),let offer=id(selection["offerId"]),
            !selected.contains(where:{$0["shopId"]==shop}) else { unavailable(result); return }
          selected.append(["shopId":shop,"offerId":offer])
        }
        var quote:[String:Any]=["addressId":address,"selections":selected]
        if let lines=args["cartItemIds"] as? [String] {
          guard args["buyNow"]==nil, (1...100).contains(lines.count), Set(lines).count==lines.count,
            lines.allSatisfy({id($0) != nil}) else { unavailable(result); return }
          quote["cartItemIds"]=operation=="testPurchaseIssue" ? lines.sorted() : lines
        } else if let item=args["buyNow"] as? [String:Any] {
          guard let product=id(item["productId"]),let quantity=item["quantity"] as? Int,(1...99).contains(quantity) else { unavailable(result); return }
          var line:[String:Any]=["productId":product,"quantity":quantity]
          if let variant=item["variantId"], !(variant is NSNull) { guard let v=id(variant) else { unavailable(result); return };line["variantId"]=v }
          quote["buyNow"]=line
        } else { unavailable(result);return }
        if operation == "checkoutQuote" {
          guard self.exactBool(args["acceptPaymentTestOnly"],true) else { unavailable(result);return }
          quote["acceptPaymentTestOnly"]=true
        }
        if operation == "testPurchaseIssue" {
          guard id(args["ownerId"]) != nil,self.exactBool(args["confirmSimulation"],true),!selected.isEmpty,
            let amount=args["confirmedAmountSatang"] as? Int,amount>=100,amount<=99999900,amount%100==0 else {unavailable(result);return}
          expectedAmount=amount
          quote["selections"]=selected.sorted{($0["shopId"] ?? "") < ($1["shopId"] ?? "")}
          quote["confirmSimulation"]=true;quote["confirmedAmountSatang"]=amount
        }
        path=operation == "testPurchaseIssue" ? "test-purchase/issue" : operation == "checkoutQuote" ? "checkout/quote" : operation == "deliveryReview" ? "shipping/review" : operation == "testDeliveryReview" ? "shipping/test-review" : "shipping/quote";method="POST";body=quote
      case "primaryOrders":
        guard id(args["ownerId"]) != nil else { unavailable(result);return }
        if let value=args["cursor"] { guard let cursor=id(value) else { unavailable(result);return };path="orders?cursor="+cursor }
        else { path="orders" }
      case "primaryOrder":
        guard id(args["ownerId"]) != nil,let order=id(args["id"]) else { unavailable(result);return }
        path="orders/"+order
      case "testPurchaseStatus": path="test-purchase/status"
      case "testPurchaseStart", "testPurchaseReceipt":
        guard id(args["ownerId"]) != nil,let batch=id(args["batchId"]),let amount=args["expectedAmountSatang"] as? Int,
          amount>=100,amount<=99999900,amount%100==0 else {unavailable(result);return}
        expectedBatch=batch;expectedAmount=amount
        if operation == "testPurchaseStart" {
          guard self.exactBool(args["confirmSimulation"],true) else {unavailable(result);return}
          path="test-purchase/start";body=["batchId":batch,"confirmSimulation":true]
        }else{path="test-purchase/receipt";body=["batchId":batch]}
        method="POST"
      case "checkoutStatus": path="checkout/status"
      case "checkoutStart":
        guard self.exactBool(args["acceptPaymentTestOnly"],true),let quote=id(args["quoteId"]),
          let amount=args["expectedAmountSatang"] as? Int,amount >= 100,amount <= 99999900,amount % 100 == 0 else { unavailable(result);return }
        if let value=args["expectedBatchId"] {
          guard let batch=id(value) else { unavailable(result);return }
          expectedBatch=batch
        }
        expectedAmount=amount
        path="checkout/start";method="POST";body=["quoteId":quote,"acceptPaymentTestOnly":true]
      case "checkoutOrder":
        guard let batch=id(args["batchId"]),let amount=args["expectedAmountSatang"] as? Int,
          amount >= 100,amount <= 99999900,amount % 100 == 0 else { unavailable(result);return }
        expectedBatch=batch;expectedAmount=amount
        path="checkout/order";method="POST";body=["batchId":batch]
      case "notifications": path="notifications"
      case "notificationRead","notificationDismiss":
        guard let n=id(args["id"]) else {unavailable(result);return}
        path=operation=="notificationRead" ? "notifications/read" : "notifications/dismiss";method="POST";body=["id":n]
      case "notificationsReadAll","notificationsDismissAll":
        path=operation=="notificationsReadAll" ? "notifications/read-all" : "notifications/dismiss-all";method="POST";body=[:]
      case "orderSupport","orderSupportRequest","orderSupportWithdraw":
        guard let order=id(args["orderId"]) else {unavailable(result);return}
        path="order-support/"+order
        if operation=="orderSupportRequest" {
          guard let kind=args["kind"] as? String,["cancel","return"].contains(kind),
           let reason=args["reason"] as? String,["ordered_by_mistake","changed_mind","delivery_issue","damaged","wrong_item","other"].contains(reason) else {unavailable(result);return}
          method="POST";body=["action":"request","kind":kind,"reason":reason]
        }else if operation=="orderSupportWithdraw" {
          guard let requestId=id(args["requestId"]) else {unavailable(result);return}
          method="POST";body=["action":"withdraw","requestId":requestId]
        }
      case "cart": path = "cart"
      case "addresses": path = "addresses"
      case "add":
        guard let product = id(args["productId"]), let qty = args["quantity"] as? Int, (1...99).contains(qty) else { unavailable(result); return }
        var variant:Any=NSNull()
        if let v=args["variantId"], !(v is NSNull) {
          guard let valid=id(v) else {unavailable(result);return}
          variant=valid
        }
        path = "cart/add"; method = "POST"; body = ["productId":product, "variantId":variant,"quantity":qty]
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
      guard status == 200, let owner=self.parseProvisionalUser(data?["user"] as? [String:Any]) else {
        if (status == 401 || status == 403) && self.tokens?.access == t.access { self.tokens = nil }
        self.busy = false; self.unavailable(result); return
      }
      guard owner["id"] == expectedOwner,self.tokens?.access == t.access else {self.busy=false;self.unavailable(result);return}
      let orderRead = operation == "primaryOrders" || operation == "primaryOrder"
      let testPurchase=path.hasPrefix("test-purchase/")
      var requestBody=body
      if testPurchase {
        guard self.tokens?.access==t.access,let ownerId=id(owner["id"]),
          operation=="testPurchaseStatus" || ownerId==id(args["ownerId"]) else {self.busy=false;self.unavailable(result);return}
        if operation=="testPurchaseIssue" {
          guard var input=body,let bytes=try? JSONSerialization.data(withJSONObject:["owner":ownerId,"input":input],options:[.sortedKeys]) else {self.busy=false;self.unavailable(result);return}
          let digest=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()
          // Store only the opaque request ID in app-private storage; persist
          // atomically before issuing an external request, fail closed on corruption.
          do {
            let dir=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("VelnoxTestPurchase",isDirectory:true)
            try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
            let file=dir.appendingPathComponent(digest)
            let requestId:String
            if let repeatOf=args["repeatOf"] {
              guard let previous=id(repeatOf),FileManager.default.fileExists(atPath:file.path) else {self.busy=false;self.unavailable(result);return}
              // A new test uses the prior terminal batch UUID as the stable successor key.
              // SQL validates its owner, terminal receipt and exact quote before issue.
              requestId=previous
              try Data(requestId.utf8).write(to:file,options:[.atomic,.completeFileProtectionUnlessOpen])
            }else if FileManager.default.fileExists(atPath:file.path) {
              guard let stored=id(try String(contentsOf:file,encoding:.utf8)) else{self.busy=false;self.unavailable(result);return}
              requestId=stored
            }else{
              requestId=UUID().uuidString.lowercased()
              try Data(requestId.utf8).write(to:file,options:[.atomic,.completeFileProtectionUnlessOpen])
            }
            input["requestId"]=requestId;requestBody=input
          }catch{self.busy=false;self.unavailable(result);return}
        }
      }
      self.request("provisional/commerce/" + path, body: requestBody, bearer: t.access, method: method, testPurchaseOwner:testPurchase ? id(owner["id"]) : nil,commerceOwner:(path.hasPrefix("order-support/")||path=="cart"||path.hasPrefix("cart/")||path=="addresses"||path.hasPrefix("addresses/")||path.hasPrefix("shipping/")||path=="notifications"||path.hasPrefix("notifications/")) ? expectedOwner : nil) { status, data in
        self.busy = false
        if status == 401 && self.tokens?.access == t.access { self.tokens = nil }
        if (path == "shipping/quote" || path == "shipping/review" || path == "shipping/test-review") && status != 200 {
          let code = data?["errorCode"] as? String ?? "UNAVAILABLE"
          let allowed = ["NO_DELIVERY_OFFERS","OFFER_UNAVAILABLE","CART_CHANGED","STOCK_UNAVAILABLE","DESTINATION_UNSUPPORTED","MARKETPLACE_NOT_READY","NOT_FOUND","UNAVAILABLE"]
          result(FlutterError(code:allowed.contains(code) ? code : "UNAVAILABLE",message:nil,details:nil))
          return
        }
        guard (status == 200 || status == 201), let data = data,self.tokens?.access == t.access else { self.unavailable(result); return }
        if (path.hasPrefix("shipping/")||path=="notifications"||path.hasPrefix("notifications/")) && data["owner"] as? String != expectedOwner {self.unavailable(result);return}
        if path.hasPrefix("order-support/"){
          guard data["owner"] as? String==expectedOwner,id(data["orderId"])==id(args["orderId"]),
            self.exactBool(data["requestOnly"],true),self.exactBool(data["testOnly"],false),
            data["paymentEnvironment"] as? String=="stripe_sandbox",let items=data["items"] as? [[String:Any]],items.count<=2,
            let canCancel=data["canCancel"] as? Bool,let canReturn=data["canReturn"] as? Bool else{self.unavailable(result);return}
          let fields=Set(["id","kind","reason","status","createdAt","updatedAt"])
          var seen=Set<String>();var kinds=Set<String>();var cleaned:[[String:Any]]=[]
          for row in items{
            guard let rowId=id(row["id"]),seen.insert(rowId).inserted,let kind=row["kind"] as? String,["cancel","return"].contains(kind),kinds.insert(kind).inserted,
            let reason=row["reason"] as? String,["ordered_by_mistake","changed_mind","delivery_issue","damaged","wrong_item","other"].contains(reason),
            let state=row["status"] as? String,["requested","acknowledged","withdrawn"].contains(state),
            let updated=row["updatedAt"] as? String,!updated.isEmpty else{self.unavailable(result);return}
            cleaned.append(row.filter{fields.contains($0.key)})
          }
          result(["ownerId":expectedOwner,"orderId":data["orderId"]!,"testOnly":false,"requestOnly":true,"paymentEnvironment":"stripe_sandbox","canCancel":canCancel,"canReturn":canReturn,"items":cleaned]);return
        }
        if orderRead {
          guard self.tokens?.access == t.access, let ownerId=owner["id"] else { self.unavailable(result);return }
          let fields=Set(["id","orderNumber","shopId","shopName","status","paymentStatus","paymentEnvironment","currency","totalSatang","shippingSatang","discountSatang","createdAt","carrierName","serviceName","items"])
          let lineFields=Set(["id","productId","productName","variantName","quantity","unitPriceSatang","subtotalSatang"])
          func sanitize(_ order:[String:Any]) -> [String:Any]? {
            guard order["paymentEnvironment"] as? String == "stripe_sandbox",order["currency"] as? String == "THB",id(order["id"]) != nil,let items=order["items"] as? [[String:Any]],items.count <= 1000 else{return nil}
            var clean=order.filter{fields.contains($0.key)}
            clean["items"]=items.map{$0.filter{lineFields.contains($0.key)}};return clean
          }
          if operation == "primaryOrder" {
            guard let order=data["order"] as? [String:Any],id(order["id"]) == id(args["id"]),let clean=sanitize(order) else {self.unavailable(result);return}
            result(["testOnly":false,"ownerId":ownerId,"order":clean]);return
          }
          guard let items=data["items"] as? [[String:Any]],items.count <= 30 else{self.unavailable(result);return}
          let clean=items.compactMap(sanitize)
          guard clean.count==items.count, data["nextCursor"] is NSNull || id(data["nextCursor"]) != nil else{self.unavailable(result);return}
          result(["testOnly":false,"ownerId":ownerId,"items":clean,"nextCursor":data["nextCursor"] ?? NSNull()]);return
        }
        if testPurchase {
          guard self.exactBool(data["testOnly"],true),self.exactBool(data["fulfillable"],false),
            data["shippingEnvironment"] as? String=="simulation",data["paymentEnvironment"] as? String=="stripe_sandbox",
            data["currency"] as? String=="THB",let ownerId=id(owner["id"]) else {self.unavailable(result);return}
          var safe:[String:Any]=["testOnly":true,"fulfillable":false,"shippingEnvironment":"simulation","paymentEnvironment":"stripe_sandbox","currency":"THB","ownerId":ownerId]
          if operation=="testPurchaseStatus" {
            guard self.exactBool(data["enabled"],true) else{self.unavailable(result);return}
            safe["enabled"]=true;result(safe);return
          }
          guard let batch=id(data["id"]),let amount=data["amountSatang"] as? Int,amount==expectedAmount,
            expectedBatch==nil||batch==expectedBatch,let state=data["status"] as? String,
            ["reserved","open","processing","paid","expired","failed"].contains(state),
            let expires=data["expiresAt"] as? String,!expires.isEmpty else {self.unavailable(result);return}
          safe["id"]=batch;safe["amountSatang"]=amount;safe["status"]=state;safe["expiresAt"]=expires
          if let address=data["checkoutUrl"] as? String {
            guard operation=="testPurchaseStart",state=="open",let url=URL(string:address),url.scheme=="https",url.host=="checkout.stripe.com",url.port==nil,url.user==nil,url.password==nil else {self.unavailable(result);return}
            self.busy=true
            UIApplication.shared.open(url,options:[:]){opened in
              self.busy=false
              if opened && self.tokens?.access==t.access{result(safe)}else{self.unavailable(result)}
            }
            return
          }
          guard data["checkoutUrl"]==nil || data["checkoutUrl"] is NSNull else {self.unavailable(result);return}
          result(safe);return
        }
        if path == "checkout/status" {
          guard self.exactBool(data["testOnly"],true), data["paymentEnvironment"] as? String == "stripe_sandbox",
            data["currency"] as? String == "THB",self.exactBool(data["enabled"],true),self.exactBool(data["realRatesAvailable"],true) else { self.unavailable(result);return }
          result(["testOnly":true,"paymentEnvironment":"stripe_sandbox","currency":"THB","enabled":true,"realRatesAvailable":true,"ownerId":expectedOwner]);return
        }
        if path == "checkout/start" || path == "checkout/order" {
          guard self.exactBool(data["testOnly"],true), data["paymentEnvironment"] as? String == "stripe_sandbox",
            data["currency"] as? String == "THB",let batch=id(data["id"]),let amount=data["amountSatang"] as? Int,amount >= 100,amount <= 99999900,amount % 100 == 0,
            let state=data["status"] as? String,["reserved","open","processing","paid","expired","failed"].contains(state),
            amount == expectedAmount,expectedBatch == nil || batch == expectedBatch else { self.unavailable(result);return }
          let safe: [String:Any] = ["testOnly":true,"paymentEnvironment":"stripe_sandbox","currency":"THB","id":batch,"amountSatang":amount,"status":state,"ownerId":expectedOwner]
          if let address=data["checkoutUrl"] as? String {
            guard path == "checkout/start",state == "open",let url=URL(string:address),url.scheme == "https",url.host == "checkout.stripe.com",url.port == nil,url.user == nil,url.password == nil else {self.unavailable(result);return}
            // The exact buyer-confirmed whole-baht amount and retry batch are
            // verified above, before the external Sandbox payment page opens.
            self.busy=true
            UIApplication.shared.open(url,options:[:]) { opened in
              self.busy=false
              if opened && self.tokens?.access == t.access { result(safe) }
              else { self.unavailable(result) }
            }
            return
          }
          if data["checkoutUrl"] != nil && !(data["checkoutUrl"] is NSNull) || (path=="checkout/start" && state=="open") { self.unavailable(result);return }
          result(safe);return
        }
        guard self.exactBool(data["testOnly"], path == "shipping/test-review"), path != "shipping/test-review" || data["shippingEnvironment"] as? String == "simulation" else { self.unavailable(result);return }
        if path == "shipping/quote" || path == "shipping/review" || path == "shipping/test-review" || path == "checkout/quote" {
          let fields=Set(["testOnly","shippingEnvironment","paymentTestOnly","paymentEnvironment","currency","method","previewOnly","checkoutReady","quoteId","expiresAt","subtotal","shippingTotal","discount","total","shops"])
          var safe=data.filter { fields.contains($0.key) }
          safe["ownerId"]=expectedOwner
          if let shops=data["shops"] as? [[String:Any]],shops.count <= 100 {
            let shopFields=Set(["shopId","shopName","selectedOfferId","options","deliveryAvailable"])
            let offerFields=Set(["offerId","carrierName","serviceName","minDays","maxDays","fee","testOnly"])
            safe["shops"]=shops.map { shop in
              var clean=shop.filter{shopFields.contains($0.key)}
              if let options=shop["options"] as? [[String:Any]],options.count <= 40 { clean["options"]=options.map{$0.filter{offerFields.contains($0.key)}} }
              else { clean.removeValue(forKey:"options") }
              return clean
            }
          }else{safe.removeValue(forKey:"shops")}
          result(safe);return
        }
        if path=="notifications" {
          guard self.exactBool(data["testOnly"],false),let items=data["items"] as? [[String:Any]],items.count<=100 else{self.unavailable(result);return}
          let fields=Set(["id","type","title","message","isRead","createdAt","link"])
          var clean:[[String:Any]]=[];var ids=Set<String>()
          for item in items {
            guard let itemId=id(item["id"]),ids.insert(itemId).inserted,let kind=item["type"] as? String,
              let title=item["title"] as? String,title.count<=120,let message=item["message"] as? String,message.count<=250,
              let link=item["link"] as? String,(kind=="chat"&&link=="messages"||kind=="order"&&link.hasPrefix("order:")&&id(String(link.dropFirst(6))) != nil),
              self.exactBool(item["isRead"],true)||self.exactBool(item["isRead"],false),
              let created=item["createdAt"] as? Int,created>0 else{self.unavailable(result);return}
            clean.append(item.filter{fields.contains($0.key)})
          }
          result(["testOnly":false,"ownerId":expectedOwner,"items":clean]);return
        }
        if path.hasPrefix("notifications/") {
          guard self.exactBool(data["testOnly"],false),self.exactBool(data["updated"],true) else{self.unavailable(result);return}
          result(["testOnly":false,"ownerId":expectedOwner,"updated":true]);return
        }
        // Only documented commerce fields, no session credential or arbitrary envelope.
        var safe: [String:Any] = ["testOnly":false,"ownerId":expectedOwner]
        let cartFields = Set(["id","productId","variantId","quantity","variantName","variantSku","productName","unit","priceSnapshot","availableStock","shopId","shopName","productImageUrl","eligible"])
        let addressFields = Set(["id","label","recipientName","phone","line1","line2","subdistrict","district","province","postalCode","country","latitude","longitude","isDefault","createdAt"])
        if operation=="add" {
          guard let product=id(args["productId"]),let requested=args["quantity"] as? Int,
            let line=id(data["id"]),let qty=data["quantity"] as? Int,(requested...99).contains(qty),
            let items=data["items"] as? [[String:Any]],items.count<=100 else {self.unavailable(result);return}
          let variant=id(args["variantId"])
          let matches=items.filter{row in id(row["productId"])==product &&
            (variant != nil ? id(row["variantId"])==variant : row["variantId"] is NSNull)}
          guard matches.count==1,let row=matches.first,id(row["id"])==line,row["quantity"] as? Int==qty,
            self.exactBool(row["eligible"],true) else {self.unavailable(result);return}
          safe["id"]=line;safe["quantity"]=qty
        }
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

  @discardableResult private func request(_ route: String, body: [String: Any]?, bearer: String?, method: String? = nil, wishlistOwner:String? = nil, testPurchaseOwner:String? = nil, chatOwner:String? = nil, profileOwner:String? = nil, commerceOwner:String? = nil, passwordOwner:String? = nil, sessionOwner:String? = nil, supportOwner:String? = nil, reorderOwner:String? = nil, personalizationOwner:String? = nil, completion: @escaping (Int, [String: Any]?) -> Void) -> URLSessionDataTask? {
    var request = URLRequest(url: URL(string: "https://velshop.pages.dev/api/mobile-auth/" + route)!)
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
    if let bearer = bearer { request.setValue("Bearer " + bearer, forHTTPHeaderField: "Authorization") }
    if let owner=testPurchaseOwner { request.setValue(owner,forHTTPHeaderField:"X-Velnox-Test-Purchase-Owner") }
    if let owner=commerceOwner {request.setValue(owner,forHTTPHeaderField:route.hasPrefix("provisional/commerce/order-support/") ? "X-Velnox-Support-Owner" : "X-Velnox-Commerce-Owner")}
    if let owner=profileOwner {request.setValue(owner,forHTTPHeaderField:"X-Velnox-Profile-Owner")}
    if let owner=passwordOwner {request.setValue(owner,forHTTPHeaderField:"X-Velnox-Password-Owner")}
    if let owner=sessionOwner {request.setValue(owner,forHTTPHeaderField:"X-Velnox-Session-Owner")}
    if let owner=supportOwner {request.setValue(owner,forHTTPHeaderField:"X-Velnox-Support-Owner")}
    if let owner=reorderOwner {request.setValue(owner,forHTTPHeaderField:"X-Velnox-Reorder-Owner")}
    if let owner=personalizationOwner {request.setValue(owner,forHTTPHeaderField:"X-Velnox-Personalization-Owner")}
    if let owner=chatOwner { request.setValue(owner,forHTTPHeaderField:"X-Velnox-Chat-Owner") }
    if let owner=wishlistOwner { request.setValue(owner,forHTTPHeaderField:"X-Velnox-Wishlist-Owner") }
    request.httpMethod = method ?? (route == "provisional/logout" ? "POST" : body == nil ? "GET" : "POST")
    if let body = body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      guard let encoded = try? JSONSerialization.data(withJSONObject: body) else { completion(400, nil); return nil }
      request.httpBody = encoded
    }
    let task=http.dataTask(with: request) { bytes, response, error in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      if status >= 400, let bytes=bytes, bytes.count <= 4096,
        let json=(try? JSONSerialization.jsonObject(with:bytes)) as? [String:Any],
        let failure=json["error"] as? [String:Any], let code=failure["code"] as? String {
        completion(status,["errorCode":code]); return
      }
      guard error == nil, (status == 200 || status == 201 || status == 202), let bytes = bytes, bytes.count <= (route.hasPrefix("provisional/commerce/orders") ? 4 * 1024 * 1024 : (route.hasPrefix("provisional/commerce/chat/")||route.hasPrefix("provisional/commerce/wishlist/")) ? 1024 * 1024 : route=="provisional/customer-support" ? 256 * 1024 : 64 * 1024),
        let json = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
        json["success"] as? Bool == true else { completion(status, nil); return }
      completion(status, json["data"] as? [String: Any] ?? [:])
    }
    task.resume();return task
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
  private var polling = false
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
    let title = UILabel()
    title.text = "การยืนยันความปลอดภัย"; title.font = .preferredFont(forTextStyle: .headline)
    let subtitle = UILabel()
    subtitle.text = "ยืนยันเพื่อดำเนินการต่อ"; subtitle.font = .preferredFont(forTextStyle: .subheadline)
    subtitle.textColor = .secondaryLabel
    let button = UIButton(type: .system)
    button.setTitle("ยกเลิก", for: .normal)
    button.addTarget(self, action: #selector(cancel), for: .touchUpInside)
    web.backgroundColor = .white
    web.isOpaque = true
    web.layer.cornerRadius = 12
    let stack = UIStackView(arrangedSubviews: [title, subtitle, web, button])
    stack.axis = .vertical
    stack.spacing = 8
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor,constant:12),
      stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor,constant:16),
      stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor,constant:-16),
      stack.bottomAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.bottomAnchor,constant:-8),
      web.heightAnchor.constraint(equalToConstant:214)
    ])
    web.navigationDelegate = self
    deadline = Date().addingTimeInterval(300)
    web.load(URLRequest(url: url))
    timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in self?.poll() }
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
    guard web.url == url, !web.isLoading, !polling, completion != nil else { return }
    polling = true
    web.evaluateJavaScript("(typeof window.__velnoxTurnstileToken==='string'?window.__velnoxTurnstileToken:null)") { [weak self] data, error in
      guard let self = self else { return }
      self.polling = false
      guard self.web.url == self.url, error == nil, self.completion != nil,
        let token = data as? String, (1...2048).contains(token.utf16.count),
        !token.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else { return }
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
