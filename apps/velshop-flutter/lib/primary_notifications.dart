import 'package:flutter/material.dart';
import 'primary_commerce.dart';
import 'primary_chat.dart';
import 'primary_orders.dart';

class PrimaryNotificationsScreen extends StatefulWidget {
  const PrimaryNotificationsScreen(
      {super.key, required this.ownerId, this.api = const PrimaryCommerce()});
  final String ownerId;
  final PrimaryCommerce api;
  @override
  State<PrimaryNotificationsScreen> createState() =>
      _PrimaryNotificationsState();
}

class _PrimaryNotificationsState extends State<PrimaryNotificationsScreen> {
  late final String owner = widget.ownerId;
  List<Map<String, dynamic>> rows = [];
  bool busy = false;
  String? error;
  Future<Map<String, dynamic>> call(String operation,
          [Map<String, dynamic> args = const {}]) =>
      widget.api.call(operation, {...args, 'ownerId': owner});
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
      rows = [];
    });
    try {
      final response = await call('notifications');
      final items = response['items'];
      if (items is! List || items.length > 100)
        throw const FormatException('Invalid notifications');
      final next = items.map((e) {
        final row = Map<String, dynamic>.from(e as Map);
        if (row['id'] is! String ||
            !RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
                .hasMatch(row['id'] as String) ||
            row['title'] is! String ||
            row['isRead'] is! bool ||
            (row['message'] != null && row['message'] is! String)) {
          throw const FormatException('Invalid notification');
        }
        return row;
      }).toList();
      if (next.map((r) => r['id']).toSet().length != next.length) {
        throw const FormatException('Duplicate notifications');
      }
      if (mounted) setState(() => rows = next);
    } catch (_) {
      if (mounted)
        setState(() => error = 'โหลดการแจ้งเตือนไม่ได้ กรุณาลองใหม่');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<bool> change(String operation, [String? id]) async {
    if (busy) return false;
    setState(() {
      busy = true;
      error = null;
    });
    bool ok = false;
    try {
      final r = await call(operation, {if (id != null) 'id': id});
      if (r['updated'] != true)
        throw const FormatException('Invalid notification reply');
      ok = true;
    } catch (_) {
      if (mounted)
        setState(() {
          rows = [];
          error = 'อัปเดตการแจ้งเตือนไม่สำเร็จ';
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
    if (ok && mounted) await load();
    return ok && mounted && error == null;
  }

  Future<void> open(Map<String, dynamic> row) async {
    if (busy) return;
    if (!await change('notificationRead', row['id'] as String)) return;
    if (!mounted) return;
    final link = row['link'];
    if (link == 'messages') {
      Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => PrimaryChatScreen(ownerId: owner)));
    } else if (link is String && link.startsWith('order:')) {
      Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => PrimaryOrdersScreen(ownerId: owner)));
    }
  }

  Future<void> dismissAll() async {
    final confirmed = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
                title: const Text('ล้างการแจ้งเตือนทั้งหมด?'),
                content: const Text('ลบการแจ้งเตือนเท่านั้น ไม่ลบคำสั่งซื้อหรือข้อความ'),
                actions: [
                  TextButton(
                      onPressed: () => Navigator.pop(c, false),
                      child: const Text('ยกเลิก')),
                  TextButton(
                      onPressed: () => Navigator.pop(c, true),
                      child: const Text('ล้างทั้งหมด'))
                ]));
    if (confirmed == true && mounted) await change('notificationsDismissAll');
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('การแจ้งเตือน'), actions: [
        IconButton(
            tooltip: 'รีเฟรช',
            onPressed: busy ? null : load,
            icon: const Icon(Icons.refresh)),
        IconButton(
            tooltip: 'อ่านทั้งหมด',
            onPressed: busy || rows.isEmpty
                ? null
                : () => change('notificationsReadAll'),
            icon: const Icon(Icons.done_all)),
        IconButton(
            tooltip: 'ล้างทั้งหมด',
            onPressed: busy || rows.isEmpty ? null : dismissAll,
            icon: const Icon(Icons.delete_sweep_outlined))
      ]),
      body: Column(children: [
        if (busy) const LinearProgressIndicator(),
        if (error != null)
          Padding(
              padding: const EdgeInsets.all(16),
              child: Column(children: [
                Text(error!),
                TextButton(onPressed: busy ? null : load,
                    child: const Text('ลองใหม่'))
              ])),
        if (!busy && error == null && rows.isEmpty)
          const Padding(
              padding: EdgeInsets.all(24), child: Text('ยังไม่มีการแจ้งเตือน')),
        Expanded(
            child: ListView.builder(
                itemCount: rows.length,
                itemBuilder: (c, i) {
                  final item = rows[i], read = rows[i]['isRead'] == true;
                  return ListTile(
                      leading: Icon(
                          item['type'] == 'chat'
                              ? Icons.chat_bubble_outline
                              : Icons.receipt_long_outlined,
                          color: read
                              ? Colors.grey
                              : Theme.of(context).colorScheme.primary),
                      title: Text(item['title'].toString(),
                          style: TextStyle(
                              fontWeight:
                                  read ? FontWeight.normal : FontWeight.bold)),
                      subtitle: item['message'] is String ? Text(item['message'] as String) : null,
                      onTap: busy ? null : () => open(item),
                      trailing: IconButton(
                          tooltip: 'ลบการแจ้งเตือน',
                          icon: const Icon(Icons.delete_outline),
                          onPressed: busy
                              ? null
                              : () => change('notificationDismiss',
                                  item['id'] as String)));
                }))
      ]));
}
