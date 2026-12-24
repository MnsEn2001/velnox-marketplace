import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_sessions.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const owner = '11111111-1111-4111-8111-111111111111';
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  testWidgets(
      'actual summary and scoped revoke success without fake device names',
      (tester) async {
    var calls = 0;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      if (call.method == 'sessionManagementAvailable') return true;
      if (call.method == 'account')
        return {
          'id': owner,
          'name': 'Fixture',
          'email': 'fixture@example.invalid',
          'role': 'customer',
          'scope': 'provisional-browse',
          'accountType': 'marketplace',
          'emailVerified': 'false'
        };
      final revoke = call.method == 'revokeOtherSessions';
      expect(call.method, revoke ? 'revokeOtherSessions' : 'sessionSummary');
      expect(
          call.arguments,
          revoke
              ? {'owner': owner, 'currentPassword': 'Fixture123'}
              : {'owner': owner});
      if (revoke) {
        calls++;
        if (calls == 1)
          throw PlatformException(code: 'INVALID_CURRENT_PASSWORD');
      }
      return {
        'owner': owner,
        'currentSurface': 'mobile',
        'currentExpiresAt': '2026-12-25T07:00:00Z',
        'webCount': revoke ? 0 : 1,
        'mobileCount': 1,
        'sellerCount': revoke ? 0 : 1,
        'otherCount': revoke ? 0 : 2,
        if (revoke) 'revokedCount': 2
      };
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimarySessionsScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('เซสชันอื่น: 2'), findsOneWidget);
    Future<void> submit() async {
      await tester.enterText(find.byType(TextField), 'Fixture123');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('ออกจากระบบเซสชันอื่นทั้งหมด'));
      await tester.tap(find.text('ออกจากระบบเซสชันอื่นทั้งหมด'));
      await tester.pumpAndSettle();
    }

    await submit();
    expect(find.text('รหัสผ่านปัจจุบันไม่ถูกต้อง'), findsOneWidget);
    await submit();
    expect(find.text('เซสชันอื่น: 0'), findsOneWidget);
    expect(find.text('ออกจากเซสชันอื่นแล้ว 2 รายการ'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
    expect(calls, 2);
  });
  testWidgets('no capability means unavailable, not fabricated count',
      (tester) async {
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      if (call.method == 'sessionManagementAvailable') return false;
      if (call.method == 'account') return null;
      throw StateError('unexpected');
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimarySessionsScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('ไม่สามารถอ่านเซสชันจริงได้'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
  });
}
