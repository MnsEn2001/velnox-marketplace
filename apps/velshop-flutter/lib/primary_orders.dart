import 'primary_reorder.dart';
import 'primary_order_support.dart';
import 'package:flutter/material.dart';
import 'primary_commerce.dart';

final _uuid = RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
bool _id(Object? v) => v is String && _uuid.hasMatch(v);
bool _text(Object? v) => v is String && v.isNotEmpty && v.length <= 4000;
bool _money(Object? v) => v is int && v >= 0 && v <= 99999999;
String _baht(int satang) =>
    '฿${satang ~/ 100}${satang % 100 == 0 ? "" : ".${(satang % 100).toString().padLeft(2, "0")}"}';
const _states = {
  'pending_payment': 'รอชำระเงิน',
  'paid': 'ชำระเงินทดสอบแล้ว',
  'processing': 'กำลังดำเนินการ',
  'shipped': 'จัดส่งแล้ว',
  'delivered': 'จัดส่งสำเร็จ',
  'cancelled': 'ยกเลิก',
  'refunded': 'คืนเงิน'
};
Map<String, dynamic> decodePrimaryOrder(Object? raw) {
  if (raw is! Map) throw const FormatException('Invalid order');
  final o = Map<String, dynamic>.from(raw);
  if (!_id(o['id']) ||
      !_id(o['shopId']) ||
      !_text(o['orderNumber']) ||
      !_text(o['shopName']) ||
      o['paymentEnvironment'] != 'stripe_sandbox' ||
      o['currency'] != 'THB' ||
      !_states.containsKey(o['status']) ||
      !['unpaid', 'paid', 'refunded', 'failed'].contains(o['paymentStatus']) ||
      !_money(o['totalSatang']) ||
      !_money(o['shippingSatang']) ||
      !_money(o['discountSatang']) ||
      !_text(o['carrierName']) ||
      !_text(o['serviceName']) ||
      DateTime.tryParse(o['createdAt'].toString()) == null ||
      o['items'] is! List ||
      (o['items'] as List).isEmpty ||
      (o['items'] as List).length > 1000) {
    throw const FormatException('Invalid order');
  }
  final seen = <String>{};
  final items = <Map<String, dynamic>>[];
  var subtotal = 0;
  for (final raw in o['items'] as List) {
    if (raw is! Map) throw const FormatException('Invalid line');
    final i = Map<String, dynamic>.from(raw), q = raw['quantity'];
    if (!_id(i['id']) ||
        !seen.add(i['id'] as String) ||
        !_id(i['productId']) ||
        !_text(i['productName']) ||
        q is! int ||
        q < 1 ||
        q > 99 ||
        !_money(i['unitPriceSatang']) ||
        !_money(i['subtotalSatang']) ||
        !(i['variantName'] == null || _text(i['variantName'])))
      throw const FormatException('Invalid line');
    if ((i['unitPriceSatang'] as int) * q != i['subtotalSatang'])
      throw const FormatException('Invalid line total');
    subtotal += i['subtotalSatang'] as int;
    items.add({
      for (final k in [
        'id',
        'productId',
        'productName',
        'variantName',
        'quantity',
        'unitPriceSatang',
        'subtotalSatang'
      ])
        k: i[k]
    });
  }
  if (subtotal + (o['shippingSatang'] as int) - (o['discountSatang'] as int) !=
      o['totalSatang']) throw const FormatException('Invalid order total');
  return {
    for (final k in [
      'id',
      'shopId',
      'shopName',
      'orderNumber',
      'status',
      'paymentStatus',
      'paymentEnvironment',
      'currency',
      'totalSatang',
      'shippingSatang',
      'discountSatang',
      'carrierName',
      'serviceName',
      'createdAt'
    ])
      k: o[k],
    'items': items
  };
}

({List<Map<String, dynamic>> items, String? nextCursor}) decodePrimaryOrders(
    Map<String, dynamic> data, String owner) {
  if (!_id(owner) ||
      data['ownerId'] != owner ||
      data['testOnly'] != false ||
      !data.containsKey('nextCursor') ||
      data['items'] is! List ||
      (data['items'] as List).length > 30)
    throw const FormatException('Invalid order page');
  final rows = (data['items'] as List).map(decodePrimaryOrder).toList(),
      cursor = data['nextCursor'];
  if (rows.map((o) => o['id']).toSet().length != rows.length ||
      !(cursor == null ||
          _id(cursor) && rows.isNotEmpty && cursor == rows.last['id']))
    throw const FormatException('Invalid cursor');
  return (items: rows, nextCursor: cursor as String?);
}

