import 'dart:async';
import 'package:flutter/material.dart';
import 'mobile_auth.dart';
import 'primary_chat.dart' show primaryChatId, chatUuid;
import 'catalog.dart';
import 'public_catalog_image.dart';

class WishlistPage {
  const WishlistPage(this.items, this.cursor);
  final List<Map<String, dynamic>> items;
  final String? cursor;
}

Map<String, dynamic> _map(Object? value) {
  if (value is! Map) throw const FormatException('Invalid wishlist response');
  return Map<String, dynamic>.from(value);
}

bool _text(Object? value) =>
    value is String && value.trim().isNotEmpty && value.length <= 4000;
WishlistPage decodeWishlist(Object? value, String owner) {
  final data = _map(value), raw = data['items'], cursor = data['nextCursor'];
  if (data['ownerId'] != owner ||
      raw is! List ||
      raw.length > 30 ||
      !data.containsKey('nextCursor') ||
      (cursor != null && !primaryChatId(cursor)))
    throw const FormatException('Invalid wishlist page');
  final ids = <String>{}, items = <Map<String, dynamic>>[];
  for (final item in raw) {
    final row = _map(item), id = row['productId'], date = row['savedAt'];
    if (!primaryChatId(id) ||
        !ids.add(id as String) ||
        date is! String ||
        DateTime.tryParse(date) == null ||
        !row.containsKey('product'))
      throw const FormatException('Invalid wishlist item');
    if (row['product'] == null) {
      items.add({'productId': id, 'product': null});
      continue;
    }
    final p = _map(row['product']),
        price = p['priceSatang'],
        media = p['imageMediaId'];
    if (p['id'] != id ||
        !primaryChatId(p['shopId']) ||
        !_text(p['name']) ||
        !_text(p['shopName']) ||
        p['currency'] != 'THB' ||
        price is! String ||
        !RegExp(r'^[0-9]{1,16}$').hasMatch(price) ||
        BigInt.parse(price) > BigInt.from(9007199254740991) ||
        p['inStock'] is! bool ||
        !p.containsKey('imageMediaId') ||
        (media != null && !primaryChatId(media)))
      throw const FormatException('Invalid public product');
    items.add({
      'productId': id,
      'product': {
        'id': id,
        'shopId': p['shopId'],
        'name': p['name'],
        'shopName': p['shopName'],
        'priceSatang': price,
        'inStock': p['inStock'],
        'imageMediaId': media
      }
    });
  }
  if (cursor != null &&
      (items.length != 30 || items.last['productId'] != cursor))
    throw const FormatException('Invalid cursor');
  return WishlistPage(items, cursor as String?);
}

String wishlistMoney(String price) {
  final cents = BigInt.parse(price), hundred = BigInt.from(100);
  final rem = cents % hundred;
  return '฿${cents ~/ hundred}${rem == BigInt.zero ? '' : '.' + rem.toString().padLeft(2, '0')}';
}

class PrimaryWishlistApi {
  const PrimaryWishlistApi();
  Future<Map<String, dynamic>> call(String owner, String requestId, String op,
      [Map<String, dynamic> args = const {}]) async {
    if (!primaryChatId(owner) || !primaryChatId(requestId))
      throw const FormatException('Invalid account');
    final value = await MobileAuth.channel.invokeMapMethod<String, dynamic>(
        'primaryWishlist',
        {'ownerId': owner, 'requestId': requestId, 'operation': op, ...args});
    if (value == null || value['ownerId'] != owner)
      throw const FormatException('Wishlist unavailable');
    return value;
  }

  Future<void> cancel(String id) async {
    try {
      await MobileAuth.channel
          .invokeMethod<void>('cancelPrimaryWishlist', {'requestId': id});
    } catch (_) {}
  }
}

class PrimaryWishlistScreen extends StatefulWidget {
  const PrimaryWishlistScreen(
      {super.key,
      required this.ownerId,
      this.product,
      this.api = const PrimaryWishlistApi()});
  final String ownerId;
  final Product? product;
  final PrimaryWishlistApi api;
  @override
  State<PrimaryWishlistScreen> createState() => _PrimaryWishlistScreenState();
}

class _PrimaryWishlistScreenState extends State<PrimaryWishlistScreen> {
  List<Map<String, dynamic>>? items;
  bool busy = false, error = false;
  String? active;
  int generation = 0;
  @override
  void initState() {
    super.initState();
    unawaited(load());
  }

  @override
  void didUpdateWidget(covariant PrimaryWishlistScreen old) {
    super.didUpdateWidget(old);
    if (old.ownerId != widget.ownerId) {
      generation++;
      if (active != null) unawaited(old.api.cancel(active!));
      active = null;
      items = null;
      busy = false;
      error = false;
      unawaited(load());
    }
  }

