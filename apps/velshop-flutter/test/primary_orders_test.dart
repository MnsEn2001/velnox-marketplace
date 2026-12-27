import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_orders.dart';
import 'package:velshop_flutter/primary_order_support.dart';

const owner = '11111111-1111-4111-8111-111111111111',
    order = '22222222-2222-4222-8222-222222222222',
    shop = '33333333-3333-4333-8333-333333333333',
    line = '44444444-4444-4444-8444-444444444444';
Map<String, dynamic> fixture() => {
      'id': order,
      'orderNumber': 'VL-Fixture',
      'shopId': shop,
      'shopName': 'Fixture shop',
      'status': 'paid',
      'paymentStatus': 'paid',
      'paymentEnvironment': 'stripe_sandbox',
      'currency': 'THB',
      'totalSatang': 13000,
      'shippingSatang': 3000,
      'discountSatang': 0,
      'createdAt': '2026-12-24T00:00:00Z',
      'carrierName': 'Carrier',
      'serviceName': 'Standard',
      'items': [
        {
          'id': line,
          'productId': line,
          'productName': 'Test product',
          'variantName': null,
          'quantity': 1,
          'unitPriceSatang': 10000,
          'subtotalSatang': 10000
        }
      ]
    };
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('only primary order data, owner-bound pagination and sandbox', () {
    expect(
        decodePrimaryOrders({
          'ownerId': owner,
          'testOnly': false,
          'items': [fixture()],
          'nextCursor': order
        }, owner)
            .items
            .length,
        1);
    expect(
        () => decodePrimaryOrders({
              'ownerId': shop,
              'testOnly': false,
              'items': [fixture()],
              'nextCursor': order
            }, owner),
        throwsFormatException);
    expect(
        () => decodePrimaryOrders({
              'ownerId': owner,
              'testOnly': false,
              'items': [fixture()],
              'nextCursor': shop
            }, owner),
        throwsFormatException);
    expect(
        () => decodePrimaryOrder(
            {...fixture(), 'paymentEnvironment': 'stripe_live'}),
        throwsFormatException);
    expect(() => decodePrimaryOrder({...fixture(), 'totalSatang': 13001}),
        throwsFormatException);
    expect(
        decodePrimaryOrder({...fixture(), 'shippingAddress': 'private'})
            .containsKey('shippingAddress'),
        isFalse);
  });
  test('loaded order filters match only current verified rows', () {
    final rows = [
      decodePrimaryOrder(fixture()),
      decodePrimaryOrder({...fixture(), 'id': line,
          'orderNumber': 'Second Order', 'status': 'shipped'}),
    ];
    expect(filterPrimaryOrders(rows, PrimaryOrderFilter.preparation, '').single['id'], order);
    expect(filterPrimaryOrders(rows, PrimaryOrderFilter.shipping, 'second').single['id'], line);
    expect(filterPrimaryOrders(rows, PrimaryOrderFilter.complete, ''), isEmpty);
    expect(filterPrimaryOrders(rows, PrimaryOrderFilter.all, 'no match'), isEmpty);
    expect(filterPrimaryOrders(rows, PrimaryOrderFilter.all, 'test Product'), hasLength(2));
  });
  testWidgets('status and search with more pages at 320px and 2x text', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 640);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      expect(args['operation'], 'primaryOrders');
      if (args['cursor'] != null) {
        expect(args['cursor'], order);
        return {'ownerId': owner, 'testOnly': false,
          'items': [{...fixture(), 'id': line, 'status': 'shipped', 'orderNumber': 'Shipped fixture'}],
          'nextCursor': null};
      }
      return {'ownerId': owner, 'testOnly': false, 'items': [fixture()], 'nextCursor': order};
    });
    await tester.pumpWidget(MaterialApp(
      builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: const TextScaler.linear(2)), child: child!),
      home: const PrimaryOrdersScreen(ownerId: owner, initialFilter: PrimaryOrderFilter.shipping),
    ));
    await tester.pumpAndSettle();
    final list = find.byKey(const ValueKey('orders-list'));
    // The search TextField also contains a horizontal Scrollable. The first
    // descendant is the vertical order list built by the keyed ListView.
    final scroll = find.descendant(of: list, matching: find.byWidgetPredicate(
        (widget) => widget is Scrollable && widget.axisDirection == AxisDirection.down)).first;
    await tester.scrollUntilVisible(find.text('โหลดเพิ่มเติม'), 150, scrollable: scroll);
    await tester.pumpAndSettle();
    expect(find.text('VL-Fixture'), findsNothing);
    final more = find.text('โหลดเพิ่มเติม').hitTestable();
    expect(more, findsOneWidget);
    await tester.tap(more);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Shipped fixture'), 120, scrollable: scroll);
    expect(find.text('Shipped fixture'), findsOneWidget);
    expect(find.text('VL-Fixture'), findsNothing);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
      'case panel saves request only after exact owner reply and withdraws',
      (tester) async {
    final actions = <String>[];
    var status = '';
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      expect(args['orderId'], order);
      final op = args['operation'] as String;
      actions.add(op);
      if (op == 'orderSupportRequest') {
        expect(args['kind'], 'cancel');
        expect(args['reason'], 'ordered_by_mistake');
        status = 'requested';
      }
      if (op == 'orderSupportWithdraw') {
        expect(args['requestId'], line);
        status = 'withdrawn';
      }
      return {
        'ownerId': owner,
        'orderId': order,
        'requestOnly': true,
        'testOnly': false,
        'paymentEnvironment': 'stripe_sandbox',
        'canCancel': status.isEmpty,
        'canReturn': false,
        'items': status.isEmpty
            ? []
            : [
                {
                  'id': line,
                  'kind': 'cancel',
                  'reason': 'ordered_by_mistake',
                  'status': status,
                  'updatedAt': '2026-12-24T00:00:00Z'
                }
              ]
      };
    });
    await tester.pumpWidget(const MaterialApp(
        home: Scaffold(
            body: SingleChildScrollView(
                child: PrimaryOrderSupportPanel(owner: owner, order: order)))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('ขอยกเลิกคำสั่งซื้อ'));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(DropdownButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('สั่งซื้อผิด').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('ส่งคำขอ'));
    await tester.pumpAndSettle();
    expect(find.text('รอรับทราบ'), findsOneWidget);
    await tester.tap(find.text('ถอนคำขอ'));
    await tester.pumpAndSettle();
    expect(find.text('ถอนคำขอแล้ว'), findsOneWidget);
    expect(actions,
        ['orderSupport', 'orderSupportRequest', 'orderSupportWithdraw']);
  });
  testWidgets('renders owned order list and read-only detail', (tester) async {
    final ops = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      ops.add(args['operation'] as String);
      if (args['operation'] == 'primaryOrders')
        return {
          'ownerId': owner,
          'testOnly': false,
          'items': [fixture()],
          'nextCursor': null
        };
      if (args['operation'] == 'orderSupport') {
        expect(args['orderId'], order);
        return {
          'ownerId': owner,
          'orderId': order,
          'testOnly': false,
          'requestOnly': true,
          'paymentEnvironment': 'stripe_sandbox',
          'canCancel': true,
          'canReturn': false,
          'items': []
        };
      }
      expect(args['id'], order);
      return {'ownerId': owner, 'testOnly': false, 'order': fixture()};
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryOrdersScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('VL-Fixture'), findsOneWidget);
    final scroll = find.descendant(
      of: find.byKey(const ValueKey('orders-list')),
      matching: find.byWidgetPredicate((widget) =>
          widget is Scrollable && widget.axisDirection == AxisDirection.down)).first;
    final detail = find.text('ดูรายละเอียด');
    // ensureVisible on its own does not pump the scroll offset before tap.
    await tester.scrollUntilVisible(detail, 140, scrollable: scroll);
    await tester.pumpAndSettle();
    expect(detail.hitTestable(), findsOneWidget);
    await tester.tap(detail.hitTestable());
    await tester.pumpAndSettle();
    expect(find.text('รายละเอียดคำสั่งซื้อ'), findsOneWidget);
    expect(find.text('Test product'), findsOneWidget);
    expect(find.text('ยกเลิกคำสั่งซื้อ'), findsNothing);
    expect(ops, ['primaryOrders', 'primaryOrder', 'orderSupport']);
  });
}
