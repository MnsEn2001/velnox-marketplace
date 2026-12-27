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

// These are groupings of the actual server statuses, not a fabricated
// shipment timeline. Counts refer only to the loaded owner-scoped pages.
enum PrimaryOrderFilter {
  all('ทั้งหมด', Icons.receipt_long_outlined, []),
  payment('รอชำระ', Icons.account_balance_wallet_outlined, ['pending_payment']),
  preparation('กำลังเตรียม', Icons.inventory_2_outlined, ['paid', 'processing']),
  shipping('กำลังจัดส่ง', Icons.local_shipping_outlined, ['shipped']),
  complete('สำเร็จ', Icons.check_circle_outline, ['delivered']),
  closed('ยกเลิก / คืนเงิน', Icons.cancel_outlined, ['cancelled', 'refunded']);

  const PrimaryOrderFilter(this.label, this.icon, this.states);
  final String label;
  final IconData icon;
  final List<String> states;

  bool matches(Map<String, dynamic> order) =>
      this == all || states.contains(order['status']);
}

/// Filtering and searching never claims to cover pages not yet fetched.
List<Map<String, dynamic>> filterPrimaryOrders(
    List<Map<String, dynamic>> orders, PrimaryOrderFilter filter, String query) {
  final term = query.trim().toLowerCase();
  return orders.where((order) {
    if (!filter.matches(order)) return false;
    if (term.isEmpty) return true;
    return [
      order['orderNumber'],
      order['shopName'],
      for (final line in order['items'] as List<Map<String, dynamic>>)
        line['productName'],
      for (final line in order['items'] as List<Map<String, dynamic>>)
        line['variantName']
    ].whereType<String>().any((value) => value.toLowerCase().contains(term));
  }).toList(growable: false);
}

class PrimaryOrdersScreen extends StatefulWidget {
  const PrimaryOrdersScreen(
      {super.key,
      required this.ownerId,
      this.orderId,
      this.initialFilter = PrimaryOrderFilter.all,
      this.api = const PrimaryCommerce()});
  final String ownerId;
  final String? orderId;
  final PrimaryOrderFilter initialFilter;
  final PrimaryCommerce api;
  @override
  State<PrimaryOrdersScreen> createState() => _PrimaryOrdersState();
}

