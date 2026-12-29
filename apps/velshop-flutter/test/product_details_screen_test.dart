import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/catalog.dart';
import 'package:velshop_flutter/main.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/delivery_preview.dart';

const owner = '11111111-1111-4111-8111-111111111111';
const productId = '22222222-2222-4222-8222-222222222222';
const variantId = '33333333-3333-4333-8333-333333333333';
const unavailableVariant = '44444444-4444-4444-8444-444444444444';
const cartItem = '55555555-5555-4555-8555-555555555555';

const product = Product('Fixture published product', 10000, id: productId,
    shopName: 'Fixture shop', available: true);

Future<List<PurchaseChoice>> variants(String id) async {
  expect(id, productId);
  return const [
    PurchaseChoice('Available variant', 12000, 3, variantId),
    PurchaseChoice('Out of stock variant', 19000, 0, unavailableVariant),
  ];
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger = TestDefaultBinaryMessengerBinding
      .instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));

  testWidgets('buy-now and add-to-cart both send the selected variant and quantity',
      (tester) async {
    final operations = <String>[];
    final pendingAdd = Completer<void>();
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      if (call.method == 'account') {
        return {
          'id': owner, 'role': 'customer', 'email': 'buyer@example.invalid',
          'name': 'Fixture buyer', 'accountType': 'marketplace',
          'scope': 'provisional-browse', 'emailVerified': 'false',
        };
      }
      final a = Map<String, dynamic>.from(call.arguments as Map);
      expect(a['ownerId'], owner);
      final op = a['operation'] as String;
      operations.add(op);
      if (op == 'add') {
        expect(a['productId'], productId);
        expect(a['variantId'], variantId);
        expect(a['quantity'], 2);
        await pendingAdd.future;
        return {
          'ownerId': owner, 'testOnly': false, 'id': cartItem, 'quantity': 2,
          'items': [
            {'id': cartItem, 'productId': productId, 'variantId': variantId,
                'quantity': 2, 'eligible': true}
          ]
        };
      }
      if (op == 'addresses') return {'ownerId': owner, 'testOnly': false, 'items': []};
      expect(op, 'checkoutStatus');
      return {'ownerId': owner, 'testOnly': true,
        'paymentEnvironment': 'stripe_sandbox', 'enabled': false};
    });
    await tester.pumpWidget(const MaterialApp(home: ProductDetailsScreen(
        product: product, loadChoices: variants, commerceEnabled: true)));
    await tester.pumpAndSettle();
    final scroll = find.descendant(
        of: find.byKey(const ValueKey('product-detail-list')),
        matching: find.byType(Scrollable)).first;
    // ListView only mounts children near the viewport: always begin at the
    // known top, traverse to the control, and pump the final scroll layout.
    Future<void> reveal(Finder target) async {
      tester.state<ScrollableState>(scroll).position.jumpTo(0);
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(target, 150, scrollable: scroll);
      await tester.pumpAndSettle();
    }

    final buy = find.widgetWithText(FilledButton, 'ซื้อทันที');
    await reveal(buy);
    expect(tester.widget<FilledButton>(buy).onPressed, isNull);
    final available = find.text('Available variant');
    await reveal(available);
    expect(available.hitTestable(), findsOneWidget);
    await tester.tap(available.hitTestable());
    await tester.pumpAndSettle();
    final increase = find.byTooltip('เพิ่มจำนวน');
    await reveal(increase);
    expect(increase.hitTestable(), findsOneWidget);
    await tester.tap(increase.hitTestable());
    await tester.pumpAndSettle();
    final subtotal = find.byKey(const ValueKey('product-subtotal'));
    await reveal(subtotal);
    expect(tester.widget<Text>(subtotal).data, 'ยอดค่าสินค้า (ไม่รวมค่าจัดส่ง): ฿240');
    final add = find.text('เพิ่มลงรถเข็น');
    await reveal(add);
    expect(add.hitTestable(), findsOneWidget);
    final addButton = find.ancestor(of: add, matching: find.byWidgetPredicate((w) => w is FilledButton));
    final staleTap = tester.widget<FilledButton>(addButton).onPressed!;
    await tester.tap(add.hitTestable());
    // Even two pre-frame taps must not issue another mutation.
    staleTap();
    await tester.pump();
    expect(tester.widget<FilledButton>(addButton).onPressed, isNull);
    pendingAdd.complete();
    await tester.pumpAndSettle();
    expect(operations, ['add']);
    await reveal(buy);
    expect(buy.hitTestable(), findsOneWidget);
    await tester.tap(buy.hitTestable());
    await tester.pumpAndSettle();
    final delivery = tester.widget<DeliveryPreviewScreen>(
        find.byType(DeliveryPreviewScreen));
    expect(delivery.buyNow, {'productId': productId, 'variantId': variantId, 'quantity': 2});
    expect(delivery.displayLines.single.priceSatang, 12000);
    expect(delivery.displayLines.single.quantity, 2);
    expect(operations, ['add', 'addresses', 'checkoutStatus']);
  });

  testWidgets('read-only detail respects narrow 2x text and exposes no checkout',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 640);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(MaterialApp(
        builder: (context, child) => MediaQuery(
            data: MediaQuery.of(context).copyWith(textScaler: const TextScaler.linear(2)), child: child!),
        home: const ProductDetailsScreen(product: product,
            loadChoices: variants, commerceEnabled: false)));
    await tester.pumpAndSettle();
    final list = find.byKey(const ValueKey('product-detail-list'));
    final scroll = find.descendant(of: list, matching: find.byType(Scrollable));
    await tester.scrollUntilVisible(find.text('Available variant'), 160, scrollable: scroll);
    expect(find.text('Available variant'), findsOneWidget);
    expect(find.text('ซื้อทันที'), findsNothing);
    expect(find.text('เพิ่มลงรถเข็น'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
