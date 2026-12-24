import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'mobile_auth.dart';

class PrimaryPasswordChangeScreen extends StatefulWidget {
  const PrimaryPasswordChangeScreen(
      {super.key, required this.ownerId, this.auth = const MobileAuth()});
  final String ownerId;
  final MobileAuth auth;
  @override
  State<PrimaryPasswordChangeScreen> createState() => _PasswordState();
}

class _PasswordState extends State<PrimaryPasswordChangeScreen> {
  final current = TextEditingController(),
      next = TextEditingController(),
      confirm = TextEditingController();
  bool enabled = false, busy = false, loading = true, changed = false;
  String? error;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final ready = await widget.auth.passwordChangeAvailable();
      final me = await widget.auth.account();
      if (mounted)
        setState(() {
          enabled = ready &&
              me?['id'] == widget.ownerId &&
              me?['accountType'] == 'marketplace';
          loading = false;
        });
    } catch (_) {
      if (mounted)
        setState(() {
          loading = false;
        });
    }
  }

  bool get valid =>
      current.text.isNotEmpty &&
      current.text.length <= 128 &&
      registrationPasswordError(next.text) == null &&
      current.text != next.text &&
      next.text == confirm.text;
  void clear() {
    current.clear();
    next.clear();
    confirm.clear();
  }

  Future<void> save() async {
    if (busy || !valid || !enabled) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final ok = await widget.auth
          .changePassword(widget.ownerId, current.text, next.text);
      if (!mounted) return;
      clear();
      if (ok) {
        setState(() {
          changed = true;
          enabled = false;
        });
      } else {
        setState(() {
          error = 'ยืนยันการเปลี่ยนรหัสผ่านไม่ได้ กรุณาเข้าสู่ระบบอีกครั้ง';
          enabled = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      clear();
      final code = e is PlatformException ? e.code : '';
      setState(() {
        error = code == 'INVALID_CURRENT_PASSWORD'
            ? 'รหัสผ่านปัจจุบันไม่ถูกต้อง'
            : code == 'RATE_LIMITED'
                ? 'มีคำขอมากเกินไป กรุณารอสักครู่'
                : 'ยืนยันการเปลี่ยนรหัสผ่านไม่ได้ กรุณาเข้าสู่ระบบอีกครั้ง';
        if (code != 'INVALID_CURRENT_PASSWORD' && code != 'RATE_LIMITED')
          enabled = false;
      });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    current.dispose();
    next.dispose();
    confirm.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('เปลี่ยนรหัสผ่าน')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          if (loading) const Center(child: CircularProgressIndicator()),
          if (changed) const Text('เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่'),
          if (!loading && !enabled && !changed && error == null)
            const Text('ยังไม่สามารถเปลี่ยนรหัสผ่านได้'),
          if (enabled) ...[
            const Text('เมื่อบันทึกสำเร็จจะออกจากระบบบนทุกอุปกรณ์'),
            TextField(
                controller: current,
                enabled: !busy,
                obscureText: true,
                enableSuggestions: false,
                autocorrect: false,
                maxLength: 128,
                onChanged: (_) => setState(() {}),
                decoration:
                    const InputDecoration(labelText: 'รหัสผ่านปัจจุบัน')),
            TextField(
                controller: next,
                enabled: !busy,
                obscureText: true,
                enableSuggestions: false,
                autocorrect: false,
                maxLength: 128,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                    labelText: 'รหัสผ่านใหม่',
                    helperText: '8 ตัวขึ้นไป มีตัวอักษรภาษาอังกฤษและตัวเลข')),
            TextField(
                controller: confirm,
                enabled: !busy,
                obscureText: true,
                enableSuggestions: false,
                autocorrect: false,
                maxLength: 128,
                onChanged: (_) => setState(() {}),
                decoration:
                    const InputDecoration(labelText: 'ยืนยันรหัสผ่านใหม่')),
            FilledButton(
                onPressed: valid && !busy ? save : null,
                child: const Text('บันทึกรหัสผ่านใหม่')),
          ],
          if (error != null)
            Text(error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ]),
      );
}
