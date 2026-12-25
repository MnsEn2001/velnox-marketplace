import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_reorder.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const owner = '11111111-1111-4111-8111-111111111111';
  const order = '22222222-2222-4222-8222-222222222222';
  const request = '33333333-3333-4333-8333-333333333333';
  Map<String, dynamic> value(String r) => {
        'owner': owner,
        'orderId': order,
        'requestId': r,
        'cartOnly': true,
        'alreadyApplied': false,
        'addedLines': 2,
        'addedUnits': 3,
      };
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('receipt only cart and exact request', () {
    expect(
        decodeReorder(value(request), owner, order, request)['addedUnits'], 3);
    expect(() => decodeReorder(value(request), owner, order, order),
        throwsFormatException);
    expect(
        () => decodeReorder(
            {...value(request), 'cartOnly': false}, owner, order, request),
        throwsFormatException);
  });
  testWidgets('buy again retries request, shows cart only receipt',
      (tester) async {
    var calls = 0;
    String? actualRequest;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      expect(call.method, 'primaryReorder');
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['owner'], owner);
      expect(args['orderId'], order);
      actualRequest ??= args['requestId'] as String;
      expect(args['requestId'], actualRequest);
      calls++;
      if (calls == 1) throw PlatformException(code: 'CART_UNAVAILABLE');
      return value(actualRequest!);
    });
    await tester.pumpWidget(const MaterialApp(
        home: Scaffold(body: PrimaryReorderCard(owner: owner, order: order))));
    await tester.tap(find.text('ซื้ออีกครั้ง'));
    await tester.pumpAndSettle();
    expect(find.textContaining('ยังไม่ได้เพิ่มรายการใด'), findsOneWidget);
    await tester.tap(find.text('ซื้ออีกครั้ง'));
    await tester.pumpAndSettle();
    expect(find.text('เพิ่มสินค้าเข้ารถเข็นแล้ว 3 ชิ้น'), findsOneWidget);
    expect(find.text('ดูรถเข็น'), findsOneWidget);
    expect(calls, 2);
  });
}
