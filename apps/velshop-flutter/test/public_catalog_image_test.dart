import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/catalog.dart';
import 'package:velshop_flutter/public_catalog_image.dart';

const url =
    'https://velshop.pages.dev/api/product-media/11111111-1111-4111-8111-111111111111';
final png = base64Decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGMMqFjAwMDAwMDAxAADABk8AWwyUid+AAAAAElFTkSuQmCC');
void main() {
  test('strict opaque canonical catalog url and image signature', () {
    expect(canonicalCatalogImage(url), url);
    for (final v in [
      url + '?x=1',
      url.replaceFirst('https', 'http'),
      url.replaceFirst('velshop.pages.dev', 'velshop.pages.dev.example.org'),
      url.replaceFirst('/api/product-media/', '/private/v1/'),
      url.replaceFirst('https://', 'https://user@')
    ]) expect(canonicalCatalogImage(v), isNull);
    expect(validCatalogImageBytes('image/png', png), isTrue);
    expect(validCatalogImageBytes('image/jpeg', png), isFalse);
    expect(validCatalogImageBytes('image/png', Uint8List(10)), isFalse);
  });
  testWidgets('loads canonical only and displays a real decoded image',
      (tester) async {
    int calls = 0;
    Future<Uint8List> load(String s) async {
      expect(s, url);
      calls++;
      return png;
    }

    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PublicCatalogImage(url: url, load: load))));
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsOneWidget);
    expect(calls, 1);
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: PublicCatalogImage(
                url: 'https://other.example/a.png', load: load))));
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsNothing);
    expect(calls, 1);
  });
}
