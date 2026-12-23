import 'package:flutter/services.dart';

/// iOS browser authentication foundation; tokens remain in Swift process memory.
/// Android users test the original native app, not a duplicate Flutter callback.
class MobileAuth {
  const MobileAuth();
  static const channel = MethodChannel('velnox/qa_mobile_auth');

  Future<String?> prepare() => channel.invokeMethod<String>('prepare');
  Future<void> cancel() => channel.invokeMethod<void>('cancel');
  Future<Map<String, String>?> open() => _user('open');
  Future<Map<String, String>?> account() => _user('account');
  Future<void> logout() => channel.invokeMethod<void>('logout');

  Future<Map<String, String>?> _user(String method) async {
    final data = await channel.invokeMapMethod<String, String>(method);
    if (data == null) return null;
    if (data['role'] != 'customer' ||
        data['id']?.isNotEmpty != true ||
        data['email']?.isNotEmpty != true) {
      throw const FormatException('Invalid buyer response');
    }
    return {
      "id": data["id"]!,
      "email": data["email"]!,
      "name": data["name"] ?? "",
      "role": "customer",
    };
  }
}
