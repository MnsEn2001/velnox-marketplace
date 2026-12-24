import 'package:velshop_flutter/catalog.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/main.dart';

void main() {
  test('catalog endpoint is HTTPS and encodes user query as data', () {
    expect(Catalog('http://example.com').endpoint('a'), isNull);
    expect(Catalog('https://example.com/path').endpoint('a'), isNull);
    final uri = Catalog('https://example.com').endpoint('เสื้อ&limit=999')!;
    expect(uri.path, '/api/products/catalog');
    expect(uri.queryParameters,
        {'limit': '24', 'offset': '0', 'q': 'เสื้อ&limit=999'});
  });
  test('public catalog rejects malformed products and uses satang', () {
    final result = Catalog.decode('{"success":true,"data":{"total":3,"items":['
        '{"id":"1","status":"published","inventory":{"available":0},"currency":"THB","name":"เสื้อ","price":12.50},'
        '{"id":"2","status":"draft","currency":"THB","name":"ร่าง","price":1000},'
        '{"id":"3","status":"published","currency":"THB","name":"ผิด","price":"1"}]}}');
    expect(result.single.price, '฿12.50');
    expect(result.single.available, false);
    expect(result.single.id, '1');
    expect(Catalog.decode('{"success":true,"data":{"total":0,"items":[]}}'),
        isEmpty);
    expect(() => Catalog.decode('{"success":true,"data":[]}'),
        throwsFormatException);
  });
  testWidgets('no origin means no demo and search is off', (tester) async {
    await tester.pumpWidget(const VelShop());
    expect(find.text('ยังไม่ได้เชื่อมแค็ตตาล็อก'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
  });
  testWidgets('browse and submit a query to the real entry point',
      (tester) async {
    final queries = <String>[];
    await tester.pumpWidget(VelShop(search: (q) async {
      queries.add(q);
      return [Product(q.isEmpty ? 'เสื้อ' : q, 1250)];
    }));
    await tester.pumpAndSettle();
    expect(find.text('เสื้อ'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'กางเกง');
    await tester.tap(find.byTooltip('ค้นหา'));
    await tester.pumpAndSettle();
    expect(queries, ['', 'กางเกง']);
    expect(find.widgetWithText(ListTile, 'กางเกง'), findsOneWidget);
  });
  for (final width in [320.0, 390.0, 768.0]) {
    testWidgets('market fits width ${width.toInt()} logical pixels',
        (tester) async {
      tester.view.devicePixelRatio = 1.0;
      tester.view.physicalSize = Size(width, 800);
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(VelShop(
          search: (_) async => const [
                Product('สินค้าทดสอบชื่อยาวสำหรับหน้าจอมือถือ', 19900,
                    id: 'qa-1', shopName: 'ร้านตัวอย่าง', available: false),
              ]));
      await tester.pumpAndSettle();
      expect(find.text('ร้านตัวอย่าง · สินค้าหมด'), findsOneWidget);
      expect(find.text('฿199'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
}
