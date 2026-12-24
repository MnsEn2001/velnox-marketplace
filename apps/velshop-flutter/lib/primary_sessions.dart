import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'mobile_auth.dart';

class PrimarySessionsScreen extends StatefulWidget {
  const PrimarySessionsScreen(
      {super.key, required this.ownerId, this.auth = const MobileAuth()});
  final String ownerId;
  final MobileAuth auth;
  @override
  State<PrimarySessionsScreen> createState() => _PrimarySessionsState();
}

class _PrimarySessionsState extends State<PrimarySessionsScreen> {
  final password = TextEditingController();
  Map<String, dynamic>? summary;
  bool busy = false;
  String? message;
  @override
  void initState() {
    super.initState();
    load();
  }

  Map<String, dynamic>? decode(Map<String, dynamic>? data, bool revoke) {
    if (data == null ||
        data['owner'] != widget.ownerId ||
        data['currentSurface'] != 'mobile' ||
        data['currentExpiresAt'] is! String ||
        DateTime.tryParse(data['currentExpiresAt'] as String) == null)
      return null;
    for (final key in [
      'webCount',
      'mobileCount',
      'sellerCount',
      'otherCount',
      if (revoke) 'revokedCount'
    ]) {
      final v = data[key];
      if (v is! int || v < 0 || v > 100000000) return null;
    }
    if ((data['mobileCount'] as int) < 1 ||
        (data['webCount'] as int) +
                (data['mobileCount'] as int) +
                (data['sellerCount'] as int) !=
            (data['otherCount'] as int) + 1) return null;
    return data;
  }

  Future<void> load() async {
    setState(() {
      summary = null;
      busy = true;
      message = null;
    });
    try {
      final ready = await widget.auth.sessionManagementAvailable();
      final account = await widget.auth.account();
      if (!ready ||
          account?['id'] != widget.ownerId ||
          account?['accountType'] != 'marketplace')
        throw StateError('unavailable');
      final data =
          decode(await widget.auth.manageSessions(widget.ownerId), false);
      if (data == null) throw StateError('invalid summary');
      if (mounted) setState(() => summary = data);
    } catch (_) {
      if (mounted) setState(() => message = 'ไม่สามารถอ่านเซสชันจริงได้');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> revoke() async {
    if (busy ||
        summary == null ||
        summary!['otherCount'] == 0 ||
        password.text.isEmpty) return;
    setState(() {
      busy = true;
      message = null;
    });
    try {
      final data = decode(
          await widget.auth.manageSessions(widget.ownerId, password.text),
          true);
      if (data == null) throw StateError('invalid reply');
      if (mounted)
        setState(() {
          password.clear();
          summary = data;
          message = 'ออกจากเซสชันอื่นแล้ว ${data['revokedCount']} รายการ';
        });
    } catch (e) {
      if (mounted)
        setState(() {
          password.clear();
          final code = e is PlatformException ? e.code : '';
          if (code == 'INVALID_CURRENT_PASSWORD') {
            message = 'รหัสผ่านปัจจุบันไม่ถูกต้อง';
          } else if (code == 'RATE_LIMITED') {
            message = 'กรุณารอสักครู่แล้วลองใหม่';
          } else {
            summary = null;
            message = 'ไม่สามารถยืนยันการออกจากเซสชันอื่นได้ กรุณาโหลดใหม่';
          }
        });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('ความปลอดภัยบัญชี')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('การยืนยันสองขั้นตอนยังไม่เปิดใช้งานสำหรับบัญชีลูกค้า'),
        const SizedBox(height: 16),
        const Text('เซสชันที่ใช้งานอยู่'),
        if (summary != null) ...[
          const Text('เซสชันปัจจุบัน: มือถือ'),
          Text(
              'เซสชันนี้หมดอายุ: ${DateTime.parse(summary!['currentExpiresAt'] as String).toLocal()}'),
          Text('เว็บผู้ซื้อ: ${summary!['webCount']}'),
          Text('มือถือ: ${summary!['mobileCount']}'),
          Text('เว็บผู้ขาย: ${summary!['sellerCount']}'),
          Text('เซสชันอื่น: ${summary!['otherCount']}'),
          if (summary!['otherCount'] > 0) ...[
            TextField(
                controller: password,
                obscureText: true,
                autocorrect: false,
                enableSuggestions: false,
                enabled: !busy,
                maxLength: 128,
                onChanged: (_) => setState(() {}),
                decoration:
                    const InputDecoration(labelText: 'รหัสผ่านปัจจุบัน')),
            FilledButton(
                onPressed: busy || password.text.isEmpty ? null : revoke,
                child: const Text('ออกจากระบบเซสชันอื่นทั้งหมด')),
          ],
          const Text(
              'นับเฉพาะเซสชันที่ยังไม่หมดอายุ ไม่แสดงชื่ออุปกรณ์ที่ไม่ได้เก็บข้อมูล'),
        ] else if (!busy)
          OutlinedButton(onPressed: load, child: const Text('โหลดใหม่')),
        if (busy) const LinearProgressIndicator(),
        if (message != null) Text(message!),
      ]));
}
