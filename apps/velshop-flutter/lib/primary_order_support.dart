import 'package:flutter/material.dart';
import 'primary_commerce.dart';

const supportReasons = {
  'ordered_by_mistake': 'สั่งซื้อผิด',
  'changed_mind': 'เปลี่ยนใจ',
  'delivery_issue': 'ปัญหาการจัดส่ง',
  'damaged': 'สินค้าเสียหาย',
  'wrong_item': 'ได้รับสินค้าไม่ตรง',
  'other': 'เหตุผลอื่น'
};
final _uuid = RegExp(r'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
Map<String, dynamic> decodeOrderSupport(
    Map<String, dynamic> data, String owner, String order) {
  if (data['ownerId'] != owner ||
      data['orderId'] != order ||
      data['testOnly'] != false ||
      data['requestOnly'] != true ||
      data['paymentEnvironment'] != 'stripe_sandbox' ||
      data['canCancel'] is! bool ||
      data['canReturn'] is! bool ||
      data['items'] is! List ||
      (data['items'] as List).length > 2)
    throw const FormatException('Order support unavailable');
  final ids = <String>{}, kinds = <String>{};
  final items = <Map<String, dynamic>>[];
  for (final raw in data['items'] as List) {
    if (raw is! Map ||
        raw['id'] is! String ||
        !_uuid.hasMatch(raw['id'] as String) ||
        !ids.add(raw['id'] as String) ||
        !['cancel', 'return'].contains(raw['kind']) ||
        !kinds.add(raw['kind'] as String) ||
        !supportReasons.containsKey(raw['reason']) ||
        !['requested', 'acknowledged', 'withdrawn'].contains(raw['status']) ||
        DateTime.tryParse(raw['updatedAt'].toString()) == null)
      throw const FormatException('Invalid request');
    items.add({
      for (final field in ['id', 'kind', 'reason', 'status', 'updatedAt'])
        field: raw[field]
    });
  }
  return {
    'canCancel': data['canCancel'],
    'canReturn': data['canReturn'],
    'items': items
  };
}

class PrimaryOrderSupportPanel extends StatefulWidget {
  const PrimaryOrderSupportPanel(
      {super.key,
      required this.owner,
      required this.order,
      this.api = const PrimaryCommerce()});
  final String owner, order;
  final PrimaryCommerce api;
  @override
  State<PrimaryOrderSupportPanel> createState() => _SupportState();
}

class _SupportState extends State<PrimaryOrderSupportPanel> {
  Map<String, dynamic>? data;
  bool busy = false, failed = false, notice = false;
  String? kind, reason;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load(
      [String operation = 'orderSupport',
      Map<String, dynamic> extra = const {}]) async {
    if (busy) return;
    setState(() {
      busy = true;
      failed = false;
      notice = false;
    });
    try {
      final raw = await widget.api.call(operation,
          {'ownerId': widget.owner, 'orderId': widget.order, ...extra});
      final checked = decodeOrderSupport(raw, widget.owner, widget.order);
      if (mounted)
        setState(() {
          data = checked;
          kind = null;
          reason = null;
          notice = operation != 'orderSupport';
        });
    } catch (_) {
      if (mounted)
        setState(() {
          failed = true;
          data = null;
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) =>
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Divider(),
        const Text('คำขอเกี่ยวกับคำสั่งซื้อ',
            style: TextStyle(fontWeight: FontWeight.bold)),
        const Text(
            'บันทึกคำขอเท่านั้น ไม่ยกเลิกคำสั่งซื้อ ไม่คืนเงิน และไม่จัดส่งกลับอัตโนมัติ'),
        if (busy) const LinearProgressIndicator(),
        if (failed) const Text('ไม่สามารถยืนยันคำขอได้ กรุณารีเฟรชก่อนลองใหม่'),
        if (notice) const Text('บันทึกคำขอแล้ว'),
        if (data != null) ...[
          for (final row in data!['items'] as List<Map<String, dynamic>>) ...[
            const Divider(),
            Text(row['kind'] == 'cancel' ? 'คำขอยกเลิก' : 'คำขอคืนสินค้า'),
            Text(supportReasons[row['reason']]!),
            Text({
              'requested': 'รอรับทราบ',
              'acknowledged': 'ร้านค้ารับทราบแล้ว',
              'withdrawn': 'ถอนคำขอแล้ว'
            }[row['status']]!),
            if (row['status'] != 'withdrawn')
              OutlinedButton(
                  onPressed: busy
                      ? null
                      : () => load(
                          'orderSupportWithdraw', {'requestId': row['id']}),
                  child: const Text('ถอนคำขอ'))
          ],
          if (data!['canCancel'] == true)
            OutlinedButton(
                onPressed: busy
                    ? null
                    : () => setState(() {
                          kind = 'cancel';
                          reason = null;
                        }),
                child: const Text('ขอยกเลิกคำสั่งซื้อ')),
          if (data!['canReturn'] == true)
            OutlinedButton(
                onPressed: busy
                    ? null
                    : () => setState(() {
                          kind = 'return';
                          reason = null;
                        }),
                child: const Text('ขอคืนสินค้า')),
          if (kind != null) ...[
            const Text('เลือกเหตุผล'),
            DropdownButton<String>(
                value: reason,
                isExpanded: true,
                items: supportReasons.entries
                    .map((e) =>
                        DropdownMenuItem(value: e.key, child: Text(e.value)))
                    .toList(),
                onChanged: busy ? null : (v) => setState(() => reason = v)),
            FilledButton(
                onPressed: busy || reason == null
                    ? null
                    : () => load('orderSupportRequest',
                        {'kind': kind, 'reason': reason}),
                child: const Text('ส่งคำขอ')),
            TextButton(
                onPressed: busy
                    ? null
                    : () => setState(() {
                          kind = null;
                          reason = null;
                        }),
                child: const Text('ปิด'))
          ]
        ],
        OutlinedButton(
            onPressed: busy ? null : () => load(), child: const Text('รีเฟรช'))
      ]);
}
