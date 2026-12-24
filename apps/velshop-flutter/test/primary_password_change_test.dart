import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_password_change.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const owner = '11111111-1111-4111-8111-111111111111';
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  testWidgets(
      'current-password native bridge checks owner and confirmed success',
      (tester) async {
    int changes = 0;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      if (call.method == 'passwordChangeAvailable') return true;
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
      if (call.method == 'changePassword') {
        changes++;
        expect(call.arguments, {
          'owner': owner,
          'currentPassword': 'OldTest123',
          'newPassword': 'NewTest123'
        });
        if (changes == 1)
          throw PlatformException(code: 'INVALID_CURRENT_PASSWORD');
        return true;
      }
      throw StateError('Unexpected bridge call');
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryPasswordChangeScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    Future<void> fill() async {
      final fields = find.byType(TextField);
      await tester.enterText(fields.at(0), 'OldTest123');
      await tester.enterText(fields.at(1), 'NewTest123');
      await tester.enterText(fields.at(2), 'NewTest123');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('บันทึกรหัสผ่านใหม่'));
      await tester.tap(find.text('บันทึกรหัสผ่านใหม่'));
      await tester.pumpAndSettle();
    }

    await fill();
    expect(find.text('รหัสผ่านปัจจุบันไม่ถูกต้อง'), findsOneWidget);
    await fill();
    expect(
        find.text('เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
    expect(changes, 2);
  });
  testWidgets('capability or owner mismatch fails closed', (tester) async {
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      if (call.method == 'passwordChangeAvailable') return true;
      if (call.method == 'account') return null;
      throw StateError('Unexpected write');
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryPasswordChangeScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.byType(TextField), findsNothing);
  });
}
