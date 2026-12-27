import 'package:flutter/material.dart';
import 'mobile_auth.dart';
import 'delivery_preview.dart';
import 'public_catalog_image.dart';
import 'catalog.dart';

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
  Set<String> selected = {};
  bool busy = false, loaded = false;
  String? error;
  int generation = 0;

  bool current(String owner, int gen) =>
      mounted && widget.ownerId == owner && generation == gen;

  bool canPurchase(Map<String, dynamic> row) =>
      row['eligible'] == true && row['id'] is String &&
      RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$').hasMatch(row['id'] as String) &&
      row['quantity'] is int && row['availableStock'] is int &&
      (row['quantity'] as int) <= (row['availableStock'] as int) &&
      CheckoutReviewLine.fromCart(row) != null;

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(covariant PrimaryCommerceScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ownerId != widget.ownerId ||
        oldWidget.addresses != widget.addresses || oldWidget.api != widget.api) {
      generation++;
      rows = [];
      selected = {};
      loaded = false;
      busy = false;
      error = null;
      load();
    }
  }

  @override
  void dispose() {
    generation++;
    super.dispose();
  }

  Future<void> load() async {
    if (busy) return;
    final owner = widget.ownerId, gen = generation;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final r = await widget.api.call(widget.addresses ? 'addresses' : 'cart',
          {'ownerId': owner});
      if (!current(owner, gen)) return;
      final items = r['items'];
      if (items is! List) throw const FormatException('Missing items');
      final next = items.map((v) => Map<String, dynamic>.from(v as Map)).toList();
      final eligible = next.where(canPurchase).map((v) => v['id'] as String).toSet();
      setState(() {
        rows = next;
        selected = loaded ? selected.intersection(eligible) : eligible;
        loaded = true;
      });
    } catch (_) {
      if (current(owner, gen)) setState(() {
        rows = [];
        selected = {};
        loaded = false;
        error = 'โหลดข้อมูลไม่ได้ กรุณาลองใหม่';
      });
    } finally {
      if (current(owner, gen)) setState(() => busy = false);
    }
  }

  Future<void> mutate(String op, Map<String, dynamic> args) async {
    if (busy) return;
    final owner = widget.ownerId, gen = generation;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.api.call(op, {...args, 'ownerId': owner});
    } catch (_) {
      if (current(owner, gen)) setState(() {
        rows = [];
        selected = {};
        loaded = false;
        error = 'บันทึกไม่สำเร็จ กรุณาลองใหม่';
      });
    } finally {
      if (current(owner, gen)) setState(() => busy = false);
    }
    if (current(owner, gen) && error == null) await load();
  }

  Future<void> edit([Map<String, dynamic>? row]) async {
    final owner = widget.ownerId, gen = generation;
    final v = await showDialog<Map<String, dynamic>>(
        context: context, builder: (_) => _AddressForm(item: row));
    if (v != null && current(owner, gen)) await mutate('saveAddress', {'input': v});
  }

  Future<void> delete(Map<String, dynamic> row) async {
    final owner = widget.ownerId, gen = generation;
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
    if (yes == true && current(owner, gen))
      await mutate(
          widget.addresses ? 'deleteAddress' : 'remove', {'id': row['id']});
  }

  Widget addressCard(Map<String, dynamic> row) => Card(
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Padding(padding: EdgeInsets.only(right: 8),
              child: Icon(Icons.location_on_outlined, color: Color(0xff059669))),
            Expanded(child: Text([row['label'], row['recipientName']]
                .where((x) => x != null && x.toString().isNotEmpty).join(' · '),
                style: Theme.of(context).textTheme.titleMedium)),
          ]),
          if (row['isDefault'] == true)
            const Text('ที่อยู่หลัก', style: TextStyle(color: Color(0xff047857))),
          const SizedBox(height: 6),
          Text([
            row['phone'], row['line1'], row['line2'], row['subdistrict'],
            row['district'], row['province'], row['postalCode']
          ].where((x) => x != null && x.toString().isNotEmpty).join(' ')),
          Wrap(alignment: WrapAlignment.end, spacing: 8, children: [
            TextButton(onPressed: busy ? null : () => edit(row),
                child: const Text('แก้ไข')),
            IconButton(tooltip: 'ลบ', onPressed: busy ? null : () => delete(row),
                icon: const Icon(Icons.delete_outline)),
          ]),
        ],
      ),
    ),
  );

  Widget cartCard(Map<String, dynamic> row) {
    final id = row['id'], eligible = canPurchase(row);
    final qty = row['quantity'] is int ? row['quantity'] as int : 0;
    final stock = row['availableStock'] is int ? row['availableStock'] as int : 0;
    final preview = CheckoutReviewLine.fromCart(row);
    final image = canonicalCatalogImage(row['productImageUrl'] ?? row['imageUrl']);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (row['shopName'] is String && (row['shopName'] as String).isNotEmpty)
            Text(row['shopName'] as String,
              style: Theme.of(context).textTheme.titleMedium),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Checkbox(
              value: eligible && id is String && selected.contains(id),
              onChanged: busy || !eligible || id is! String ? null : (value) =>
                  setState(() {
                    if (value == true) { selected.add(id); } else { selected.remove(id); }
                  }),
              semanticLabel: 'เลือก ${row['productName']}',
            ),
            if (image != null)
              Padding(padding: const EdgeInsets.only(right: 10),
                child: PublicCatalogImage(url: image)),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(row['productName'].toString(), style: Theme.of(context).textTheme.titleMedium),
              if (row['variantName'] is String && (row['variantName'] as String).isNotEmpty)
                Text(row['variantName'] as String),
              if (preview != null) Text(reviewMoney(preview.priceSatang),
                  style: const TextStyle(fontWeight: FontWeight.w600)),
              Text('คงเหลือ $stock ชิ้น'),
              if (!eligible) const Text('ยังไม่พร้อมสำหรับชำระเงิน',
                  style: TextStyle(color: Color(0xffb45309))),
            ])),
          ]),
          // Wrap controls beneath product content rather than squeeze a
          // three-button trailing row into a narrow, large-text ListTile.
          Wrap(alignment: WrapAlignment.end, crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              IconButton(
                tooltip: 'ลดจำนวน',
                onPressed: busy || qty <= 1 ? null : () => mutate('quantity', {'id': id, 'quantity': qty - 1}),
                icon: const Icon(Icons.remove)),
              Text('$qty'),
              IconButton(
                tooltip: 'เพิ่มจำนวน',
                onPressed: busy || row['eligible'] == false || qty >= stock || qty >= 99
                    ? null : () => mutate('quantity', {'id': id, 'quantity': qty + 1}),
                icon: const Icon(Icons.add)),
              IconButton(tooltip: 'ลบ', onPressed: busy ? null : () => delete(row),
                icon: const Icon(Icons.delete_outline)),
            ],
          ),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final purchasable = rows.where(canPurchase).toList();
    final chosen = purchasable.where((row) => selected.contains(row['id'])).toList();
    final lines = chosen.map(CheckoutReviewLine.fromCart).whereType<CheckoutReviewLine>().toList();
    final subtotal = lines.fold<int>(0, (sum, row) => sum + row.priceSatang * row.quantity);
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.addresses ? 'ที่อยู่จัดส่ง' : 'รถเข็น'),
        actions: [
          if (widget.addresses)
            IconButton(onPressed: busy ? null : () => edit(), icon: const Icon(Icons.add),
                tooltip: 'เพิ่มที่อยู่'),
          IconButton(onPressed: busy ? null : load, icon: const Icon(Icons.refresh),
              tooltip: 'รีเฟรช'),
        ],
      ),
      body: SafeArea(child: Center(child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680),
        child: ListView(
          key: const ValueKey('primary-commerce-list'),
          padding: const EdgeInsets.all(12),
          children: [
            if (busy) const LinearProgressIndicator(),
            if (error != null) ...[
              Text(error!, style: const TextStyle(color: Color(0xffdc2626))),
              OutlinedButton(onPressed: busy ? null : load, child: const Text('ลองใหม่')),
            ],
            if (!busy && error == null && rows.isEmpty)
              const Padding(padding: EdgeInsets.all(20), child: Text('ยังไม่มีข้อมูล')),
            if (widget.addresses) ...[
              for (final row in rows) addressCard(row),
              OutlinedButton.icon(onPressed: busy ? null : () => edit(),
                  icon: const Icon(Icons.add), label: const Text('เพิ่มที่อยู่จัดส่ง')),
            ] else ...[
              if (rows.isNotEmpty)
                CheckboxListTile(
                  title: const Text('เลือกสินค้าที่พร้อมซื้อทั้งหมด'),
                  value: purchasable.isNotEmpty && chosen.length == purchasable.length,
                  onChanged: busy || purchasable.isEmpty ? null : (value) =>
                    setState(() => selected = value == true
                      ? purchasable.map((row) => row['id'] as String).toSet() : {}),
                ),
              for (final row in rows) cartCard(row),
              if (rows.isNotEmpty)
                Card(child: Padding(padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Text('เลือก ${chosen.length} รายการจาก ${rows.length} รายการ'),
                    const Text('ราคาสินค้าไม่รวมค่าจัดส่ง (เบื้องต้น)'),
                    Text(reviewMoney(subtotal), style: Theme.of(context).textTheme.titleLarge),
                    const Text('เลือกขนส่งแยกตามร้านก่อนยืนยันยอดรวม'),
                    const SizedBox(height: 8),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: const Color(0xff0f172a),
                        foregroundColor: Colors.white),
                      onPressed: busy || chosen.isEmpty || lines.length != chosen.length ? null : () async {
                        final owner = widget.ownerId, gen = generation;
                        await Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => DeliveryPreviewScreen(
                            ownerId: owner,
                            displayLines: lines,
                            cartIds: chosen.map((row) => row['id'] as String).toList())));
                        if (current(owner, gen)) await load();
                      },
                      child: const Text('เลือกขนส่ง'),
                    ),
                  ]),
                )),
              const Padding(padding: EdgeInsets.all(12),
                child: Text('ชำระเงินได้เมื่อระบบพร้อม (Stripe Sandbox เท่านั้น)')),
            ],
          ],
        ),
      ))),
    );
  }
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
