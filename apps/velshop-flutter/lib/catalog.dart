import 'dart:convert';
import 'dart:io';

const publicCatalogOrigin =
    'https://velnox-api.ma0979354966-js91934.workers.dev';

class Product {
  const Product(this.name, this.satang,
      {this.id = '', this.shopId = '', this.shopName = '', this.available, this.category = '', this.imageUrl});
  final String name, id, shopId, shopName, category;
  final int satang;
  final bool? available;
  final String? imageUrl;
  String get price => satang % 100 == 0
      ? '฿${satang ~/ 100}'
      : '฿${satang ~/ 100}.${(satang % 100).toString().padLeft(2, '0')}';
}

/// Only server-issued opaque image URLs from the canonical published-media gateway.
String? canonicalCatalogImage(Object? value) {
  if (value is! String) return null;
  final u=Uri.tryParse(value);
  if (u == null || u.scheme!='https'||u.host!='velshop.pages.dev'||u.hasPort||u.userInfo.isNotEmpty||u.hasQuery||u.hasFragment||
      !RegExp(r'^/api/product-media/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$').hasMatch(u.path)||u.toString()!=value) return null;
  return value;
}

class Catalog {
  Catalog(String origin) : origin = Uri.tryParse(origin);
  final Uri? origin;
  Uri? endpoint(String query) {
    final base = origin;
    if (base == null ||
        base.scheme != 'https' ||
        base.host.isEmpty ||
        base.userInfo.isNotEmpty ||
        !['', '/'].contains(base.path) ||
        base.hasQuery ||
        base.hasFragment) {
      return null;
    }
    return base.resolve('/api/products/catalog').replace(queryParameters: {
      'limit': '24',
      'offset': '0',
      if (query.trim().isNotEmpty) 'q': query.trim(),
    });
  }

  static List<Product> decode(String payload) {
    final body = jsonDecode(payload);
    if (body is! Map || body['success'] != true || body['data'] is! Map) {
      throw const FormatException('Unexpected catalog response');
    }
    final data = body['data'] as Map;
    final items = data['items'];
    if (items is! List || data['total'] is! int || data['total'] < 0) {
      throw const FormatException('Unexpected catalog page');
    }
    final products = <Product>[];
    for (final item in items) {
      if (item is! Map ||
          item['id'] is! String ||
          (item['id'] as String).isEmpty ||
          item['name'] is! String ||
          item['currency'] != 'THB' ||
          item['status'] != 'published' ||
          item['price'] is! num) {
        continue;
      }
      final price = item['price'] as num;
      if (!price.isFinite || price < 0 || price > 1000000000) continue;
      final stock = item['inventory'] is Map
          ? (item['inventory'] as Map)['available']
          : null;
      products.add(Product(item['name'] as String, (price * 100).round(),
          id: item['id'] as String,
          shopId: item['shopId'] is String ? item['shopId'] as String : '',
          shopName:
              item['shopName'] is String ? item['shopName'] as String : '',
          category: item['categorySlug'] is String
              ? item['categorySlug'] as String
              : '',
          available: stock is int && stock >= 0 ? stock > 0 : null,
          imageUrl: item['primaryImage'] is Map ? canonicalCatalogImage((item['primaryImage'] as Map)['url']) : null));
    }
    return products;
  }

  Future<List<Product>> search(String query) async {
    final uri = endpoint(query);
    if (uri == null) {
      throw const FormatException('Missing HTTPS catalog origin');
    }
    final http = HttpClient()..connectionTimeout = const Duration(seconds: 8);
    try {
      final request =
          await http.getUrl(uri).timeout(const Duration(seconds: 8));
      request.followRedirects = false;
      request.headers.set('accept', 'application/json');
      final response =
          await request.close().timeout(const Duration(seconds: 8));
      if (response.statusCode != 200) {
        throw const FormatException('Catalog unavailable');
      }
      final bytes = <int>[];
      await for (final chunk in response.timeout(const Duration(seconds: 8))) {
        if (bytes.length + chunk.length > 2 * 1024 * 1024) {
          throw const FormatException('Catalog too large');
        }
        bytes.addAll(chunk);
      }
      return decode(utf8.decode(bytes));
    } finally {
      http.close(force: true);
    }
  }
}
