import 'package:flutter/material.dart';
import 'mobile_auth.dart';
import 'delivery_preview.dart';

class PrimaryCommerce {
  const PrimaryCommerce();
  Future<Map<String, dynamic>> call(String operation,
      [Map<String, dynamic> args = const {}]) async {
    final owner = args['ownerId'];
    if (owner is! String ||
        !RegExp(r'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
            .hasMatch(owner)) {
      throw const FormatException('Primary commerce account required');
    }
    final r = await MobileAuth.channel.invokeMapMethod<String, dynamic>(
        'commerce', {...args, 'operation': operation});
    final testPurchase = operation.startsWith('testPurchase');
    final payment = testPurchase ||
        ['checkoutStatus', 'checkoutStart', 'checkoutOrder']
            .contains(operation);
    if (r == null ||
        r['ownerId'] != owner ||
        r['testOnly'] != (payment || operation == 'testDeliveryReview') ||
        ((testPurchase || operation == 'testDeliveryReview') &&
            r['shippingEnvironment'] != 'simulation') ||
        (testPurchase && r['fulfillable'] != false) ||
        (payment && r['paymentEnvironment'] != 'stripe_sandbox'))
      throw const FormatException('Primary commerce unavailable');
    if (operation == 'add') {
      final items = r['items'],
          id = r['id'],
          qty = r['quantity'],
          requested = args['quantity'];
      if (items is! List ||
          id is! String ||
          qty is! int ||
          requested is! int ||
          qty < requested ||
          qty > 99) throw const FormatException('Cart add not confirmed');
      final matching = items
          .where((v) =>
              v is Map &&
              v['productId'] == args['productId'] &&
              v['variantId'] == args['variantId'])
          .toList();
      if (matching.length != 1 || matching.single is! Map)
        throw const FormatException('Cart add not confirmed');
      final row = matching.single as Map;
      if (row['id'] != id || row['quantity'] != qty || row['eligible'] != true)
        throw const FormatException('Cart add not confirmed');
    }
    return r;
  }
}

class PrimaryCommerceScreen extends StatefulWidget {
  const PrimaryCommerceScreen(
      {super.key,
      required this.addresses,
      required this.ownerId,
      this.api = const PrimaryCommerce()});
  final bool addresses;
  final String ownerId;
  final PrimaryCommerce api;
  @override
  State<PrimaryCommerceScreen> createState() => _PrimaryCommerceState();
}

class _PrimaryCommerceState extends State<PrimaryCommerceScreen> {
  List<Map<String, dynamic>> rows = [];
  bool busy = false;
  String? error;
  late final String owner = widget.ownerId;
  Future<Map<String, dynamic>> call(String op,
          [Map<String, dynamic> args = const {}]) =>
      widget.api.call(op, {...args, 'ownerId': owner});
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final r = await call(widget.addresses ? 'addresses' : 'cart');
      final items = r['items'];
      if (items is! List) throw const FormatException('Missing items');
      if (mounted)
        setState(() => rows =
            items.map((v) => Map<String, dynamic>.from(v as Map)).toList());
    } catch (_) {
      if (mounted)
        setState(() {
          rows = [];
          error = 'โหลดข้อมูลไม่ได้ กรุณาลองใหม่';
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> mutate(String op, Map<String, dynamic> args) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await call(op, args);
    } catch (_) {
      if (mounted)
        setState(() {
          rows = [];
          error = 'บันทึกไม่สำเร็จ กรุณาลองใหม่';
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
    if (mounted && error == null) await load();
  }

  Future<void> edit([Map<String, dynamic>? row]) async {
    final v = await showDialog<Map<String, dynamic>>(
        context: context, builder: (_) => _AddressForm(item: row));
    if (v != null && mounted) await mutate('saveAddress', {'input': v});
  }

  Future<void> delete(Map<String, dynamic> row) async {
    final yes = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(title: const Text('ยืนยันการลบ'), actions: [
              TextButton(
                  onPressed: () => Navigator.pop(c, false),
                  child: const Text('ยกเลิก')),
              TextButton(
                  onPressed: () => Navigator.pop(c, true),
                  child: const Text('ลบ'))
            ]));
    if (yes == true && mounted)
      await mutate(
          widget.addresses ? 'deleteAddress' : 'remove', {'id': row['id']});
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(
          title: Text(widget.addresses ? 'ที่อยู่จัดส่ง' : 'รถเข็น'),
          actions: [
            if (widget.addresses)
              IconButton(
                  onPressed: busy ? null : () => edit(),
                  icon: const Icon(Icons.add),
                  tooltip: 'เพิ่มที่อยู่'),
            IconButton(
                onPressed: busy ? null : load, icon: const Icon(Icons.refresh))
          ]),
      body: Column(children: [
        if (busy) const LinearProgressIndicator(),
        if (error != null)
          Padding(
              padding: const EdgeInsets.all(16),
              child: Text(error!, style: const TextStyle(color: Colors.red))),
        if (!busy && error == null && rows.isEmpty)
          const Padding(
              padding: EdgeInsets.all(20), child: Text('ยังไม่มีข้อมูล')),
        Expanded(
            child: ListView.builder(
                itemCount: rows.length,
                itemBuilder: (c, i) {
                  final row = rows[i];
                  final qty =
                      row['quantity'] is int ? row['quantity'] as int : 0;
                  final stock = row['availableStock'] is int
                      ? row['availableStock'] as int
                      : 0;
                  final title = widget.addresses
                      ? [row['label'], row['recipientName']].join(' · ')
                      : row['productName'].toString();
                  final subtitle = widget.addresses
                      ? [
                          row['phone'],
                          row['line1'],
                          row['province'],
                          row['postalCode']
                        ].where((x) => x != null).join(' ')
                      : [
                          '฿' + row['priceSnapshot'].toString(),
                          qty.toString() + ' ชิ้น',
                          'คงเหลือ ' + stock.toString()
                        ].join(' · ');
                  return ListTile(
                      title: Text(title),
                      subtitle: Text(subtitle),
                      onTap: widget.addresses && !busy ? () => edit(row) : null,
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                        if (!widget.addresses) ...[
                          IconButton(
                              tooltip: 'ลดจำนวน',
                              onPressed: busy || qty <= 1
                                  ? null
                                  : () => mutate('quantity',
                                      {'id': row['id'], 'quantity': qty - 1}),
                              icon: const Icon(Icons.remove)),
                          IconButton(
                              tooltip: 'เพิ่มจำนวน',
                              onPressed: busy || qty >= stock || qty >= 99
                                  ? null
                                  : () => mutate('quantity',
                                      {'id': row['id'], 'quantity': qty + 1}),
                              icon: const Icon(Icons.add))
                        ],
                        IconButton(
                            tooltip: 'ลบ',
                            onPressed: busy ? null : () => delete(row),
                            icon: const Icon(Icons.delete_outline))
                      ]));
                })),
        if (!widget.addresses && rows.isNotEmpty)
          Padding(
              padding: const EdgeInsets.all(12),
              child: FilledButton(
                  onPressed: busy
                      ? null
                      : () async {
                          await Navigator.of(context).push(MaterialPageRoute(
                              builder: (_) => DeliveryPreviewScreen(
                                  ownerId: owner,
                                  displayLines: rows
                                      .map(CheckoutReviewLine.fromCart)
                                      .whereType<CheckoutReviewLine>()
                                      .toList(),
                                  cartIds: rows
                                      .map((r) => r['id'] as String)
                                      .toList())));
                          if (mounted) await load();
                        },
                  child: const Text('เลือกขนส่ง'))),
        if (!widget.addresses)
          const Padding(
              padding: EdgeInsets.all(12),
              child:
                  Text('ชำระเงินได้เมื่อระบบพร้อม (Stripe Sandbox เท่านั้น)'))
      ]));
}

class _AddressForm extends StatefulWidget {
  const _AddressForm({this.item});
  final Map<String, dynamic>? item;
  @override
  State<_AddressForm> createState() => _AddressFormState();
}

class _AddressFormState extends State<_AddressForm> {
  final labels = {
    'label': 'ชื่อที่อยู่',
    'recipientName': 'ชื่อผู้รับ',
    'phone': 'เบอร์โทร',
    'line1': 'บ้านเลขที่/ถนน',
    'line2': 'รายละเอียดเพิ่มเติม',
    'subdistrict': 'แขวง/ตำบล',
    'district': 'เขต/อำเภอ',
    'province': 'จังหวัด',
    'postalCode': 'รหัสไปรษณีย์'
  };
  late final fields = {
    for (final k in labels.keys)
      k: TextEditingController(text: widget.item?[k]?.toString() ?? '')
  };
  late bool primary = widget.item?['isDefault'] == true;
  final form = GlobalKey<FormState>();
  @override
  void dispose() {
    for (final v in fields.values) {
      v.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
          title: Text(widget.item == null ? 'เพิ่มที่อยู่' : 'แก้ไขที่อยู่'),
          content: SingleChildScrollView(
              child: Form(
                  key: form,
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    for (final e in labels.entries)
                      TextFormField(
                          controller: fields[e.key],
                          decoration: InputDecoration(labelText: e.value),
                          keyboardType: e.key == 'postalCode'
                              ? TextInputType.number
                              : e.key == 'phone'
                                  ? TextInputType.phone
                                  : TextInputType.text,
                          validator: (v) {
                            if ([
                                  'label',
                                  'recipientName',
                                  'phone',
                                  'line1',
                                  'province',
                                  'postalCode'
                                ].contains(e.key) &&
                                (v ?? '').trim().isEmpty) return 'กรุณาระบุ';
                            if (e.key == 'postalCode' &&
                                !RegExp(r'^\d{5}$').hasMatch((v ?? '').trim()))
                              return 'รหัสไปรษณีย์ 5 หลัก';
                            return null;
                          }),
                    CheckboxListTile(
                        value: primary,
                        onChanged: (v) => setState(() => primary = v ?? false),
                        title: const Text('ที่อยู่หลัก'))
                  ]))),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('ยกเลิก')),
            TextButton(
                onPressed: () {
                  if (form.currentState!.validate())
                    Navigator.pop(context, {
                      for (final e in fields.entries)
                        e.key: e.value.text.trim(),
                      'country': 'TH',
                      'isDefault': primary,
                      if (widget.item != null)
                        'latitude': widget.item!['latitude'],
                      if (widget.item != null)
                        'longitude': widget.item!['longitude'],
                      if (widget.item != null) 'addressId': widget.item!['id']
                    });
                },
                child: const Text('บันทึก'))
          ]);
}
