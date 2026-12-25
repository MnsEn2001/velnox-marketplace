import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'mobile_auth.dart';

const _categories = {
  'account': 'บัญชี',
  'shopping': 'การซื้อสินค้า',
  'payment': 'การชำระเงิน',
  'delivery': 'การจัดส่ง',
  'other': 'อื่น ๆ',
};
const _states = {
  'open': 'ส่งคำร้องแล้ว',
  'acknowledged': 'เจ้าหน้าที่รับทราบ',
  'withdrawn': 'ถอนคำร้องแล้ว',
  'closed': 'ปิดคำร้องแล้ว',
};
final _id = RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
bool _plain(Object? value, int min, int max) =>
    value is String &&
    value == value.trim() &&
    value.runes.length >= min &&
    value.runes.length <= max &&
    !value.runes.any((c) => c < 32 || (c >= 127 && c <= 159));

List<Map<String, dynamic>> decodeCustomerSupport(
    Map<String, dynamic>? value, String owner) {
  if (value?['owner'] != owner || !_id.hasMatch(owner)) {
    throw const FormatException('Invalid owner');
  }
  final raw = value!['items'];
  if (raw is! List || raw.length > 30) {
    throw const FormatException('Invalid tickets');
  }
  final seen = <String>{};
  return raw.map((entry) {
    final row = Map<String, dynamic>.from(entry as Map);
    final id = row['id'], category = row['category'], state = row['state'];
    final created = DateTime.tryParse(row['createdAt'] as String? ?? '');
    final updated = DateTime.tryParse(row['updatedAt'] as String? ?? '');
    final reply = row['response'];
    if (id is! String ||
        !_id.hasMatch(id) ||
        !seen.add(id) ||
        !_categories.containsKey(category) ||
        !_states.containsKey(state) ||
        !_plain(row['description'], 10, 500) ||
        !row.containsKey('response') ||
        (reply != null && !_plain(reply, 1, 500)) ||
        (state == 'open' && reply != null) ||
        (['acknowledged', 'closed'].contains(state) && reply == null) ||
        created == null ||
        updated == null ||
        updated.isBefore(created)) {
      throw const FormatException('Invalid ticket');
    }
    return <String, dynamic>{
      'id': id,
      'category': category,
      'state': state,
      'description': row['description'],
      'response': reply,
      'updatedAt': row['updatedAt'],
    };
  }).toList(growable: false);
}

String _uuid() {
  final r = Random.secure(), b = List.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  final x = b.map((n) => n.toRadixString(16).padLeft(2, '0')).join();
  return '${x.substring(0, 8)}-${x.substring(8, 12)}-${x.substring(12, 16)}-${x.substring(16, 20)}-${x.substring(20)}';
}

class PrimaryCustomerSupportScreen extends StatefulWidget {
  final String ownerId;
  final MobileAuth auth;
  const PrimaryCustomerSupportScreen(
      {super.key, required this.ownerId, this.auth = const MobileAuth()});
  @override
  State<PrimaryCustomerSupportScreen> createState() =>
      _PrimaryCustomerSupportScreenState();
}

class _PrimaryCustomerSupportScreenState
    extends State<PrimaryCustomerSupportScreen> {
  final description = TextEditingController();
  String category = 'account';
  String? error, retryFingerprint, retryId;
  bool busy = false;
  List<Map<String, dynamic>>? tickets;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    description.dispose();
    super.dispose();
  }

  Future<void> _load([Map<String, String>? action]) async {
    if (busy || !mounted) return;
    final owner = widget.ownerId;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final rows = decodeCustomerSupport(
          await widget.auth.customerSupport(owner, action), owner);
      if (!mounted || widget.ownerId != owner) return;
      setState(() {
        tickets = rows;
        if (action?['action'] == 'submit') {
          description.clear();
          retryFingerprint = null;
          retryId = null;
        }
      });
    } on PlatformException catch (e) {
      if (!mounted || widget.ownerId != owner) return;
      setState(() {
        if (e.code == 'ACCOUNT_CHANGED') tickets = null;
        error = e.code == 'RATE_LIMITED'
            ? 'สูงสุด 5 คำร้องต่อวัน และเปิดได้ 3 คำร้องพร้อมกัน'
            : 'ไม่สามารถดำเนินการได้ กรุณาลองอีกครั้ง';
      });
    } catch (_) {
      if (mounted && widget.ownerId == owner) {
        setState(() {
          tickets = null;
          error = 'ไม่สามารถอ่านคำร้องได้ กรุณาลองอีกครั้ง';
        });
      }
    } finally {
      if (mounted && widget.ownerId == owner) setState(() => busy = false);
    }
  }

  void _submit() {
    final text = description.text.trim(), fingerprint = '$category\n$text';
    if (!_plain(text, 10, 500)) return;
    if (retryFingerprint != fingerprint) {
      retryFingerprint = fingerprint;
      retryId = _uuid();
    }
    _load({
      'action': 'submit',
      'clientId': retryId!,
      'category': category,
      'description': text,
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('ติดต่อฝ่ายช่วยเหลือ'), actions: [
        IconButton(
            tooltip: 'รีเฟรช',
            onPressed: busy ? null : () => _load(),
            icon: const Icon(Icons.refresh))
      ]),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('ส่งคำร้องและติดตามคำตอบผ่านบัญชีของคุณ ไม่ใช่แชทสด'),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
            value: category,
            decoration: const InputDecoration(labelText: 'หัวข้อ'),
            items: _categories.entries
                .map(
                    (c) => DropdownMenuItem(value: c.key, child: Text(c.value)))
                .toList(),
            onChanged: busy || tickets == null
                ? null
                : (v) => setState(() => category = v!)),
        TextField(
            controller: description,
            enabled: !busy && tickets != null,
            maxLength: 500,
            maxLines: 1,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(labelText: 'อธิบายปัญหา')),
        const Text(
            '10–500 ตัวอักษร ไม่ใส่รหัสผ่าน ข้อมูลบัตร หรือข้อมูลส่วนตัวที่ไม่จำเป็น'),
        const SizedBox(height: 8),
        FilledButton(
            onPressed: !busy &&
                    tickets != null &&
                    _plain(description.text.trim(), 10, 500)
                ? _submit
                : null,
            child: const Text('ส่งคำร้อง')),
        if (busy) const LinearProgressIndicator(),
        if (error != null)
          Text(error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 12),
        const Text('คำร้องของฉัน (ล่าสุด 30 รายการ)'),
        if (tickets?.isEmpty == true) const Text('ยังไม่มีคำร้อง'),
        for (final t in tickets ?? <Map<String, dynamic>>[])
          Card(
              child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                            '${_categories[t['category']]} · ${_states[t['state']]}'),
                        Text(t['description'] as String),
                        Text((t['id'] as String).substring(0, 8)),
                        if (t['response'] != null) ...[
                          const Text('คำตอบจากเจ้าหน้าที่'),
                          Text(t['response'] as String),
                        ],
                        if (['open', 'acknowledged'].contains(t['state']))
                          TextButton(
                              onPressed: busy
                                  ? null
                                  : () => _load({
                                        'action': 'withdraw',
                                        'ticketId': t['id'] as String
                                      }),
                              child: const Text('ถอนคำร้อง'))
                      ])))
      ]),
    );
  }
}