class PrimaryOrdersScreen extends StatefulWidget {
  const PrimaryOrdersScreen(
      {super.key,
      required this.ownerId,
      this.orderId,
      this.api = const PrimaryCommerce()});
  final String ownerId;
  final String? orderId;
  final PrimaryCommerce api;
  @override
  State<PrimaryOrdersScreen> createState() => _PrimaryOrdersState();
}

class _PrimaryOrdersState extends State<PrimaryOrdersScreen> {
  List<Map<String, dynamic>> items = [];
  String? cursor;
  bool busy = false, failed = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load({bool more = false}) async {
    if (busy || more && cursor == null) return;
    setState(() {
      busy = true;
      failed = false;
      if (!more) {
        items = [];
        cursor = null;
      }
    });
    try {
      if (widget.orderId != null) {
        if (!_id(widget.orderId)) throw const FormatException('Invalid id');
        final r = await widget.api.call(
            'primaryOrder', {'ownerId': widget.ownerId, 'id': widget.orderId});
        if (r['ownerId'] != widget.ownerId)
          throw const FormatException('Owner changed');
        final o = decodePrimaryOrder(r['order']);
        if (o['id'] != widget.orderId)
          throw const FormatException('Order changed');
        if (mounted) setState(() => items = [o]);
      } else {
        final r = decodePrimaryOrders(
            await widget.api.call('primaryOrders',
                {'ownerId': widget.ownerId, if (more) 'cursor': cursor}),
            widget.ownerId);
        if (r.items.any((o) => items.any((old) => old['id'] == o['id'])))
          throw const FormatException('Repeated order');
        if (mounted)
          setState(() {
            items = [...items, ...r.items];
            cursor = r.nextCursor;
          });
      }
    } catch (_) {
      if (mounted)
        setState(() {
          failed = true;
          items = [];
          cursor = null;
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(
          title: Text(
              widget.orderId == null ? 'คำสั่งซื้อ' : 'รายละเอียดคำสั่งซื้อ'),
          actions: [
            IconButton(
                onPressed: busy ? null : () => load(),
                icon: const Icon(Icons.refresh))
          ]),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('Stripe Sandbox · ยอดชำระทดสอบ ไม่มีการตัดเงินจริง'),
        if (busy) const LinearProgressIndicator(),
        if (failed) ...[
          const Text('ไม่สามารถตรวจสอบคำสั่งซื้อได้ กรุณาลองใหม่'),
          OutlinedButton(
              onPressed: busy ? null : () => load(),
              child: const Text('ลองใหม่'))
        ],
        if (!failed && !busy && items.isEmpty) const Text('ยังไม่มีคำสั่งซื้อ'),
        for (final o in items)
          Card(
              child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(o['orderNumber'] as String,
                            style: Theme.of(context).textTheme.titleMedium),
                        Text('${o['shopName']} · ${_states[o['status']]}'),
                        Text('${o['carrierName']} · ${o['serviceName']}'),
                        Text(_baht(o['totalSatang'] as int)),
                        if (widget.orderId == null)
                          TextButton(
                              onPressed: () => Navigator.of(context).push(
                                  MaterialPageRoute(
                                      builder: (_) => PrimaryOrdersScreen(
                                          ownerId: widget.ownerId,
                                          orderId: o['id'] as String,
                                          api: widget.api))),
                              child: const Text('ดูรายละเอียด')),
                        if (widget.orderId != null) ...[
                          Text(
                              'ค่าจัดส่ง ${_baht(o['shippingSatang'] as int)}'),
                          for (final row
                              in o['items'] as List<Map<String, dynamic>>)
                            ListTile(
                                contentPadding: EdgeInsets.zero,
                                title: Text(row['productName'] as String),
                                subtitle: Text(
                                    '${row['variantName'] ?? ""} × ${row['quantity']}'),
                                trailing:
                                    Text(_baht(row['subtotalSatang'] as int))),
                          PrimaryOrderSupportPanel(
                              key: ValueKey(
                                  widget.ownerId + ':' + (o['id'] as String)),
                              owner: widget.ownerId,
                              order: o['id'] as String,
                              api: widget.api),
                          if (reorderStates.contains(o['status']))
                            PrimaryReorderCard(
                                key: ValueKey('reorder:' +
                                    widget.ownerId +
                                    ':' +
                                    (o['id'] as String)),
                                owner: widget.ownerId,
                                order: o['id'] as String)
                        ]
                      ]))),
        if (cursor != null && !failed)
          OutlinedButton(
              onPressed: busy ? null : () => load(more: true),
              child: const Text('โหลดเพิ่มเติม'))
      ]));
}
