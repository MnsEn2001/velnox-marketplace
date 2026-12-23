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
  Future<void> logout() => channel.invokeMethod<void>('logout');

  Future<Map<String, String>?> _user(String method,
      [Map<String, String>? args]) async {
    final data = await channel.invokeMapMethod<String, String>(method, args);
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
