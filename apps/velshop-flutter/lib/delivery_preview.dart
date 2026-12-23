import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'primary_commerce.dart';

Map<String, dynamic> verifyDeliveryPreview(
    Map<String, dynamic> raw, Map<String, String> choices) {
  final id = RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
  final money = RegExp(r'^\d{1,15}\.\d{2}$');
  BigInt cents(Object? value) {
    if (value is! String || !money.hasMatch(value))
      throw const FormatException('Invalid money');
    return BigInt.parse(value.replaceAll('.', ''));
  }

  void require(bool ok) {
    if (!ok) throw const FormatException('Invalid delivery preview');
  }

  require(raw['previewOnly'] == true &&
      raw['checkoutReady'] == false &&
      raw['quoteId'] == null &&
      raw.containsKey('quoteId') &&
      raw['expiresAt'] == null &&
      raw.containsKey('expiresAt') &&
      raw['testOnly'] == false &&
      raw['currency'] == 'THB' &&
      raw['method'] == 'buyer_selected_carrier');
  final subtotal = cents(raw['subtotal']);
  final shops = raw['shops'];
  require(shops is List && shops.isNotEmpty && shops.length <= 100);
  final seen = <String>{};
  final selected = <String, String>{};
  var shipping = BigInt.zero;
  for (final item in shops as List) {
    require(item is Map);
    final shop = item as Map;
    final key = shop['shopId'];
    require(key is String &&
        id.hasMatch(key) &&
        seen.add(key) &&
        shop['shopName'] is String);
    final options = shop['options'];
    require(options is List && options.isNotEmpty && options.length <= 40);
    final offered = <String, BigInt>{};
    for (final value in options as List) {
      require(value is Map);
      final o = value as Map;
      final offer = o['offerId'];
      require(offer is String &&
          id.hasMatch(offer) &&
          !offered.containsKey(offer) &&
          o['testOnly'] == false &&
          o['carrierName'] is String &&
          o['serviceName'] is String &&
          o['minDays'] is int &&
          o['maxDays'] is int &&
          (o['minDays'] as int) >= 1 &&
          (o['maxDays'] as int) >= (o['minDays'] as int) &&
          (o['maxDays'] as int) <= 60);
      offered[offer as String] = cents(o['fee']);
    }
    require(shop.containsKey('selectedOfferId'));
    final choice = shop['selectedOfferId'];
    if (choice != null) {
      require(choice is String && offered.containsKey(choice));
      selected[key as String] = choice as String;
      shipping += offered[choice]!;
    }
  }
  require(selected.length == choices.length &&
      selected.entries.every((e) => choices[e.key] == e.value));
  if (selected.length == seen.length) {
    final discount = cents(raw['discount']), total = cents(raw['total']);
    require(cents(raw['shippingTotal']) == shipping &&
        discount < BigInt.from(100) &&
        total == subtotal + shipping - discount &&
        total % BigInt.from(100) == BigInt.zero);
  } else {
    require(raw['shippingTotal'] == null &&
        raw['discount'] == null &&
        raw['total'] == null);
  }
  return raw;
}

class DeliveryPreviewScreen extends StatefulWidget {
  const DeliveryPreviewScreen(
      {super.key,
      this.cartIds,
      this.buyNow,
      this.api = const PrimaryCommerce()});
  final List<String>? cartIds;
  final Map<String, dynamic>? buyNow;
  final PrimaryCommerce api;
  @override
  State<DeliveryPreviewScreen> createState() => _DeliveryPreviewState();
}

