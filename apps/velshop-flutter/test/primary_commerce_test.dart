import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_commerce.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('sandbox response rejected', () async {
    messenger.setMockMethodCallHandler(
        MobileAuth.channel, (call) async => {'testOnly': true, 'items': []});
    await expectLater(
        const PrimaryCommerce().call('cart'), throwsFormatException);
  });
  testWidgets('cart screen updates quantities only after real bridge reply',
      (tester) async {
    var qty = 1;
    final operations = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      operations.add(args['operation'] as String);
      if (args['operation'] == 'quantity') qty = args['quantity'] as int;
      return {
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
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryCommerceScreen(addresses: false)));
    await tester.pumpAndSettle();
    expect(find.text('Product'), findsOneWidget);
    await tester.tap(find.byTooltip('เพิ่มจำนวน'));
    await tester.pumpAndSettle();
    expect(qty, 2);
    expect(operations, ['cart', 'quantity', 'cart']);
  });
}
