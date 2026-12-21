import 'dart:convert';
import 'dart:io';

class Product {
  const Product(this.name, this.satang);
  final String name;
  final int satang;
  String get price =>
      '฿${satang ~/ 100}.${(satang % 100).toString().padLeft(2, '0')}';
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
        base.hasFragment) return null;
    return base.resolve('/api/v1/catalog/products').replace(queryParameters: {
      'limit': '24',
      if (query.trim().isNotEmpty) 'q': query.trim(),
    });
  }

  static List<Product> decode(String payload) {
    final body = jsonDecode(payload);
    if (body is! Map || body['success'] != true || body['data'] is! List) {
      throw const FormatException('Unexpected catalog response');
    }
    return [
      for (final item in body['data'] as List)
        if (item is Map &&
            item['isAvailable'] is bool &&
            item['currency'] == 'THB' &&
            item['name'] is String &&
            item['price'] is num &&
            (item['price'] as num).isFinite &&
            (item['price'] as num) >= 0 &&
            (item['price'] as num) <= 1000000000)
          Product(
              item['name'] as String, ((item['price'] as num) * 100).round()),
    ];
  }

  Future<List<Product>> search(String query) async {
    final uri = endpoint(query);
    if (uri == null)
      throw const FormatException('Missing HTTPS catalog origin');
    final http = HttpClient()..connectionTimeout = const Duration(seconds: 8);
    try {
      final request =
          await http.getUrl(uri).timeout(const Duration(seconds: 8));
      request.followRedirects = false;
      request.headers.set('accept', 'application/json');
      final response =
          await request.close().timeout(const Duration(seconds: 8));
      if (response.statusCode != 200)
        throw const FormatException('Catalog unavailable');
      final payload = await utf8.decoder
          .bind(response)
          .join()
          .timeout(const Duration(seconds: 8));
      return decode(payload);
    } finally {
      http.close(force: true);
    }
  }
}