  @override
  void dispose() {
    generation++;
    if (active != null) unawaited(widget.api.cancel(active!));
    super.dispose();
  }

  Future<Map<String, dynamic>> request(String owner, int gen, String op,
      [Map<String, dynamic> args = const {}]) async {
    if (!mounted || gen != generation || owner != widget.ownerId)
      throw const FormatException('Account changed');
    final id = chatUuid();
    active = id;
    try {
      final result = await widget.api.call(owner, id, op, args);
      if (!mounted || gen != generation || owner != widget.ownerId)
        throw const FormatException('Account changed');
      return result;
    } finally {
      if (active == id) active = null;
    }
  }

  Future<List<Map<String, dynamic>>> read(String owner, int gen) async {
    final rows = <Map<String, dynamic>>[], seen = <String>{};
    String? cursor;
    for (int i = 0; i < 10; i++) {
      final page = decodeWishlist(
          await request(
              owner, gen, 'list', {if (cursor != null) 'cursor': cursor}),
          owner);
      for (final row in page.items) {
        if (!seen.add(row['productId'] as String))
          throw const FormatException('Repeated item');
        rows.add(row);
      }
      cursor = page.cursor;
      if (cursor == null) return rows;
    }
    throw const FormatException('Too many items');
  }

  Future<void> load() async {
    if (busy) return;
    final owner = widget.ownerId, gen = generation;
    setState(() {
      busy = true;
      error = false;
      items = null;
    });
    try {
      final rows = await read(owner, gen);
      if (mounted && gen == generation) setState(() => items = rows);
    } catch (_) {
      if (mounted && gen == generation) setState(() => error = true);
    } finally {
      if (mounted && gen == generation) setState(() => busy = false);
    }
  }

  Future<void> change(String id, bool saved) async {
    if (busy || items == null || !primaryChatId(id)) return;
    final owner = widget.ownerId, gen = generation;
    setState(() {
      busy = true;
      items = null;
      error = false;
    });
    try {
      final result =
          await request(owner, gen, 'set', {'productId': id, 'saved': saved});
      if (result['productId'] != id || result['saved'] != saved)
        throw const FormatException('Unexpected state');
      final rows = await read(owner, gen);
      if (mounted && gen == generation) setState(() => items = rows);
    } catch (_) {
      if (mounted && gen == generation) setState(() => error = true);
    } finally {
      if (mounted && gen == generation) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final selected = widget.product, rows = items;
    final saved = selected != null &&
        rows?.any((r) => r['productId'] == selected.id) == true;
    return Scaffold(
        appBar: AppBar(title: const Text('รายการโปรด')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          if (busy) const LinearProgressIndicator(),
          if (error) ...[
            const Text('โหลดรายการโปรดไม่สำเร็จ'),
            OutlinedButton(
                onPressed: busy ? null : load, child: const Text('ลองใหม่'))
          ],
          if (selected != null && rows != null)
            Card(
                child: ListTile(
                    title: Text(selected.name),
                    subtitle: Text(selected.price),
                    trailing: IconButton(
                        tooltip:
                            saved ? 'นำออกจากรายการโปรด' : 'เพิ่มในรายการโปรด',
                        icon: Icon(
                            saved ? Icons.favorite : Icons.favorite_border),
                        onPressed:
                            busy ? null : () => change(selected.id, !saved)))),
          if (rows?.isEmpty == true) const Text('ยังไม่มีรายการโปรด'),
          for (final row in rows ?? const <Map<String, dynamic>>[])
            Card(
                child: row['product'] == null
                    ? ListTile(
                        title: const Text('สินค้าไม่พร้อมใช้งาน'),
                        trailing: IconButton(
                            tooltip: 'ลบรายการ',
                            icon: const Icon(Icons.delete_outline),
                            onPressed: busy
                                ? null
                                : () =>
                                    change(row['productId'] as String, false)))
                    : _published(row))
        ]));
  }

  Widget _published(Map<String, dynamic> row) {
    final product = _map(row['product']), media = product['imageMediaId'];
    return ListTile(
        leading: media == null
            ? const Icon(Icons.shopping_bag_outlined)
            : PublicCatalogImage(
                url: 'https://velshop.pages.dev/api/product-media/$media'),
        title: Text(product['name'] as String),
        subtitle: Text(
            '${product['shopName']} · ${wishlistMoney(product['priceSatang'] as String)}${product['inStock'] == true ? '' : ' · สินค้าหมด'}'),
        trailing: IconButton(
            tooltip: 'ลบรายการ',
            icon: const Icon(Icons.delete_outline),
            onPressed:
                busy ? null : () => change(row['productId'] as String, false)));
  }
}
