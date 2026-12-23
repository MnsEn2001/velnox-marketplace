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
      expect(call.arguments, isNull);
      if (call.method == 'prepare') return 'ABC123';
      if (call.method == 'open' || call.method == 'account') {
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
    expect(await auth.prepare(), 'ABC123');
    final user = await auth.open();
    expect(user?['id'], 'qa-id');
    expect(user?.containsKey('accessToken'), false);
    expect(await auth.account(), user);
    await auth.logout();
    expect(calls, ['prepare', 'open', 'account', 'logout']);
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
    await expectLater(auth.open(), throwsFormatException);
  });
}
