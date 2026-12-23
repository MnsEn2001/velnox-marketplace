import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/delivery_preview.dart';

const id = '11111111-1111-4111-8111-111111111111',
    shop = '22222222-2222-4222-8222-222222222222',
    offer = '33333333-3333-4333-8333-333333333333';
Map<String, dynamic> response(bool selected) => {
      'method': 'buyer_selected_carrier',
      'previewOnly': true,
      'checkoutReady': false,
      'quoteId': null,
      'expiresAt': null,
      'testOnly': false,
      'currency': 'THB',
      'subtotal': '123.45',
      'shippingTotal': selected ? '20.00' : null,
      'discount': selected ? '0.45' : null,
      'total': selected ? '143.00' : null,
      'shops': [
        {
          'shopId': shop,
          'shopName': 'Store',
          'selectedOfferId': selected ? offer : null,
          'options': [
            {
              'offerId': offer,
              'carrierName': 'Carrier',
              'serviceName': 'Standard',
              'fee': '20.00',
              'minDays': 1,
              'maxDays': 3,
              'testOnly': false
            }
          ]
        }
      ]
    };
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('rejects fabricated and payable quotes', () {
    expect(verifyDeliveryPreview(response(true), {shop: offer})['total'],
        '143.00');
    expect(
        () => verifyDeliveryPreview(
            {...response(true), 'testOnly': true}, {shop: offer}),
        throwsFormatException);
    expect(
        () => verifyDeliveryPreview(
            {...response(true), 'total': '143.01'}, {shop: offer}),
        throwsFormatException);
    expect(
        () => verifyDeliveryPreview(
            {...response(true), 'shippingTotal': '0.00'}, {shop: offer}),
        throwsFormatException);
    expect(
        () => verifyDeliveryPreview(response(true), {}), throwsFormatException);
  });
  testWidgets('chooses real carrier before total, cannot pay', (tester) async {
    final ops = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      final args = Map<String, dynamic>.from(c.arguments as Map);
      ops.add(args['operation'] as String);
      if (args['operation'] == 'addresses')
        return {
          'testOnly': false,
          'items': [
            {
              'id': id,
              'recipientName': 'Buyer',
              'line1': 'Test',
              'province': 'Bangkok'
            }
          ]
        };
      final choices = args['selections'] as List;
      return response(choices.isNotEmpty);
    });
    await tester.pumpWidget(
        const MaterialApp(home: DeliveryPreviewScreen(cartIds: [id])));
    await tester.pumpAndSettle();
    expect(find.text('Carrier · Standard'), findsOneWidget);
    expect(find.text('ยอดรวมโดยประมาณ ฿143.00'), findsNothing);
    await tester.tap(find.text('Carrier · Standard'));
    await tester.pumpAndSettle();
    expect(find.text('ยอดรวมโดยประมาณ ฿143.00'), findsOneWidget);
    expect(
        tester
            .widget<FilledButton>(
                find.widgetWithText(FilledButton, 'ยังไม่เปิดชำระเงิน'))
            .onPressed,
        isNull);
    expect(ops, ['addresses', 'deliveryPreview', 'deliveryPreview']);
  });
}
