import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'mobile_auth.dart';
import 'primary_commerce.dart';

final _id = RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
const reorderStates = {
  'paid',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded'
};
Map<String, dynamic> decodeReorder(
    Map<String, dynamic>? data, String owner, String order, String request) {
  final lines = data?['addedLines'], units = data?['addedUnits'];
  if (!_id.hasMatch(owner) ||
      !_id.hasMatch(order) ||
      !_id.hasMatch(request) ||
      data?['owner'] != owner ||
      data?['orderId'] != order ||
      data?['requestId'] != request ||
      data?['cartOnly'] != true ||
      data?['alreadyApplied'] is! bool ||
      lines is! int ||
      lines < 1 ||
      lines > 100 ||
      units is! int ||
      units < lines ||
      units > lines * 99) {
    throw const FormatException('Invalid reorder result');
  }
  return {
    'alreadyApplied': data!['alreadyApplied'],
    'addedUnits': units,
    'addedLines': lines
  };
}

String _clientId() {
  final r = Random.secure(), b = List.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  final x = b.map((n) => n.toRadixString(16).padLeft(2, '0')).join();
  return '${x.substring(0, 8)}-${x.substring(8, 12)}-${x.substring(12, 16)}-${x.substring(16, 20)}-${x.substring(20)}';
}

class PrimaryReorderCard extends StatefulWidget {
  final String owner, order;
  final MobileAuth api;
  const PrimaryReorderCard(
      {super.key,
      required this.owner,
      required this.order,
      this.api = const MobileAuth()});
  @override
  State<PrimaryReorderCard> createState() => _PrimaryReorderCardState();
}

class _PrimaryReorderCardState extends State<PrimaryReorderCard> {
  late final String requestId = _clientId();
  bool busy = false;
  Map<String, dynamic>? receipt;
  String? error;
  Future<void> add() async {
    if (busy || receipt != null) return;
    final owner = widget.owner, order = widget.order;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = decodeReorder(
          await widget.api.reorder(owner, order, requestId),
          owner,
          order,
          requestId);
      if (mounted && widget.owner == owner && widget.order == order) {
        setState(() => receipt = result);
      }
    } on PlatformException catch (e) {
      if (mounted) {
        setState(() => error = e.code == 'CART_UNAVAILABLE'
            ? 'สินค้า ตัวเลือก หรือสต็อกปัจจุบันไม่พร้อม ยังไม่ได้เพิ่มรายการใด'
            : 'เพิ่มสินค้าไม่สำเร็จ กรุณาลองใหม่');
      }
    } catch (_) {
      if (mounted) setState(() => error = 'ไม่ทราบผลการเพิ่มสินค้า ลองใหม่ได้');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) =>
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text(
            'เพิ่มสินค้าและจำนวนเดิมเมื่อสต็อกและตัวเลือกพร้อม ตรวจราคาปัจจุบันในรถเข็น ยังไม่สั่งซื้อหรือชำระเงิน'),
        if (receipt == null)
          FilledButton(
              onPressed: busy ? null : add,
              child: Text(busy ? 'กำลังเพิ่มสินค้า' : 'ซื้ออีกครั้ง'))
        else ...[
          Text(receipt!['alreadyApplied'] == true
              ? 'คำขอนี้เคยเพิ่มแล้ว กรุณาตรวจรถเข็น'
              : 'เพิ่มสินค้าเข้ารถเข็นแล้ว ${receipt!['addedUnits']} ชิ้น'),
          OutlinedButton(
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => PrimaryCommerceScreen(
                      addresses: false, ownerId: widget.owner))),
              child: const Text('ดูรถเข็น'))
        ],
        if (error != null)
          Text(error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error)),
      ]);
}
