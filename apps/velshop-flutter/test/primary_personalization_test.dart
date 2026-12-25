import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_personalization.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const owner = '11111111-1111-4111-8111-111111111111',
      product = '22222222-2222-4222-8222-222222222222';
  Map<String, dynamic> data(bool enabled, {bool withHistory = false}) => {
        'owner': owner,
        'enabled': enabled,
        'windowDays': 30,
        'recent': [
          if (withHistory)
            {
              'productId': product,
              'name': 'Fixture viewed',
              'shopName': 'Fixture shop',
              'viewedAt': '2026-12-25T00:00:00Z'
            }
        ],
        'recommendations': []
      };
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test(
      'disabled preference cannot expose history and mismatched owner rejected',
      () {
    expect(decodePersonalization(data(false), owner)['enabled'], false);
    expect(() => decodePersonalization(data(false, withHistory: true), owner),
        throwsFormatException);
    expect(() => decodePersonalization(data(true), product),
        throwsFormatException);
  });
  testWidgets(
      'explicit opt-in, clear, disable; no view event while reading settings',
      (tester) async {
    final calls = <String?>[];
    var enabled = false, history = false;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      expect(call.method, 'primaryPersonalization');
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['owner'], owner);
      final a = args['action'] as String?;
      calls.add(a);
      if (a == 'enable') {
        enabled = true;
        history = true;
      } else if (a == 'clear') {
        history = false;
      } else if (a == 'disable') {
        enabled = false;
        history = false;
      }
      return data(enabled, withHistory: history);
    });
    await tester.pumpWidget(
        const MaterialApp(home: PersonalizationSettingsScreen(owner: owner)));
    await tester.pumpAndSettle();
    expect(find.text('ปิดการแนะนำตามความสนใจ'), findsOneWidget);
    expect(calls, [null]);
    await tester.ensureVisible(find.text('เปิดการแนะนำ'));
    await tester.tap(find.text('เปิดการแนะนำ'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Fixture viewed'));
    expect(find.text('Fixture viewed'), findsOneWidget);
    await tester.ensureVisible(find.text('ล้างประวัติการดู'));
    await tester.tap(find.text('ล้างประวัติการดู'));
    await tester.pumpAndSettle();
    expect(find.text('Fixture viewed'), findsNothing);
    await tester.ensureVisible(find.text('ปิดและล้างประวัติ'));
    await tester.tap(find.text('ปิดและล้างประวัติ'));
    await tester.pumpAndSettle();
    expect(find.text('ปิดการแนะนำตามความสนใจ'), findsOneWidget);
    expect(calls, [null, 'enable', 'clear', 'disable']);
  });
}
