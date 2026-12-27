import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
      'ownerId': id,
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
  test('only canonical Sandbox whole-baht batch status accepted', () {
    final batch = {
      'id': id,
      'ownerId': id,
      'testOnly': true,
      'amountSatang': 14300,
      'currency': 'THB',
      'paymentEnvironment': 'stripe_sandbox',
      'status': 'open'
    };
    expect(verifyPrimaryCheckoutOrder(batch)['id'], id);
    expect(
        () => verifyPrimaryCheckoutOrder(
            {...batch, 'paymentEnvironment': 'live'}),
        throwsFormatException);
    expect(() => verifyPrimaryCheckoutOrder({...batch, 'amountSatang': 14301}),
        throwsFormatException);
    expect(() => verifyPrimaryCheckoutOrder(batch, expectedId: shop),
        throwsFormatException);
    expect(() => verifyPrimaryCheckoutOrder(batch, expectedAmountSatang: 14400),
        throwsFormatException);
    expect(confirmedCheckoutSatang('143.00'), 14300);
    expect(() => confirmedCheckoutSatang('143.01'), throwsFormatException);
    expect(
        verifyPrimaryCheckoutOrder({...batch, 'checkoutUrl': 'private'})
            .containsKey('checkoutUrl'),
        false);
  });
  test('test purchase is isolated, exact owner and amount', () {
    final value = {
      'id': id,
      'amountSatang': 14300,
      'testOnly': true,
      'currency': 'THB',
      'paymentEnvironment': 'stripe_sandbox',
      'shippingEnvironment': 'simulation',
      'fulfillable': false,
      'ownerId': shop,
      'status': 'paid',
      'expiresAt': '2030-01-01T00:00:00Z',
      'enabled': true
    };
    expect(testPurchaseReady(value), true);
    expect(testPurchaseReady({...value, 'fulfillable': true}), false);
    expect(verifyTestPurchase(value, shop, 14300, batch: id)['status'], 'paid');
    expect(() => verifyTestPurchase(value, id, 14300), throwsFormatException);
    expect(() => verifyTestPurchase(value, shop, 14400), throwsFormatException);
    expect(
        () => verifyTestPurchase({...value, 'fulfillable': true}, shop, 14300),
        throwsFormatException);
    expect(
        () => verifyTestPurchase(
            {...value, 'checkoutUrl': 'https://checkout.stripe.com/'},
            shop,
            14300),
        throwsFormatException);
  });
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
  test('explicit test mode cannot be decoded as a real quote', () {
    final simulated = response(true);
    simulated['testOnly'] = true;
    simulated['shippingEnvironment'] = 'simulation';
    ((simulated['shops'] as List).first['options'] as List).first['testOnly'] =
        true;
    expect(
        verifyDeliveryPreview(simulated, {shop: offer},
            testOnly: true)['total'],
        '143.00');
    expect(() => verifyDeliveryPreview(simulated, {shop: offer}),
        throwsFormatException);
    ((simulated['shops'] as List).first['options'] as List).first['testOnly'] =
        false;
    expect(
        () => verifyDeliveryPreview(simulated, {shop: offer}, testOnly: true),
        throwsFormatException);
  });
  testWidgets('replacement owner cannot display delivery offers or pay',
      (tester) async {
    final ops = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], id);
      final op = args['operation'] as String;
      ops.add(op);
      if (op == 'addresses')
        return {
          'ownerId': id,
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
      if (op == 'deliveryReview') return {...response(false), 'ownerId': shop};
      if (op == 'checkoutStatus')
        return {
          'ownerId': shop,
          'testOnly': true,
          'enabled': true,
          'currency': 'THB',
          'paymentEnvironment': 'stripe_sandbox',
          'realRatesAvailable': true
        };
      throw StateError(op);
    });
    await tester.pumpWidget(const MaterialApp(
        home: DeliveryPreviewScreen(ownerId: id, cartIds: [id])));
    await tester.pumpAndSettle();
    expect(ops, ['addresses', 'deliveryReview', 'checkoutStatus']);
    expect(find.text('Carrier · Standard'), findsNothing);
    expect(find.text('ยังไม่สามารถตรวจสอบค่าจัดส่งได้ กรุณาลองใหม่'),
        findsOneWidget);
    expect(
        tester
            .widget<FilledButton>(
                find.widgetWithText(FilledButton, 'ยังไม่เปิดชำระเงิน'))
            .onPressed,
        isNull);
  });
  testWidgets('chooses real carrier before total, cannot pay', (tester) async {
    final ops = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      final args = Map<String, dynamic>.from(c.arguments as Map);
      ops.add(args['operation'] as String);
      if (args['operation'] == 'addresses')
        return {
          'ownerId': id,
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
      if (args['operation'] == 'checkoutStatus')
        return {'ownerId': id, 'testOnly': false};
      final choices = args['selections'] as List;
      return response(choices.isNotEmpty);
    });
    await tester.pumpWidget(const MaterialApp(
        home: DeliveryPreviewScreen(ownerId: id, cartIds: [id])));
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
    expect(ops.where((v) => v != 'checkoutStatus').toList(),
        ['addresses', 'deliveryReview', 'deliveryReview']);
    expect(ops.where((v) => v == 'checkoutStatus').length, 1);
  });
  testWidgets('simulated shipping uses only isolated test purchase and receipt',
      (tester) async {
    final calls = <String>[];
    final testBatch = {
      'id': shop,
      'amountSatang': 14300,
      'testOnly': true,
      'currency': 'THB',
      'paymentEnvironment': 'stripe_sandbox',
      'shippingEnvironment': 'simulation',
      'fulfillable': false,
      'ownerId': id,
      'status': 'reserved',
      'expiresAt': '2030-01-01T00:00:00Z'
    };
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      final a = Map<String, dynamic>.from(c.arguments as Map),
          op = a['operation'] as String;
      calls.add(op);
      if (op == 'addresses')
        return {
          'ownerId': id,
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
      if (op == 'deliveryReview') return response(false);
      if (op == 'checkoutStatus')
        return {...testBatch, 'enabled': false, 'realRatesAvailable': false};
      if (op == 'testDeliveryReview') {
        final selected = (a['selections'] as List).isNotEmpty;
        final result = response(selected);
        result['testOnly'] = true;
        result['shippingEnvironment'] = 'simulation';
        ((result['shops'] as List).first['options'] as List).first['testOnly'] =
            true;
        return result;
      }
      if (op == 'testPurchaseStatus') return {...testBatch, 'enabled': true};
      if (op == 'testPurchaseIssue') {
        expect(a['ownerId'], id);
        expect(a['confirmSimulation'], true);
        expect(a['confirmedAmountSatang'], 14300);
        if (calls.where((op) => op == 'testPurchaseIssue').length == 2)
          expect(a['repeatOf'], shop);
        else
          expect(a['repeatOf'], isNull);
        return testBatch;
      }
      if (op == 'testPurchaseStart') {
        expect(a['batchId'], shop);
        expect(a['confirmSimulation'], true);
        expect(a['expectedAmountSatang'], 14300);
        return {...testBatch, 'status': 'processing'};
      }
      if (op == 'testPurchaseReceipt') return {...testBatch, 'status': 'paid'};
      throw StateError(op);
    });
    await tester.pumpWidget(const MaterialApp(
        home: DeliveryPreviewScreen(ownerId: id, cartIds: [id])));
    await tester.pumpAndSettle();
    final toggle = find.widgetWithText(
        CheckboxListTile, 'ใช้ค่าขนส่งจำลองเพื่อทดสอบเท่านั้น');
    await tester.ensureVisible(toggle);
    await tester.tap(toggle);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Carrier · Standard'));
    await tester.tap(find.text('Carrier · Standard'));
    await tester.pumpAndSettle();
    final pay =
        find.widgetWithText(FilledButton, 'ชำระเงินทดสอบ (ไม่จัดส่งจริง)');
    await tester.ensureVisible(pay);
    expect(tester.widget<FilledButton>(pay).onPressed, isNull);
    final consent =
        find.widgetWithText(CheckboxListTile, 'ยืนยันยอดชำระเงินทดสอบ');
    await tester.ensureVisible(consent);
    await tester.tap(consent);
    await tester.pumpAndSettle();
    await tester.ensureVisible(pay);
    await tester.tap(pay);
    await tester.pumpAndSettle();
    final receipt =
        find.widgetWithText(FilledButton, 'ตรวจสอบสถานะรายการทดสอบ');
    await tester.ensureVisible(receipt);
    await tester.tap(receipt);
    await tester.pumpAndSettle();
    expect(
        find.text('รายการทดสอบ: ชำระเงินทดสอบสำเร็จ · ฿143'), findsOneWidget);
    final repeat = find.widgetWithText(OutlinedButton, 'เริ่มรายการทดสอบใหม่');
    await tester.ensureVisible(repeat);
    await tester.tap(repeat);
    await tester.pumpAndSettle();
    await tester.ensureVisible(pay);
    expect(tester.widget<FilledButton>(pay).onPressed, isNull);
    await tester.ensureVisible(consent);
    await tester.tap(consent);
    await tester.pumpAndSettle();
    await tester.ensureVisible(pay);
    await tester.tap(pay);
    await tester.pumpAndSettle();
    expect(calls.where((op) => op.startsWith('testPurchase')).toList(), [
      'testPurchaseStatus',
      'testPurchaseIssue',
      'testPurchaseStart',
      'testPurchaseReceipt',
      'testPurchaseReceipt',
      'testPurchaseIssue',
      'testPurchaseStart'
    ]);
    expect(
        calls.where((op) =>
            ['checkoutStart', 'checkoutOrder', 'checkoutQuote'].contains(op)),
        isEmpty);
  });
  testWidgets('old live gateway fallback remains read-only and blocked',
      (tester) async {
    final calls = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      final a = Map<String, dynamic>.from(c.arguments as Map);
      final op = a['operation'] as String;
      calls.add(op);
      if (op == 'addresses')
        return {
          'ownerId': id,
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
      if (op == 'deliveryReview') throw PlatformException(code: 'UNAVAILABLE');
      if (op == 'deliveryPreview')
        throw PlatformException(code: 'NO_DELIVERY_OFFERS');
      if (op == 'checkoutStatus')
        return {
          'ownerId': id,
          'testOnly': true,
          'paymentEnvironment': 'stripe_sandbox',
          'currency': 'THB',
          'enabled': false,
          'realRatesAvailable': false
        };
      throw StateError('unexpected operation');
    });
    await tester.pumpWidget(const MaterialApp(
        home: DeliveryPreviewScreen(ownerId: id, cartIds: [id])));
    await tester.pumpAndSettle();
    expect(calls,
        ['addresses', 'deliveryReview', 'deliveryPreview', 'checkoutStatus']);
    expect(
        find.text('ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้'), findsOneWidget);
  });
  testWidgets('no approved carrier remains a real blocked state',
      (tester) async {
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      final args = Map<String, dynamic>.from(c.arguments as Map);
      if (args['operation'] == 'addresses')
        return {
          'ownerId': id,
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
      if (args['operation'] == 'deliveryReview') {
        final partial = response(false);
        final shops = partial['shops'] as List;
        (shops.first as Map)['deliveryAvailable'] = false;
        (shops.first as Map)['options'] = [];
        return partial;
      }
      if (args['operation'] == 'checkoutStatus')
        return {
          'ownerId': id,
          'testOnly': true,
          'paymentEnvironment': 'stripe_sandbox',
          'currency': 'THB',
          'enabled': false,
          'realRatesAvailable': false
        };
      throw StateError('unexpected operation');
    });
    await tester.pumpWidget(const MaterialApp(
        home: DeliveryPreviewScreen(ownerId: id, cartIds: [
      id
    ], displayLines: [
      CheckoutReviewLine(
          name: "Chosen product", quantity: 2, priceSatang: 10035)
    ])));
    await tester.pumpAndSettle();
    expect(find.text('Chosen product'), findsOneWidget);
    expect(find.text('ค่าสินค้า (ไม่รวมส่ง) ฿123.45'), findsOneWidget);
    expect(find.text('ยอดชำระเงินทั้งหมด —'), findsOneWidget);
    expect(
        find.text('ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้'), findsOneWidget);
    // The responsive line item may push the blocked checkout button below
    // the lazy viewport. Reach it exactly as a buyer would scroll to it.
    final blocked = find.widgetWithText(FilledButton, 'ยังไม่เปิดชำระเงิน');
    final scroll = find.descendant(
        of: find.byKey(const ValueKey('delivery-preview-list')),
        matching: find.byType(Scrollable)).first;
    await tester.scrollUntilVisible(blocked, 150, scrollable: scroll);
    await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(blocked).onPressed, isNull);
  });
  testWidgets(
      'serial native bridge, explicit Sandbox consent then quote then same order',
      (tester) async {
    final ops = <String>[];
    var inFlight = false;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      expect(inFlight, isFalse);
      inFlight = true;
      try {
        final args = Map<String, dynamic>.from(c.arguments as Map);
        final op = args['operation'] as String;
        ops.add(op);
        switch (op) {
          case 'addresses':
            return {
              'ownerId': id,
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
          case 'checkoutStatus':
            return {
              'ownerId': id,
              'testOnly': true,
              'paymentEnvironment': 'stripe_sandbox',
              'currency': 'THB',
              'enabled': true,
              'realRatesAvailable': true
            };
          case 'deliveryReview':
            return response((args['selections'] as List).isNotEmpty);
          case 'checkoutQuote':
            expect(args['acceptPaymentTestOnly'], true);
            return {
              ...response(true),
              'previewOnly': false,
              'checkoutReady': true,
              'quoteId': id,
              'expiresAt': DateTime.now()
                  .add(const Duration(minutes: 3))
                  .toIso8601String(),
              'paymentTestOnly': true,
              'paymentEnvironment': 'stripe_sandbox'
            };
          case 'checkoutStart':
            expect(args['quoteId'], id);
            expect(args['expectedAmountSatang'], 14300);
            expect(args['acceptPaymentTestOnly'], true);
            final starts = ops.where((x) => x == 'checkoutStart').length;
            expect(args['expectedBatchId'], starts == 1 ? null : shop);
            return {
              'ownerId': id,
              'testOnly': true,
              'paymentEnvironment': 'stripe_sandbox',
              'currency': 'THB',
              'id': shop,
              'amountSatang': 14300,
              'status': starts == 1
                  ? 'reserved'
                  : starts == 2
                      ? 'open'
                      : 'processing'
            };
          case 'checkoutOrder':
            expect(args['batchId'], shop);
            expect(args['expectedAmountSatang'], 14300);
            return {
              'ownerId': id,
              'testOnly': true,
              'paymentEnvironment': 'stripe_sandbox',
              'currency': 'THB',
              'id': shop,
              'amountSatang': 14300,
              'status': 'paid'
            };
          default:
            throw StateError(op);
        }
      } finally {
        inFlight = false;
      }
    });
    await tester.pumpWidget(const MaterialApp(
        home: DeliveryPreviewScreen(ownerId: id, cartIds: [id])));
    await tester.pumpAndSettle();
    expect(ops.take(3).toList(),
        ['addresses', 'deliveryReview', 'checkoutStatus']);
    await tester.tap(find.text('Carrier · Standard'));
    await tester.pumpAndSettle();
    final first = find.widgetWithText(FilledButton, 'ตรวจสอบยอดก่อนสั่งซื้อ');
    await tester.ensureVisible(first);
    expect(tester.widget<FilledButton>(first).onPressed, isNull);
    await tester.ensureVisible(find.widgetWithText(
        CheckboxListTile, 'Stripe Sandbox เท่านั้น ไม่ตัดเงินจริง'));
    await tester.tap(find.widgetWithText(
        CheckboxListTile, 'Stripe Sandbox เท่านั้น ไม่ตัดเงินจริง'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(first);
    await tester.tap(first);
    await tester.pumpAndSettle();
    expect(ops.where((x) => x == 'checkoutStart'), isEmpty);
    final confirm = find.widgetWithText(FilledButton, 'ยืนยันและชำระเงินทดสอบ');
    await tester.ensureVisible(confirm);
    await tester.tap(confirm);
    await tester.pumpAndSettle();
    expect(find.text('สถานะคำสั่งซื้อ: กันสินค้าแล้ว'), findsOneWidget);
    final resume = find.widgetWithText(FilledButton, 'ดำเนินการรายการเดิม');
    await tester.ensureVisible(resume);
    await tester.tap(resume);
    await tester.pumpAndSettle();
    expect(find.text('สถานะคำสั่งซื้อ: รอชำระเงิน'), findsOneWidget);
    final reopen =
        find.widgetWithText(FilledButton, 'เปิดการชำระเงินเดิมอีกครั้ง');
    await tester.ensureVisible(reopen);
    await tester.tap(reopen);
    await tester.pumpAndSettle();
    expect(find.text('สถานะคำสั่งซื้อ: กำลังตรวจสอบ'), findsOneWidget);
    final status = find.widgetWithText(FilledButton, 'ตรวจสอบสถานะ');
    await tester.ensureVisible(status);
    await tester.tap(status);
    await tester.pumpAndSettle();
    expect(find.text('สถานะคำสั่งซื้อ: ชำระเงินทดสอบแล้ว'), findsOneWidget);
    expect(ops.where((x) => x == 'checkoutStart').length, 3);
    expect(ops.where((x) => x == 'checkoutQuote').length, 1);
    expect(ops.where((x) => x == 'checkoutOrder').length, 1);
  });
}