class _DeliveryPreviewState extends State<DeliveryPreviewScreen> {
  List<Map<String, dynamic>> addresses = [], shops = [];
  Map<String, String> choices = {};
  Map<String, dynamic>? quote;
  String? address, error;
  bool busy = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
      quote = null;
    });
    try {
      final data = await widget.api.call('addresses');
      final next = (data['items'] as List)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      if (mounted)
        setState(() {
          addresses = next;
          if (!addresses.any((e) => e['id'] == address)) {
            address =
                addresses.isEmpty ? null : addresses.first['id'] as String;
            choices = {};
            shops = [];
          }
        });
    } catch (_) {
      if (mounted) setState(() => error = 'โหลดที่อยู่ไม่ได้');
    } finally {
      if (mounted) setState(() => busy = false);
    }
    if (mounted && address != null && error == null) await preview();
  }

  Future<void> preview() async {
    if (busy || address == null) return;
    setState(() {
      busy = true;
      error = null;
      quote = null;
    });
    try {
      final result = await widget.api.call('deliveryPreview', {
        'addressId': address,
        if (widget.cartIds != null) 'cartItemIds': widget.cartIds,
        if (widget.buyNow != null) 'buyNow': widget.buyNow,
        'selections': [
          for (final e in choices.entries) {'shopId': e.key, 'offerId': e.value}
        ]
      });
      final verified = verifyDeliveryPreview(result, choices);
      if (mounted)
        setState(() {
          quote = verified;
          shops = (verified['shops'] as List)
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
        });
    } catch (e) {
      if (mounted)
        setState(() {
          shops = [];
          quote = null;
          error = e is PlatformException &&
                  ['NO_DELIVERY_OFFERS', 'DESTINATION_UNSUPPORTED']
                      .contains(e.code)
              ? 'ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้'
              : 'ยังไม่สามารถตรวจสอบค่าจัดส่งได้ กรุณาลองใหม่';
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('ตรวจสอบค่าจัดส่ง')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('เลือกขนส่งด้วยตัวเอง ยอดจากเซิร์ฟเวอร์ยังไม่ใช่คำสั่งซื้อ'),
        if (busy) const LinearProgressIndicator(),
        if (addresses.isEmpty) const Text('กรุณาเพิ่มที่อยู่จัดส่ง'),
        for (final a in addresses)
          RadioListTile<String>(
              value: a['id'] as String,
              groupValue: address,
              onChanged: busy
                  ? null
                  : (v) {
                      setState(() {
                        address = v;
                        choices = {};
                        shops = [];
                        quote = null;
                      });
                      preview();
                    },
              title: Text(
                  [a['recipientName'], a['line1'], a['province']].join(' '))),
        OutlinedButton(
            onPressed: busy
                ? null
                : () async {
                    await Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) =>
                            const PrimaryCommerceScreen(addresses: true)));
                    if (mounted) load();
                  },
            child: const Text('จัดการที่อยู่')),
        if (error != null) ...[
          Text(error!, style: const TextStyle(color: Colors.red)),
          OutlinedButton(
              onPressed: busy
                  ? null
                  : () {
                      choices = {};
                      load();
                    },
              child: const Text('ลองใหม่'))
        ],
        for (final shop in shops) ...[
          Text(shop['shopName'].toString(),
              style: Theme.of(context).textTheme.titleMedium),
          for (final offer in shop['options'] as List)
            RadioListTile<String>(
                value: offer['offerId'] as String,
                groupValue: choices[shop['shopId']],
                onChanged: busy
                    ? null
                    : (v) {
                        if (v == null) return;
                        setState(() {
                          choices = {...choices, shop['shopId'] as String: v};
                          quote = null;
                        });
                        preview();
                      },
                title: Text(
                    [offer['carrierName'], offer['serviceName']].join(' · ')),
                subtitle: Text([offer['minDays'], offer['maxDays']].join('–') +
                    ' วัน · ฿' +
                    offer['fee'].toString()))
        ],
        if (quote != null && !busy) ...[
          Text('ค่าสินค้า (ไม่รวมส่ง) ฿' + quote!['subtotal'].toString()),
          if (quote!['total'] != null) ...[
            Text('ค่าส่ง ฿' + quote!['shippingTotal'].toString()),
            Text('ส่วนลดปัดเศษ ฿' + quote!['discount'].toString()),
            Text('ยอดรวมโดยประมาณ ฿' + quote!['total'].toString())
          ] else
            const Text('เลือกขนส่งให้ครบทุกร้าน')
        ],
        const FilledButton(onPressed: null, child: Text('ยังไม่เปิดชำระเงิน'))
      ]));
}
