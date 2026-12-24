import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/catalog.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_wishlist.dart';

const owner = '11111111-1111-4111-8111-111111111111',
    other = '22222222-2222-4222-8222-222222222222',
    product = '33333333-3333-4333-8333-333333333333',
    media = '44444444-4444-4444-8444-444444444444';
Map<String, dynamic> row() => {
      'productId': product,
      'savedAt': '2026-12-24T00:00:00Z',
      'product': {
        'id': product,
        'shopId': other,
        'name': 'Fixture',
        'shopName': 'Fixture store',
        'currency': 'THB',
        'priceSatang': '12345',
        'inStock': true,
        'imageMediaId': null
      }
    };
Map<String, dynamic> page(bool saved, [String account = owner]) => {
      'ownerId': account,
      'items': saved ? [row()] : [],
      'nextCursor': null
    };
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('strict wishlist page and explicit tombstones', () {
    expect(
        decodeWishlist(page(true), owner).items.single['productId'], product);
    expect(wishlistMoney('12345'), '฿123.45');
    expect(
        () => decodeWishlist(page(true, other), owner), throwsFormatException);
    expect(() => decodeWishlist({...page(true), 'nextCursor': product}, owner),
        throwsFormatException);
    final bad = row();
    (bad['product'] as Map)['id'] = other;
    expect(
        () => decodeWishlist({
              ...page(true),
              'items': [bad]
            }, owner),
        throwsFormatException);
    expect(
        decodeWishlist({
          ...page(true),
          'items': [
            {...row(), 'product': null}
          ]
        }, owner)
            .items
            .single['product'],
        null);
  });
  testWidgets('ambiguous state mutation does not toggle access across accounts',
      (tester) async {
    bool saved = false;
    int writes = 0;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (c) async {
      if (c.method == 'cancelPrimaryWishlist') return null;
      expect(c.method, 'primaryWishlist');
      final a = Map<String, dynamic>.from(c.arguments as Map);
      expect(a['ownerId'], owner);
      if (a['operation'] == 'list') return page(saved);
      expect(a['operation'], 'set');
      expect(a['productId'], product);
      saved = a['saved'] as bool;
      writes++;
      if (writes == 1) throw PlatformException(code: 'UNAVAILABLE');
      return {'ownerId': owner, 'productId': product, 'saved': saved};
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryWishlistScreen(
            ownerId: owner, product: Product('Fixture', 12345, id: product))));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('เพิ่มในรายการโปรด'));
    await tester.pumpAndSettle();
    expect(find.text('โหลดรายการโปรดไม่สำเร็จ'), findsOneWidget);
    expect(find.byTooltip('นำออกจากรายการโปรด'), findsNothing);
    expect(writes, 1);
    await tester.tap(find.text('ลองใหม่'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('นำออกจากรายการโปรด'), findsOneWidget);
    expect(writes, 1);
    await tester.tap(find.byTooltip('นำออกจากรายการโปรด'));
    await tester.pumpAndSettle();
    expect(find.text('ยังไม่มีรายการโปรด'), findsOneWidget);
    expect(writes, 2);
  });
}
