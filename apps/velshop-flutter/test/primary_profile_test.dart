import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_profile.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('private profile media rejects foreign URL or query before bridge',
      () async {
    messenger.setMockMethodCallHandler(
        MobileAuth.channel, (c) async => throw StateError('Unexpected bridge'));
    await expectLater(
        const PrimaryProfileApi().media('https://evil.invalid/media/a'),
        throwsFormatException);
    await expectLater(
        const PrimaryProfileApi().media(
            '/api/mobile-auth/provisional/commerce/media/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa?v=1'),
        throwsFormatException);
  });
  testWidgets('profile edits only after verified owner response and refresh',
      (tester) async {
    var name = 'Buyer';
    final seen = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      seen.add(args['operation'] as String);
      if (args['operation'] == 'update') name = args['name'] as String;
      return {
        'id': 'owner',
        'name': name,
        'email': 'qa@example.invalid',
        'emailVerified': false,
        'phone': '',
        'accessToken': 'never-return'
      };
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryProfileScreen(ownerId: 'owner')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'Buyer New');
    await tester.scrollUntilVisible(find.text('บันทึก'), 150,
        scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('บันทึก'));
    await tester.pumpAndSettle();
    expect(name, 'Buyer New');
    expect(seen, ['get', 'update', 'get']);
  });
}
