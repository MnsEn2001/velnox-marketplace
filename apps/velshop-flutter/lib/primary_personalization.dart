import 'package:flutter/material.dart';
import 'mobile_auth.dart';

final _id = RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
Map<String, dynamic> decodePersonalization(
    Map<String, dynamic>? data, String owner) {
  if (!_id.hasMatch(owner) ||
      data?['owner'] != owner ||
      data?['enabled'] is! bool ||
      data?['windowDays'] != 30) {
    throw const FormatException('Invalid personalization');
  }
  List<Map<String, dynamic>> rows(String key, bool recent) {
    final raw = data![key];
    if (raw is! List || raw.length > 12)
      throw const FormatException('Invalid list');
    final seen = <String>{};
    return raw.map((entry) {
      final row = Map<String, dynamic>.from(entry as Map);
      final id = row['productId'], name = row['name'], shop = row['shopName'];
      if (id is! String ||
          !_id.hasMatch(id) ||
          !seen.add(id) ||
          name is! String ||
          name.isEmpty ||
          name.length > 400 ||
          shop is! String ||
          shop.isEmpty ||
          shop.length > 400 ||
          (recent &&
              DateTime.tryParse(row['viewedAt'] as String? ?? '') == null)) {
        throw const FormatException('Invalid product');
      }
      return <String, dynamic>{
        'productId': id,
        'name': name,
        'shopName': shop,
        if (recent) 'viewedAt': row['viewedAt']
      };
    }).toList(growable: false);
  }

  final recent = rows('recent', true), picks = rows('recommendations', false);
  if ((data!['enabled'] == false && (recent.isNotEmpty || picks.isNotEmpty)) ||
      picks.any((p) => recent.any((r) => r['productId'] == p['productId']))) {
    throw const FormatException('Invalid consent response');
  }
  return {
    'enabled': data['enabled'],
    'recent': recent,
    'recommendations': picks
  };
}

class PersonalizationSettingsScreen extends StatefulWidget {
  const PersonalizationSettingsScreen(
      {super.key, required this.owner, this.api = const MobileAuth()});
  final String owner;
  final MobileAuth api;
  @override
  State<PersonalizationSettingsScreen> createState() =>
      _PersonalizationSettingsScreenState();
}

class _PersonalizationSettingsScreenState
    extends State<PersonalizationSettingsScreen> {
  Map<String, dynamic>? data;
  bool busy = false, failed = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load([String? action]) async {
    if (busy) return;
    final owner = widget.owner;
    setState(() {
      busy = true;
      failed = false;
    });
    try {
      final result = decodePersonalization(
          await widget.api.personalization(
              owner, action == null ? null : {'action': action}),
          owner);
      if (mounted && widget.owner == owner) setState(() => data = result);
    } catch (_) {
      if (mounted && widget.owner == owner)
        setState(() {
          failed = true;
          data = null;
        });
    } finally {
      if (mounted && widget.owner == owner) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('การแนะนำและความเป็นส่วนตัว')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text(
            'ปิดไว้เป็นค่าเริ่มต้น เมื่อเปิด ใช้เฉพาะสินค้าที่เปิดดูใน 30 วันที่ผ่านมา ไม่เก็บที่อยู่ ข้อมูลชำระเงิน หรือคำค้น ปิดและล้างประวัติได้ตลอดเวลา'),
        const SizedBox(height: 12),
        if (failed) const Text('ไม่สามารถตรวจสอบสถานะได้'),
        if (busy) const LinearProgressIndicator(),
        if (data != null) ...[
          Text(data!['enabled'] == true
              ? 'เปิดการแนะนำตามความสนใจ'
              : 'ปิดการแนะนำตามความสนใจ'),
          FilledButton(
              onPressed: busy
                  ? null
                  : () => load(data!['enabled'] == true ? 'disable' : 'enable'),
              child: Text(data!['enabled'] == true
                  ? 'ปิดและล้างประวัติ'
                  : 'เปิดการแนะนำ')),
          if (data!['enabled'] == true) ...[
            OutlinedButton(
                onPressed: busy ? null : () => load('clear'),
                child: const Text('ล้างประวัติการดู')),
            const Text('การดูล่าสุด'),
            if ((data!['recent'] as List).isEmpty)
              const Text('ยังไม่มีประวัติการดู'),
            for (final p in data!['recent'] as List)
              ListTile(
                  title: Text(p['name'] as String),
                  subtitle: Text(p['shopName'] as String)),
            const Text('สินค้าตามความสนใจ'),
            for (final p in data!['recommendations'] as List)
              ListTile(
                  title: Text(p['name'] as String),
                  subtitle: Text(p['shopName'] as String)),
          ]
        ],
        OutlinedButton(
            onPressed: busy ? null : () => load(), child: const Text('รีเฟรช'))
      ]));
}

class PersonalizedMarketRail extends StatefulWidget {
  const PersonalizedMarketRail(
      {super.key,
      required this.onSearch,
      required this.onConsent,
      this.api = const MobileAuth()});
  final ValueChanged<String> onSearch;
  final ValueChanged<String?> onConsent;
  final MobileAuth api;
  @override
  State<PersonalizedMarketRail> createState() => _PersonalizedMarketRailState();
}

class _PersonalizedMarketRailState extends State<PersonalizedMarketRail> {
  List<Map<String, dynamic>> items = [];
  bool busy = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final account = await widget.api.account();
      final owner = account?['id'];
      if (account?['accountType'] != 'marketplace' ||
          owner == null ||
          !_id.hasMatch(owner)) {
        if (mounted) {
          widget.onConsent(null);
          setState(() => items = []);
        }
        return;
      }
      final data =
          decodePersonalization(await widget.api.personalization(owner), owner);
      if (mounted) {
        widget.onConsent(data['enabled'] == true ? owner : null);
        setState(() => items =
            List<Map<String, dynamic>>.from(data['recommendations'] as List));
      }
    } catch (_) {
      if (mounted) {
        widget.onConsent(null);
        setState(() => items = []);
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(children: [
        if (items.isNotEmpty)
          Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Align(
                  alignment: Alignment.centerLeft,
                  child: const Text('สินค้าตามความสนใจ'))),
        if (items.isNotEmpty)
          SizedBox(
              height: 72,
              child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  itemCount: items.length > 6 ? 6 : items.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 8),
                  itemBuilder: (_, i) => SizedBox(
                      width: 180,
                      child: OutlinedButton(
                          onPressed: () =>
                              widget.onSearch(items[i]['name'] as String),
                          child: Text(items[i]['name'] as String,
                              maxLines: 2, overflow: TextOverflow.ellipsis))))),
        if (items.isNotEmpty)
          TextButton(
              onPressed: busy ? null : load,
              child: const Text('รีเฟรชการแนะนำ')),
      ]);
}
