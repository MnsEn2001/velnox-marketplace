import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/main.dart';

void main() {
  testWidgets('account hub scrolls all real destinations at 320px and 2x text',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 480);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(MaterialApp(
      builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: const TextScaler.linear(2)),
          child: child!),
      home: const MobileAccountScreen(signedUser: {
        'id': 'fixture-owner',
        'accountType': 'marketplace',
        'name': 'Fixture account name',
        'email': 'fixture@example.invalid',
        'emailVerified': 'false',
      }),
    ));
    await tester.pumpAndSettle();
    expect(find.text('บัญชี VelShop'), findsOneWidget);
    final list = find.byKey(const ValueKey('mobile-account-list'));
    for (final label in [
      'คำสั่งซื้อ', 'รถเข็น', 'รายการโปรด', 'ที่อยู่จัดส่ง',
      'การแจ้งเตือน', 'ข้อความ', 'ติดต่อฝ่ายช่วยเหลือ',
      'แก้ไขโปรไฟล์', 'เปลี่ยนรหัสผ่าน', 'ความปลอดภัยบัญชี',
      'การแนะนำและความเป็นส่วนตัว', 'ออกจากระบบ',
    ]) {
      await tester.scrollUntilVisible(find.text(label), 130,
          scrollable: find.descendant(of: list, matching: find.byType(Scrollable)),
          maxScrolls: 40);
      expect(find.text(label), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
    // Never trigger a real logout in the fixture: cancel its confirmation.
    await tester.tap(find.text('ออกจากระบบ'));
    await tester.pumpAndSettle();
    expect(find.text('ออกจากระบบ?'), findsOneWidget);
    await tester.tap(find.text('ยกเลิก'));
    await tester.pumpAndSettle();
    expect(find.text('ออกจากระบบ?'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
