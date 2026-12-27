import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'primary_commerce.dart';
import 'catalog.dart';
import 'public_catalog_image.dart';

Map<String, dynamic> verifyDeliveryPreview(
    Map<String, dynamic> raw, Map<String, String> choices,
    {bool testOnly = false}) {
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
      raw['testOnly'] == testOnly &&
      (!testOnly || raw['shippingEnvironment'] == 'simulation') &&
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
    require(options is List &&
        options.length <= 40 &&
        (options.isNotEmpty || shop['deliveryAvailable'] == false) &&
        (!shop.containsKey('deliveryAvailable') ||
            shop['deliveryAvailable'] == options.isNotEmpty));
    final offered = <String, BigInt>{};
    for (final value in options as List) {
      require(value is Map);
      final o = value as Map;
      final offer = o['offerId'];
      require(offer is String &&
          id.hasMatch(offer) &&
          !offered.containsKey(offer) &&
          o['testOnly'] == testOnly &&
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

Map<String, dynamic> verifyPrimaryCheckoutOrder(Map<String, dynamic> value,
    {String? expectedId, int? expectedAmountSatang}) {
  final id = value['id'], amount = value['amountSatang'];
  if (value['testOnly'] != true ||
      value['paymentEnvironment'] != 'stripe_sandbox' ||
      value['currency'] != 'THB' ||
      id is! String ||
      !RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$').hasMatch(id) ||
      (expectedId != null && expectedId != id) ||
      amount is! int ||
      amount < 100 ||
      amount > 99999900 ||
      amount % 100 != 0 ||
      (expectedAmountSatang != null && amount != expectedAmountSatang) ||
      !['reserved', 'open', 'processing', 'paid', 'expired', 'failed']
          .contains(value['status'])) {
    throw const FormatException('Invalid payment batch');
  }
  return {
    for (final k in [
      'id',
      'amountSatang',
      'status',
      'currency',
      'testOnly',
      'paymentEnvironment'
    ])
      k: value[k]
  };
}

int confirmedCheckoutSatang(Object? value) {
  if (value is! String || !RegExp(r'^\d{1,6}\.00$').hasMatch(value)) {
    throw const FormatException('Invalid confirmed total');
  }
  final amount = int.parse(value.replaceAll('.', ''));
  if (amount < 100 || amount > 99999900)
    throw const FormatException('Invalid confirmed total');
  return amount;
}

bool testPurchaseReady(Map<String, dynamic> v) =>
    v['enabled'] == true &&
    v['testOnly'] == true &&
    v['currency'] == 'THB' &&
    v['shippingEnvironment'] == 'simulation' &&
    v['paymentEnvironment'] == 'stripe_sandbox' &&
    v['fulfillable'] == false &&
    v['ownerId'] is String &&
    RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
        .hasMatch(v['ownerId']);

Map<String, dynamic> verifyTestPurchase(
    Map<String, dynamic> value, String owner, int amount,
    {String? batch}) {
  if (value['shippingEnvironment'] != 'simulation' ||
      value['fulfillable'] != false ||
      value['ownerId'] != owner ||
      value['checkoutUrl'] != null ||
      DateTime.tryParse(value['expiresAt'].toString()) == null) {
    throw const FormatException('Invalid simulated test purchase');
  }
  return verifyPrimaryCheckoutOrder(value,
      expectedId: batch, expectedAmountSatang: amount);
}

class CheckoutReviewLine {
  const CheckoutReviewLine(
      {required this.name,
      required this.quantity,
      required this.priceSatang,
      this.shopName = '',
      this.imageUrl});
  final String name, shopName;
  final int quantity, priceSatang;
  final String? imageUrl;
  static CheckoutReviewLine? fromCart(Map<String, dynamic> row) {
    final price = num.tryParse(row['priceSnapshot'].toString());
    final qty = row['quantity'];
    final name = row['productName'];
    if (price == null ||
        !price.isFinite ||
        price < 0 ||
        price > 100000000 ||
        qty is! int ||
        qty < 1 ||
        qty > 99 ||
        name is! String ||
        name.trim().isEmpty) return null;
    return CheckoutReviewLine(
        name: row['variantName'] is String && (row['variantName'] as String).isNotEmpty
            ? '$name · ${row['variantName']}' : name,
        quantity: qty,
        priceSatang: (price * 100).round(),
        shopName: row['shopName'] is String ? row['shopName'] as String : '',
        imageUrl: canonicalCatalogImage(row['productImageUrl'] ?? row['imageUrl']));
  }
}

String reviewMoney(int cents) => cents % 100 == 0
    ? '฿${cents ~/ 100}'
    : '฿${cents ~/ 100}.${(cents % 100).toString().padLeft(2, '0')}';

class DeliveryPreviewScreen extends StatefulWidget {
  const DeliveryPreviewScreen(
      {super.key,
      required this.ownerId,
      this.cartIds,
      this.buyNow,
      this.displayLines = const [],
      this.api = const PrimaryCommerce()});
  final String ownerId;
  final List<String>? cartIds;
  final Map<String, dynamic>? buyNow;
  final List<CheckoutReviewLine> displayLines;
  final PrimaryCommerce api;
  @override
  State<DeliveryPreviewScreen> createState() => _DeliveryPreviewState();
}

class _DeliveryPreviewState extends State<DeliveryPreviewScreen> {
  List<Map<String, dynamic>> addresses = [], shops = [];
  Map<String, String> choices = {};
  Map<String, dynamic>? quote;
  String? address, error;
  bool busy = false, ready = false, consent = false, testDelivery = false;
  String? confirmedQuote, pending;
  Map<String, dynamic>? order;
  late final String owner = widget.ownerId;
  Future<Map<String, dynamic>> call(String op,
          [Map<String, dynamic> args = const {}]) =>
      widget.api.call(op, {...args, 'ownerId': owner});
  String? testOwner;
  bool testConsent = false;
  Map<String, dynamic>? testBatch;
  String? repeatTestBatchId;
  bool get locked =>
      pending != null ||
      order != null ||
      testBatch != null ||
      repeatTestBatchId != null;
  Future<void> repeatTest() async {
    final owner = testOwner, prior = testBatch;
    if (busy ||
        owner == null ||
        prior == null ||
        !['paid', 'expired', 'failed'].contains(prior['status'])) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final verified = verifyTestPurchase(
          await call('testPurchaseReceipt', {
            'ownerId': owner,
            'batchId': prior['id'],
            'expectedAmountSatang': prior['amountSatang']
          }),
          owner,
          prior['amountSatang'] as int,
          batch: prior['id'] as String);
      if (!['paid', 'expired', 'failed'].contains(verified['status']))
        throw StateError('Unresolved test');
      if (mounted)
        setState(() {
          repeatTestBatchId = verified['id'] as String;
          testBatch = null;
          testConsent = false;
        });
    } catch (_) {
      if (mounted)
        setState(
            () => error = 'ยังยืนยันรายการเดิมไม่ได้ กรุณาลองตรวจสอบอีกครั้ง');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> testReadiness() async {
    if (!mounted || busy || !testDelivery) return;
    setState(() {
      busy = true;
      testOwner = null;
      testConsent = false;
    });
    try {
      final v = await call('testPurchaseStatus');
      if (mounted && testDelivery && testPurchaseReady(v))
        setState(() => testOwner = v['ownerId']);
    } catch (_) {
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> testPay() async {
    final owner = testOwner, prior = testBatch;
    if (busy ||
        !testDelivery ||
        owner == null ||
        (!testConsent && prior == null)) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (prior != null) {
        final next = verifyTestPurchase(
            await call('testPurchaseReceipt', {
              'ownerId': owner,
              'batchId': prior['id'],
              'expectedAmountSatang': prior['amountSatang']
            }),
            owner,
            prior['amountSatang'] as int,
            batch: prior['id'] as String);
        if (mounted) setState(() => testBatch = next);
        return;
      }
      final amount = confirmedCheckoutSatang(quote?['total']);
      final issued = verifyTestPurchase(
          await call('testPurchaseIssue', {
            'ownerId': owner,
            'addressId': address,
            if (widget.cartIds != null) 'cartItemIds': widget.cartIds,
            if (widget.buyNow != null) 'buyNow': widget.buyNow,
            'selections': [
              for (final e in choices.entries)
                {'shopId': e.key, 'offerId': e.value}
            ],
            'confirmSimulation': true,
            'confirmedAmountSatang': amount,
            if (repeatTestBatchId != null) 'repeatOf': repeatTestBatchId
          }),
          owner,
          amount);
      if (!mounted) return;
      final next = ['reserved', 'open'].contains(issued['status'])
          ? verifyTestPurchase(
              await call('testPurchaseStart', {
                'ownerId': owner,
                'batchId': issued['id'],
                'expectedAmountSatang': amount,
                'confirmSimulation': true
              }),
              owner,
              amount,
              batch: issued['id'] as String)
          : issued;
      if (mounted)
        setState(() {
          testBatch = next;
          repeatTestBatchId = null;
        });
    } catch (_) {
      if (mounted)
        setState(() => error =
            'ยังไม่สามารถตรวจสอบรายการทดสอบได้ กรุณาลองรายการเดิมอีกครั้ง');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> reopenTest() async {
    final owner = testOwner, prior = testBatch;
    if (busy ||
        owner == null ||
        prior == null ||
        prior['status'] != 'open' ||
        !testDelivery) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final next = verifyTestPurchase(
          await call('testPurchaseStart', {
            'ownerId': owner,
            'batchId': prior['id'],
            'expectedAmountSatang': prior['amountSatang'],
            'confirmSimulation': true
          }),
          owner,
          prior['amountSatang'] as int,
          batch: prior['id'] as String);
      if (mounted) setState(() => testBatch = next);
    } catch (_) {
      if (mounted)
        setState(() => error = 'ยังเปิดรายการทดสอบเดิมไม่ได้ กรุณาลองใหม่');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> readiness() async {
    if (!mounted || busy) return;
    setState(() {
      busy = true;
      ready = false;
    });
    try {
      final v = await call('checkoutStatus');
      if (mounted)
        setState(() => ready = v['enabled'] == true &&
            v['realRatesAvailable'] == true &&
            v['testOnly'] == true &&
            v['currency'] == 'THB' &&
            v['paymentEnvironment'] == 'stripe_sandbox');
    } catch (_) {
      if (mounted) setState(() => ready = false);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> pay() async {
    if (busy || !ready || !consent || testDelivery) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (order != null && !['open', 'reserved'].contains(order!['status'])) {
        final amount = confirmedCheckoutSatang(quote?['total']);
        final next = verifyPrimaryCheckoutOrder(
            await call('checkoutOrder',
                {'batchId': order!['id'], 'expectedAmountSatang': amount}),
            expectedId: order!['id'] as String,
            expectedAmountSatang: amount);
        if (mounted) setState(() => order = next);
      } else if (pending != null || confirmedQuote != null) {
        pending ??= confirmedQuote;
        final amount = confirmedCheckoutSatang(quote?['total']);
        final next = verifyPrimaryCheckoutOrder(
            await call('checkoutStart', {
              'quoteId': pending,
              'acceptPaymentTestOnly': true,
              'expectedAmountSatang': amount,
              if (order != null) 'expectedBatchId': order!['id']
            }),
            expectedId: order?['id'] as String?,
            expectedAmountSatang: amount);
        if (mounted) setState(() => order = next);
      } else if (address != null && quote?['total'] != null) {
        final r = await call('checkoutQuote', {
          'addressId': address,
          if (widget.cartIds != null) 'cartItemIds': widget.cartIds,
          if (widget.buyNow != null) 'buyNow': widget.buyNow,
          'selections': [
            for (final e in choices.entries)
              {'shopId': e.key, 'offerId': e.value}
          ],
          'acceptPaymentTestOnly': true
        });
        final id = r['quoteId'],
            expires = DateTime.tryParse(r['expiresAt'].toString());
        final now = DateTime.now();
        if (r['paymentTestOnly'] != true ||
            r['paymentEnvironment'] != 'stripe_sandbox' ||
            r['checkoutReady'] != true ||
            r['previewOnly'] != false ||
            id is! String ||
            !RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
                .hasMatch(id) ||
            expires == null ||
            !expires.isAfter(now) ||
            expires.isAfter(now.add(const Duration(seconds: 310)))) {
          throw const FormatException('Invalid quote');
        }
        final checked = verifyDeliveryPreview({
          ...r,
          'previewOnly': true,
          'checkoutReady': false,
          'quoteId': null,
          'expiresAt': null
        }, choices);
        confirmedCheckoutSatang(checked['total']);
        if (mounted)
          setState(() {
            confirmedQuote = id;
            quote = checked;
          });
      }
    } catch (_) {
      if (mounted)
        setState(() => error =
            'ยังไม่สามารถตรวจสอบรายการนี้ได้ กรุณาลองรายการเดิมอีกครั้ง');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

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
      confirmedQuote = null;
      testConsent = false;
    });
    try {
      final data = await call('addresses');
      final next = (data['items'] as List)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      if (mounted)
        setState(() {
          addresses = next;
          if (!addresses.any((e) => e['id'] == address)) {
            final primary = addresses.where((a) => a['isDefault'] == true);
            address = addresses.isEmpty ? null :
                (primary.isEmpty ? addresses.first : primary.first)['id'] as String;
            choices = {};
            shops = [];
          }
        });
    } catch (_) {
      if (mounted)
        setState(() {
          addresses = [];
          address = null;
          choices = {};
          shops = [];
          ready = false;
          error = 'โหลดที่อยู่ไม่ได้';
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
    if (mounted && address != null && error == null) await preview();
    if (mounted) await readiness();
  }

  Future<void> preview() async {
    if (busy || address == null) return;
    setState(() {
      busy = true;
      error = null;
      quote = null;
      confirmedQuote = null;
      testConsent = false;
    });
    try {
      final input = <String, dynamic>{
        'addressId': address,
        if (widget.cartIds != null) 'cartItemIds': widget.cartIds,
        if (widget.buyNow != null) 'buyNow': widget.buyNow,
        'selections': [
          for (final e in choices.entries) {'shopId': e.key, 'offerId': e.value}
        ]
      };
      Map<String, dynamic> result;
      try {
        result = await call(
            testDelivery ? "testDeliveryReview" : "deliveryReview", input);
      } on PlatformException catch (e) {
        if (testDelivery ||
            !["MARKETPLACE_NOT_READY", "NOT_FOUND", "UNAVAILABLE"]
                .contains(e.code)) rethrow;
        result = await call("deliveryPreview", input);
      }
      final verified =
          verifyDeliveryPreview(result, choices, testOnly: testDelivery);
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
      appBar: AppBar(title: const Text('ทำการสั่งซื้อ')),
      body: ListView(key: const ValueKey('delivery-preview-list'),
          padding: const EdgeInsets.all(16), children: [
        const Text('ที่อยู่จัดส่ง',
            style: TextStyle(fontWeight: FontWeight.w600)),
        if (busy) const LinearProgressIndicator(),
        if (addresses.isEmpty) const Text('กรุณาเพิ่มที่อยู่จัดส่ง'),
        for (final a in addresses)
          RadioListTile<String>(
              value: a['id'] as String,
              groupValue: address,
              onChanged: busy || locked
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
              title: Text([
                a['recipientName'], a['line1'], a['line2'], a['subdistrict'],
                a['district'], a['province'], a['postalCode']
              ].where((x) => x != null && x.toString().isNotEmpty).join(' ')),
              subtitle: a['isDefault'] == true ? const Text('ที่อยู่หลัก') : null),
        OutlinedButton(
            onPressed: busy || locked
                ? null
                : () async {
                    await Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => PrimaryCommerceScreen(
                            addresses: true, ownerId: owner)));
                    if (mounted) load();
                  },
            child: const Text('จัดการที่อยู่')),
        const SizedBox(height: 12),
        if (widget.displayLines.isNotEmpty)
          Card(
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                const Padding(
                    padding: EdgeInsets.all(12),
                    child: Text('สินค้าที่สั่งซื้อ',
                        style: TextStyle(fontWeight: FontWeight.w600))),
                for (final row in widget.displayLines)
                  ListTile(
                      leading: row.imageUrl == null
                          ? const Icon(Icons.shopping_bag_outlined)
                          : PublicCatalogImage(url: row.imageUrl!),
                      title: Text(row.name),
                      subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(row.shopName.isEmpty ? '× ${row.quantity}'
                            : '${row.shopName} · × ${row.quantity}'),
                          Text(reviewMoney(row.priceSatang * row.quantity),
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        ],
                      ))
              ])),
        const SizedBox(height: 12),
        const Text('เลือกขนส่งด้วยตัวเอง',
            style: TextStyle(fontWeight: FontWeight.w600)),
        CheckboxListTile(
            value: testDelivery,
            onChanged: busy || locked
                ? null
                : (v) {
                    setState(() {
                      testDelivery = v == true;
                      choices = {};
                      shops = [];
                      quote = null;
                      confirmedQuote = null;
                      consent = false;
                      testConsent = false;
                      testOwner = null;
                    });
                    preview().then((_) => testReadiness());
                  },
            title: const Text('ใช้ค่าขนส่งจำลองเพื่อทดสอบเท่านั้น')),
        if (testDelivery)
          Text(testOwner != null
              ? 'ไม่มีการส่งสินค้าจริง ชำระเงินทดสอบเท่านั้น'
              : 'ไม่มีการส่งสินค้าจริง และยังไม่เปิดชำระเงินด้วยเรตจำลอง'),
        if (error != null) ...[
          Text(error!, style: const TextStyle(color: Colors.red)),
          OutlinedButton(
              onPressed: busy || locked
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
          if (shop['deliveryAvailable'] == false)
            const Text("ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้"),
          for (final offer in shop['options'] as List)
            RadioListTile<String>(
                value: offer['offerId'] as String,
                groupValue: choices[shop['shopId']],
                onChanged: busy || locked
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
        Card(
            child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('สรุปคำสั่งซื้อ',
                          style: TextStyle(fontWeight: FontWeight.w600)),
                      if (quote != null && !busy) ...[
                        Text('ค่าสินค้า (ไม่รวมส่ง) ฿' +
                            quote!['subtotal'].toString()),
                      ] else if (widget.displayLines.isNotEmpty) ...[
                        Text('ราคาสินค้าเบื้องต้น ' +
                            reviewMoney(widget.displayLines.fold<int>(
                                0,
                                (sum, row) =>
                                    sum + row.priceSatang * row.quantity))),
                        const Text(
                            'ยังไม่รวมค่าจัดส่ง และยังไม่ใช่ยอดชำระจริง'),
                      ],
                      if (quote != null &&
                          !busy &&
                          quote!['total'] != null) ...[
                        Text('ค่าส่ง ฿' + quote!['shippingTotal'].toString()),
                        Text('ส่วนลดปัดเศษ ฿' + quote!['discount'].toString()),
                        Text((confirmedQuote != null
                                ? 'ยอดรวมยืนยันแล้ว ฿'
                                : 'ยอดรวมโดยประมาณ ฿') +
                            quote!['total'].toString()),
                      ] else ...[
                        const Text('ค่าส่ง —'),
                        const Text('ยอดชำระเงินทั้งหมด —'),
                        const Text('เลือกขนส่งให้ครบทุกร้าน'),
                      ]
                    ]))),
        if (testDelivery && testOwner != null) ...[
          const Text(
              'ขนส่งจำลอง · Stripe Sandbox ไม่ตัดเงินจริง ไม่จัดส่งสินค้า'),
          if (testBatch == null)
            CheckboxListTile(
                value: testConsent,
                onChanged: busy || quote?['total'] == null
                    ? null
                    : (value) => setState(() => testConsent = value == true),
                title: const Text('ยืนยันยอดชำระเงินทดสอบ')),
          if (testBatch != null)
            Text('รายการทดสอบ: ' +
                ({
                      'paid': 'ชำระเงินทดสอบสำเร็จ',
                      'open': 'รอชำระเงิน',
                      'processing': 'กำลังตรวจสอบ',
                      'expired': 'หมดอายุ',
                      'failed': 'ไม่สำเร็จ',
                      'reserved': 'สร้างรายการแล้ว'
                    }[testBatch!['status']] ??
                    'ยังตรวจสอบไม่ได้') +
                ' · ฿' +
                ((testBatch!['amountSatang'] as int) ~/ 100).toString()),
          if (['paid', 'expired', 'failed'].contains(testBatch?['status']))
            OutlinedButton(
                onPressed: busy ? null : repeatTest,
                child: const Text('เริ่มรายการทดสอบใหม่')),
          if (testBatch?['status'] == 'open')
            OutlinedButton(
                onPressed: busy ? null : reopenTest,
                child: const Text('เปิดหน้าชำระเงินทดสอบเดิม')),
          FilledButton(
              onPressed: busy ||
                      (testBatch == null &&
                          (!testConsent || quote?['total'] == null))
                  ? null
                  : testPay,
              child: Text(testBatch != null
                  ? 'ตรวจสอบสถานะรายการทดสอบ'
                  : 'ชำระเงินทดสอบ (ไม่จัดส่งจริง)'))
        ] else if (ready && !testDelivery) ...[
          CheckboxListTile(
              value: consent,
              onChanged: busy
                  ? null
                  : (value) => setState(() => consent = value == true),
              title: const Text('Stripe Sandbox เท่านั้น ไม่ตัดเงินจริง')),
          if (order != null)
            Text('สถานะคำสั่งซื้อ: ' +
                ({
                      'reserved': 'กันสินค้าแล้ว',
                      'open': 'รอชำระเงิน',
                      'processing': 'กำลังตรวจสอบ',
                      'paid': 'ชำระเงินทดสอบแล้ว',
                      'expired': 'หมดอายุ',
                      'failed': 'ไม่สำเร็จ'
                    }[order!['status']] ??
                    'ยังตรวจสอบไม่ได้')),
          FilledButton(
              onPressed:
                  busy || !consent || (quote?['total'] == null && !locked)
                      ? null
                      : pay,
              child: Text(order?['status'] == 'open'
                  ? 'เปิดการชำระเงินเดิมอีกครั้ง'
                  : order?['status'] == 'reserved'
                      ? 'ดำเนินการรายการเดิม'
                      : order != null
                          ? 'ตรวจสอบสถานะ'
                          : pending != null
                              ? 'ดำเนินการรายการเดิม'
                              : confirmedQuote != null
                                  ? 'ยืนยันและชำระเงินทดสอบ'
                                  : 'ตรวจสอบยอดก่อนสั่งซื้อ'))
        ] else
          const FilledButton(onPressed: null, child: Text('ยังไม่เปิดชำระเงิน'))
      ]));
}
