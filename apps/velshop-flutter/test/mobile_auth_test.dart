import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));

  test('native bridge exposes only server-verified buyer fields', () async {
    final calls = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      calls.add(call.method);
      if (call.method == 'login')
        expect(call.arguments,
            {'email': 'test@example.invalid', 'password': 'password'});
      if (call.method == 'login' || call.method == 'account') {
        return {
          'id': 'qa-id',
          'name': 'Buyer',
          'email': 'qa@example.invalid',
          'role': 'customer'
        };
      }
      return null;
    });
    const auth = MobileAuth();
    final user = await auth.login('test@example.invalid', 'password');
    expect(user?['id'], 'qa-id');
    expect(user?.containsKey('accessToken'), false);
    expect(await auth.account(), user);
    await auth.logout();
    expect(calls, ['login', 'account', 'logout']);
  });

  test(
      'native bridge refuses seller response and expects no account by default',
      () async {
    messenger.setMockMethodCallHandler(MobileAuth.channel,
        (MethodCall call) async {
      if (call.method == 'account') return null;
      return {'id': 's', 'email': 's@example.invalid', 'role': 'seller'};
    });
    const auth = MobileAuth();
    expect(await auth.account(), isNull);
    await expectLater(
        auth.login('test@example.invalid', 'password'), throwsFormatException);
  });
}
