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
  testWidgets('address form saves trimmed Thai postcode through owner-scoped bridge',
      (tester) async {
    Map<String, dynamic>? saved;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      if (args['operation'] == 'saveAddress') {
        saved = Map<String, dynamic>.from(args['input'] as Map);
      }
      return {'ownerId': owner, 'testOnly': false, 'items': []};
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryCommerceScreen(addresses: true, ownerId: owner)));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('เพิ่มที่อยู่'));
    await tester.pumpAndSettle();
    final fields = find.byType(TextFormField);
    // The form fields retain the existing API schema.
    final values = ['บ้าน', 'Buyer', '0812345678', '123 Main Rd', '', '',
        '', 'Bangkok', ' 10110 '];
    expect(fields, findsNWidgets(values.length));
    for (var i = 0; i < values.length; i++) {
      await tester.ensureVisible(fields.at(i));
      await tester.enterText(fields.at(i), values[i]);
    }
    await tester.tap(find.text('บันทึก'));
    await tester.pumpAndSettle();
    expect(saved?['postalCode'], '10110');
    expect(saved?['country'], 'TH');
  });
  testWidgets('cart refreshes from owner-scoped API on delivery return',
      (tester) async {
    var cartReads = 0;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      if (args['operation'] == 'checkoutStatus') {
        return {'ownerId': owner, 'testOnly': true,
          'paymentEnvironment': 'stripe_sandbox', 'enabled': false};
      }
      if (args['operation'] == 'cart') {
        cartReads++;
        return {
          'ownerId': owner, 'testOnly': false,
          'items': cartReads == 1 ? [
            {'id': other, 'productName': 'Before delivery', 'quantity': 1,
              'availableStock': 3, 'priceSnapshot': 12.34, 'eligible': true},
          ] : [],
        };
      }
      expect(args['operation'], 'addresses');
      return {'ownerId': owner, 'testOnly': false, 'items': []};
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryCommerceScreen(addresses: false, ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('Before delivery'), findsOneWidget);
    await tester.ensureVisible(find.text('เลือกขนส่ง'));
    await tester.tap(find.text('เลือกขนส่ง'));
    await tester.pumpAndSettle();
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(cartReads, 2);
    expect(find.text('Before delivery'), findsNothing);
    expect(find.text('ยังไม่มีข้อมูล'), findsOneWidget);
  });
  testWidgets('narrow cart only allows explicitly selected eligible rows',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 640);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    const unavailable = '33333333-3333-4333-8333-333333333333';
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      expect(args['operation'], 'cart');
      return {
        'ownerId': owner, 'testOnly': false, 'items': [
          {'id': other, 'productName': 'Eligible product', 'quantity': 1,
            'availableStock': 3, 'priceSnapshot': 100, 'eligible': true},
          {'id': unavailable, 'productName': 'Unavailable product',
            'quantity': 1, 'availableStock': 0, 'priceSnapshot': 20, 'eligible': false},
        ]
      };
    });
    await tester.pumpWidget(MaterialApp(
      builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: const TextScaler.linear(2)), child: child!),
      home: const PrimaryCommerceScreen(addresses: false, ownerId: owner),
    ));
    await tester.pumpAndSettle();
    final list = find.byKey(const ValueKey('primary-commerce-list'));
    final scroll = find.descendant(of: list, matching: find.byType(Scrollable));
    await tester.scrollUntilVisible(find.text('Eligible product'), 140, scrollable: scroll);
    final check = find.byWidgetPredicate((w) => w is Checkbox && w.semanticLabel == 'เลือก Eligible product');
    expect(tester.widget<Checkbox>(check).value, isTrue);
    await tester.tap(check);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('เลือกขนส่ง'), 150, scrollable: scroll);
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'เลือกขนส่ง')).onPressed, isNull);
    expect(find.text('เลือก 0 รายการจาก 2 รายการ'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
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
            'id': other,
            'productName': 'Original customer',
            'quantity': 1,
            'availableStock': 3,
            'eligible': true,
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
            'id': other,
            'productName': 'Product',
            'quantity': qty,
            'availableStock': 3,
            'eligible': true,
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
