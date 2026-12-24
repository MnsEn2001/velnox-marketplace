import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_commerce.dart';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('sandbox response rejected', () async {
    messenger.setMockMethodCallHandler(MobileAuth.channel,
        (call) async => {'ownerId': owner, 'testOnly': true, 'items': []});
    await expectLater(const PrimaryCommerce().call('cart', {'ownerId': owner}),
        throwsFormatException);
  });
  test('cart add requires exact confirmed item and selection', () async {
    const product = '33333333-3333-4333-8333-333333333333';
    const variant = '44444444-4444-4444-8444-444444444444';
    const line = '55555555-5555-4555-8555-555555555555';
    var wrong = false;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['variantId'], variant);
      return {
        'ownerId': owner,
        'testOnly': false,
        'id': line,
        'quantity': 2,
        'items': [
          {
            'id': line,
            'productId': product,
            'variantId': wrong ? null : variant,
            'quantity': 2,
            'eligible': true
          }
        ]
      };
    });
    final args = {
      'ownerId': owner,
      'productId': product,
      'variantId': variant,
      'quantity': 1
    };
    expect((await const PrimaryCommerce().call('add', args))['id'], line);
    wrong = true;
    await expectLater(
        const PrimaryCommerce().call('add', args), throwsFormatException);
  });
  test('missing or mismatched owner cannot expose commerce data', () async {
    var calls = 0;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      calls++;
      return {'ownerId': other, 'testOnly': false, 'items': []};
    });
    await expectLater(
        const PrimaryCommerce().call('cart'), throwsFormatException);
    expect(calls, 0);
    await expectLater(const PrimaryCommerce().call('cart', {'ownerId': owner}),
        throwsFormatException);
    expect(calls, 1);
  });
  testWidgets('cart screen rejects replacement owner and does not reload it',
      (tester) async {
    final operations = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      operations.add(args['operation'] as String);
      if (args['operation'] == 'quantity')
        return {'ownerId': other, 'testOnly': false};
      return {
        'ownerId': owner,
        'testOnly': false,
        'items': [
          {
            'id': 'a',
            'productName': 'Original customer',
            'quantity': 1,
            'availableStock': 3,
            'priceSnapshot': 12.34
          }
        ]
      };
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryCommerceScreen(addresses: false, ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('Original customer'), findsOneWidget);
    await tester.tap(find.byTooltip('เพิ่มจำนวน'));
    await tester.pumpAndSettle();
    expect(find.text('Original customer'), findsNothing);
    expect(operations, ['cart', 'quantity']);
  });
  testWidgets('cart screen updates quantities only after real bridge reply',
      (tester) async {
    var qty = 1;
    final operations = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      operations.add(args['operation'] as String);
      expect(args['ownerId'], owner);
      if (args['operation'] == 'quantity') qty = args['quantity'] as int;
      return {
        'ownerId': owner,
        'testOnly': false,
        'items': [
          {
            'id': 'a',
            'productName': 'Product',
            'quantity': qty,
            'availableStock': 3,
            'priceSnapshot': 12.34
          }
        ]
      };
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryCommerceScreen(addresses: false, ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('Product'), findsOneWidget);
    await tester.tap(find.byTooltip('เพิ่มจำนวน'));
    await tester.pumpAndSettle();
    expect(qty, 2);
    expect(operations, ['cart', 'quantity', 'cart']);
  });
}
