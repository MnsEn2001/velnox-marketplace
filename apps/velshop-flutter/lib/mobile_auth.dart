import 'package:flutter/services.dart';

/// iOS native authentication foundation; tokens remain in Swift process memory.
/// Android users test the original native app, not a duplicate Flutter callback.
class MobileAuth {
  const MobileAuth();
  static const channel = MethodChannel('velnox/qa_mobile_auth');

  Future<Map<String, String>?> login(String email, String password) =>
      _user('login', {'email': email, 'password': password});
  Future<bool> register(String name, String email, String password) async =>
      await channel.invokeMethod<bool>(
          'register', {'name': name, 'email': email, 'password': password}) ??
      false;
  Future<Map<String, String>?> account() => _user('account');
  Future<Map<String, dynamic>?> personalization(String owner,
          [Map<String, String>? action]) =>
      channel.invokeMapMethod<String, dynamic>(
          'primaryPersonalization', {'owner': owner, ...?action});
  Future<Map<String, dynamic>?> reorder(
          String owner, String orderId, String requestId) =>
      channel.invokeMapMethod<String, dynamic>('primaryReorder', {
        'owner': owner,
        'orderId': orderId,
        'requestId': requestId,
      });
  Future<Map<String, dynamic>?> customerSupport(String owner,
          [Map<String, String>? action]) =>
      channel.invokeMapMethod<String, dynamic>(
          'customerSupport', {'owner': owner, ...?action});
  Future<bool> sessionManagementAvailable() async =>
      await channel.invokeMethod<bool>('sessionManagementAvailable') == true;
  Future<Map<String, dynamic>?> manageSessions(String owner,
          [String? password]) =>
      channel.invokeMapMethod<String, dynamic>(
          password == null ? 'sessionSummary' : 'revokeOtherSessions',
          {'owner': owner, if (password != null) 'currentPassword': password});
  Future<bool> passwordChangeAvailable() async =>
      await channel.invokeMethod<bool>('passwordChangeAvailable') == true;
  Future<bool> changePassword(
          String owner, String current, String next) async =>
      await channel.invokeMethod<bool>('changePassword',
          {'owner': owner, 'currentPassword': current, 'newPassword': next}) ==
      true;
  Future<void> logout() => channel.invokeMethod<void>('logout');

  Future<Map<String, String>?> _user(String method,
      [Map<String, String>? args]) async {
    final data = await channel.invokeMapMethod<String, String>(method, args);
    if (data == null) return null;
    if (data['role'] != 'customer' ||
        data['id']?.isNotEmpty != true ||
        data['email']?.isNotEmpty != true ||
        (data.containsKey('scope') &&
            (data['scope'] != 'provisional-browse' ||
                (data['accountType'] != 'marketplace' ||
                    !['true', 'false'].contains(data['emailVerified']))))) {
      throw const FormatException('Invalid buyer response');
    }
    return {
      "id": data["id"]!,
      "email": data["email"]!,
      "name": data["name"] ?? "",
      "role": "customer",
      if (data["scope"] == "provisional-browse") "scope": "provisional-browse",
      if (data["scope"] == "provisional-browse")
        "emailVerified": data["emailVerified"]!,
      if (data["scope"] == "provisional-browse") "accountType": "marketplace",
    };
  }
}

/// Same enrollment constraints as the QA backend. Login remains server-authoritative.
String? registrationPasswordError(String? value) {
  final password = value ?? '';
  if (password.runes.length < 8) return 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร';
  if (password.length > 128) return 'รหัสผ่านต้องมีไม่เกิน 128 ตัวอักษร';
  if (!RegExp(r'[A-Za-z]').hasMatch(password))
    return 'รหัสผ่านต้องมีตัวอักษรภาษาอังกฤษ';
  if (!RegExp(r'[0-9]').hasMatch(password)) return 'รหัสผ่านต้องมีตัวเลข';
  return null;
}

String mobileAuthErrorMessage(Object error) {
  if (error is PlatformException) {
    switch (error.code) {
      case 'BOT_VERIFICATION_FAILED':
        return 'การยืนยันความปลอดภัยไม่สำเร็จหรือหมดอายุ กรุณายืนยันใหม่';
      case 'VALIDATION_OR_VERIFICATION':
        return 'ยังไม่รับคำขอ กรุณาตรวจสอบข้อมูลและยืนยันความปลอดภัยใหม่';
      case 'INVALID_CREDENTIALS':
        return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
      case 'RATE_LIMITED':
        return 'มีคำขอมากเกินไป กรุณารอสักครู่แล้วลองใหม่';
    }
  }
  return 'ไม่สามารถยืนยันบัญชีได้ กรุณาลองอีกครั้ง';
}