class _PrimaryOrdersState extends State<PrimaryOrdersScreen> {
  List<Map<String, dynamic>> items = [];
  String? cursor;
  bool busy = false, failed = false;
  int generation = 0;
  final query = TextEditingController();
  late PrimaryOrderFilter filter = widget.initialFilter;

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(covariant PrimaryOrdersScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ownerId != widget.ownerId ||
        oldWidget.orderId != widget.orderId ||
        oldWidget.api != widget.api) {
      generation++;
      items = [];
      cursor = null;
      busy = false;
      failed = false;
      query.clear();
      filter = widget.initialFilter;
      load();
    } else if (oldWidget.initialFilter != widget.initialFilter) {
      filter = widget.initialFilter;
    }
  }

  @override
  void dispose() {
    generation++;
    query.dispose();
    super.dispose();
  }

  Future<void> load({bool more = false}) async {
    if (busy || more && cursor == null) return;
    final owner = widget.ownerId, orderId = widget.orderId, gen = generation;
    bool current() => mounted && generation == gen &&
        widget.ownerId == owner && widget.orderId == orderId;
    setState(() {
      busy = true;
      failed = false;
      if (!more) {
        items = [];
        cursor = null;
      }
    });
    try {
      if (orderId != null) {
        if (!_id(orderId)) throw const FormatException('Invalid id');
        final r = await widget.api.call(
            'primaryOrder', {'ownerId': owner, 'id': orderId});
        if (!current()) return;
        if (r['ownerId'] != owner)
          throw const FormatException('Owner changed');
        final o = decodePrimaryOrder(r['order']);
        if (o['id'] != orderId)
          throw const FormatException('Order changed');
        setState(() => items = [o]);
      } else {
        final r = decodePrimaryOrders(
            await widget.api.call('primaryOrders',
                {'ownerId': owner, if (more) 'cursor': cursor}), owner);
        if (!current()) return;
        if (r.items.any((o) => items.any((old) => old['id'] == o['id'])))
          throw const FormatException('Repeated order');
        setState(() {
          items = [...items, ...r.items];
          cursor = r.nextCursor;
        });
      }
    } catch (_) {
      if (current()) setState(() {
        failed = true;
        items = [];
        cursor = null;
      });
    } finally {
      if (current()) setState(() => busy = false);
    }
  }

  String dateLabel(String value) {
    final d = DateTime.parse(value).toLocal();
    String two(int v) => v.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)}/${d.year}';
  }

  Widget summaryRow(String label, String value, {bool strong = false}) =>
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(label, style: const TextStyle(color: Color(0xff64748b))),
            Text(value,
                style: strong
                    ? const TextStyle(fontWeight: FontWeight.w700)
                    : null),
          ],
        ),
      );

  Widget searchPanel(BuildContext context, int count) => Card(
    margin: const EdgeInsets.only(bottom: 12),
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        TextField(
          controller: query,
          maxLength: 80,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            labelText: 'ค้นหาคำสั่งซื้อ',
            hintText: 'เลขคำสั่งซื้อ ร้านค้า หรือสินค้า',
            prefixIcon: const Icon(Icons.search),
            suffixIcon: query.text.isEmpty ? null : IconButton(
              tooltip: 'ล้างการค้นหา',
              onPressed: () { query.clear(); setState(() {}); },
              icon: const Icon(Icons.close),
            ),
            counterText: '',
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          children: [
            for (final choice in PrimaryOrderFilter.values)
              ChoiceChip(
                label: Text(choice.label),
                selected: filter == choice,
                onSelected: (_) => setState(() => filter = choice),
              ),
          ],
        ),
        if (!failed)
          Text('พบ $count จาก ${items.length} รายการที่โหลดแล้ว',
              style: Theme.of(context).textTheme.bodySmall),
        if (cursor != null)
          const Text('โหลดเพิ่มเติมเพื่อค้นหาคำสั่งซื้อหน้าอื่น',
              style: TextStyle(color: Color(0xff64748b))),
      ]),
    ),
  );

  Widget orderCard(BuildContext context, Map<String, dynamic> o) {
    final detail = widget.orderId != null;
    final status = o['status'] as String;
    final lines = o['items'] as List<Map<String, dynamic>>;
    final subtotal = lines.fold<int>(0, (sum, row) =>
      sum + (row['subtotalSatang'] as int));
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(o['shopName'] as String,
              style: Theme.of(context).textTheme.titleMedium),
            Text(o['orderNumber'] as String,
                style: const TextStyle(color: Color(0xff64748b))),
            Text(dateLabel(o['createdAt'] as String),
                style: const TextStyle(color: Color(0xff64748b))),
            const SizedBox(height: 8),
            Align(alignment: AlignmentDirectional.centerStart,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: status == 'delivered' ? const Color(0xffecfdf5) :
                    status == 'cancelled' || status == 'refunded'
                      ? const Color(0xfff1f5f9) : const Color(0xfffffbeb),
                  borderRadius: BorderRadius.circular(7),
                ),
                child: Text(_states[status]!,
                  style: TextStyle(fontWeight: FontWeight.w600,
                    color: status == 'delivered' ? const Color(0xff047857)
                      : status == 'cancelled' || status == 'refunded'
                        ? const Color(0xff475569) : const Color(0xffb45309))),
              ),
            ),
            const Divider(height: 24),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(padding: EdgeInsets.only(right: 10),
                  child: Icon(Icons.local_shipping_outlined, color: Color(0xff059669))),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('ขนส่งที่เลือก'),
                    Text('${o['carrierName']} · ${o['serviceName']}'),
                    if (detail)
                      const Text('ระบบยังไม่มีหมายเลขติดตามพัสดุในหน้านี้',
                        style: TextStyle(color: Color(0xff64748b))),
                  ],
                )),
              ],
            ),
            const SizedBox(height: 8),
            if (!detail) ...[
              Text(lines.first['productName'] as String,
                style: Theme.of(context).textTheme.bodyMedium),
              if (lines.length > 1)
                Text('และสินค้าอีก ${lines.length - 1} รายการ',
                  style: Theme.of(context).textTheme.bodySmall),
              summaryRow('ยอดชำระทดสอบ', _baht(o['totalSatang'] as int), strong: true),
              OutlinedButton(
                onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => PrimaryOrdersScreen(
                      ownerId: widget.ownerId, orderId: o['id'] as String,
                      api: widget.api))),
                child: const Text('ดูรายละเอียด'),
              ),
            ] else ...[
              const Divider(height: 24),
              Text('รายการสินค้า', style: Theme.of(context).textTheme.titleMedium),
              for (final row in lines)
                Padding(padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Padding(padding: EdgeInsets.only(right: 12),
                        child: Icon(Icons.shopping_bag_outlined)),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(row['productName'] as String),
                          Text('${row['variantName'] ?? ""} × ${row['quantity']}'),
                          Text(_baht(row['subtotalSatang'] as int),
                              style: const TextStyle(fontWeight: FontWeight.w600)),
                        ],
                      )),
                    ],
                  ),
                ),
              const Divider(height: 24),
              Text('สรุปยอดทดสอบ', style: Theme.of(context).textTheme.titleMedium),
              summaryRow('ค่าสินค้า', _baht(subtotal)),
              summaryRow('ค่าจัดส่ง', _baht(o['shippingSatang'] as int)),
              summaryRow('ส่วนลด', _baht(o['discountSatang'] as int)),
              summaryRow('ยอดชำระทดสอบ', _baht(o['totalSatang'] as int), strong: true),
              const Divider(height: 24),
              PrimaryOrderSupportPanel(
                  key: ValueKey(widget.ownerId + ':' + (o['id'] as String)),
                  owner: widget.ownerId, order: o['id'] as String, api: widget.api),
              if (reorderStates.contains(status))
                PrimaryReorderCard(
                    key: ValueKey('reorder:' + widget.ownerId + ':' + (o['id'] as String)),
                    owner: widget.ownerId, order: o['id'] as String),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final visible = filterPrimaryOrders(items, filter, query.text);
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.orderId == null ? 'คำสั่งซื้อ' : 'รายละเอียดคำสั่งซื้อ'),
        actions: [IconButton(tooltip: 'รีเฟรชคำสั่งซื้อ',
          onPressed: busy ? null : () => load(), icon: const Icon(Icons.refresh))],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 680),
            child: ListView(
              key: const ValueKey('orders-list'),
              padding: const EdgeInsets.all(16),
              children: [
                const Padding(
                  padding: EdgeInsets.only(bottom: 12),
                  child: Text('Stripe Sandbox · ยอดชำระทดสอบ ไม่มีการตัดเงินจริง'),
                ),
                if (widget.orderId == null) searchPanel(context, visible.length),
                if (busy) const LinearProgressIndicator(),
                if (failed) ...[
                  const Text('ไม่สามารถตรวจสอบคำสั่งซื้อได้ กรุณาลองใหม่'),
                  OutlinedButton(onPressed: busy ? null : () => load(),
                    child: const Text('ลองใหม่')),
                ],
                if (!failed && !busy && items.isEmpty) const Padding(
                  padding: EdgeInsets.all(20), child: Text('ยังไม่มีคำสั่งซื้อ')),
                if (!failed && !busy && items.isNotEmpty && visible.isEmpty) ...[
                  const Text('ไม่พบคำสั่งซื้อในรายการที่โหลดแล้ว'),
                  OutlinedButton(
                    onPressed: () { query.clear(); setState(() => filter = PrimaryOrderFilter.all); },
                    child: const Text('ล้างตัวกรอง')),
                ],
                for (final o in visible) orderCard(context, o),
                if (cursor != null && !failed)
                  OutlinedButton(
                    onPressed: busy ? null : () => load(more: true),
                    child: const Text('โหลดเพิ่มเติม')),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
