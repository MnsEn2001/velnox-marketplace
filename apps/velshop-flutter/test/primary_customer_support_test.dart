import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_customer_support.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const owner = '11111111-1111-4111-8111-111111111111';
  const ticket = '22222222-2222-4222-8222-222222222222';
  Map<String, dynamic> data(String state) => {
        'owner': owner,
        'items': [
          {
            'id': ticket,
            'category': 'account',
            'description': 'Fixture support request',
            'state': state,
            'response': null,
            'createdAt': '2026-12-25T00:00:00Z',
            'updatedAt': '2026-12-25T00:00:01Z',
          }
        ]
      };
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));

  test('response is scoped to owner and validates state', () {
    expect(decodeCustomerSupport(data('open'), owner).single['id'], ticket);
    expect(() => decodeCustomerSupport(data('closed'), owner),
        throwsFormatException);
    expect(() => decodeCustomerSupport(data('open'), ticket),
        throwsFormatException);
  });

  testWidgets('submit retry retains same client id and withdraws real ticket',
      (tester) async {
    var submits = 0;
    String? client;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      expect(call.method, 'customerSupport');
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['owner'], owner);
      if (args['action'] == 'submit') {
        expect(args['description'], 'Fixture support request');
        expect(args['category'], 'account');
        submits++;
        client ??= args['clientId'] as String;
        expect(args['clientId'], client);
        if (submits == 1) throw PlatformException(code: 'UNAVAILABLE');
        return data('open');
      }
      if (args['action'] == 'withdraw') {
        expect(args['ticketId'], ticket);
        return data('withdrawn');
      }
      return {'owner': owner, 'items': []};
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryCustomerSupportScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Fixture support request');
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('ส่งคำร้อง'));
    await tester.tap(find.text('ส่งคำร้อง'));
    await tester.pumpAndSettle();
    expect(find.text('ไม่สามารถดำเนินการได้ กรุณาลองอีกครั้ง'), findsOneWidget);
    await tester.tap(find.text('ส่งคำร้อง'));
    await tester.pumpAndSettle();
    expect(find.text('Fixture support request'), findsOneWidget);
    await tester.ensureVisible(find.text('ถอนคำร้อง'));
    await tester.tap(find.text('ถอนคำร้อง'));
    await tester.pumpAndSettle();
    expect(find.textContaining('ถอนคำร้องแล้ว'), findsOneWidget);
    expect(submits, 2);
  });
}
