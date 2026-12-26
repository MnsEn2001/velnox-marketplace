import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'mobile_auth.dart';

class PrimaryProfileApi {
  const PrimaryProfileApi();
  Future<Map<String, dynamic>?> profile(String operation,
      [Map<String, dynamic> args = const {}]) async {
    final result = await MobileAuth.channel.invokeMapMethod<String, dynamic>(
        'profile', {'operation': operation, ...args});
    if (result == null) return null;
    if (result['id'] is! String ||
        result['name'] is! String ||
        result['email'] is! String ||
        result['emailVerified'] is! bool)
      throw const FormatException('Invalid profile');
    return {
      for (final key in [
        'id',
        'name',
        'email',
        'phone',
        'emailVerified',
        'memberSince',
        'avatarUrl',
        'coverUrl'
      ])
        if (result.containsKey(key)) key: result[key]
    };
  }

  Future<Uint8List> media(String path) async {
    if (!RegExp(
            r'^/api/mobile-auth/provisional/commerce/media/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
        .hasMatch(path)) throw const FormatException('Invalid media');
    final bytes = await MobileAuth.channel.invokeMethod<Uint8List>(
        'profile', {'operation': 'media', 'path': path});
    if (bytes == null || bytes.isEmpty || bytes.length > 5242880)
      throw const FormatException('Invalid image');
    return bytes;
  }
}

class PrimaryProfileScreen extends StatefulWidget {
  const PrimaryProfileScreen(
      {super.key, required this.ownerId, this.api = const PrimaryProfileApi()});
  final String ownerId;
  final PrimaryProfileApi api;
  @override
  State<PrimaryProfileScreen> createState() => _ProfileState();
}

class _ProfileState extends State<PrimaryProfileScreen> {
  final name = TextEditingController(), phone = TextEditingController();
  Map<String, dynamic>? profile;
  Uint8List? avatar, cover;
  bool busy = false;
  String? error;
  @override
  void initState() {
    super.initState();
    load();
  }

  void evict() {
    if (avatar != null) MemoryImage(avatar!).evict();
    if (cover != null) MemoryImage(cover!).evict();
  }

  @override
  void dispose() {
    evict();
    name.dispose();
    phone.dispose();
    super.dispose();
  }

  Future<void> load(
      [String? operation, Map<String, dynamic> args = const {}]) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (operation != null) {
        final changed = await widget.api.profile(operation, args);
        if (changed == null) return;
        if (changed['id'] != widget.ownerId)
          throw const FormatException('Wrong owner');
      }
      final read = await widget.api.profile('get');
      if (read == null || read['id'] != widget.ownerId)
        throw const FormatException('Wrong owner');
      Uint8List? a, c;
      bool mediaFailed = false;
      if (read['avatarUrl'] is String) {
        try {
          a = await widget.api.media(read['avatarUrl'] as String);
        } catch (_) {
          mediaFailed = true;
        }
      }
      if (read['coverUrl'] is String) {
        try {
          c = await widget.api.media(read['coverUrl'] as String);
        } catch (_) {
          mediaFailed = true;
        }
      }
      if (mounted) {
        evict();
        setState(() {
          profile = read;
          avatar = a;
          cover = c;
          if (mediaFailed) error = 'โหลดรูปภาพไม่ได้ กรุณาลองรีเฟรช';
          name.text = read['name'] as String;
          phone.text = read['phone']?.toString() ?? '';
        });
      }
    } catch (_) {
      if (mounted)
        setState(() => error = 'ไม่สามารถโหลดหรือบันทึกข้อมูลได้ กรุณาลองใหม่');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('โปรไฟล์'), actions: [
        IconButton(
            onPressed: busy ? null : () => load(),
            icon: const Icon(Icons.refresh))
      ]),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (busy) const LinearProgressIndicator(),
        if (error != null)
          Text(error!, style: const TextStyle(color: Colors.red)),
        if (profile != null) ...[
          AspectRatio(
              aspectRatio: 3,
              child: cover == null
                  ? const ColoredBox(color: Colors.blueGrey)
                  : Image.memory(cover!, fit: BoxFit.cover)),
          TextButton(
              onPressed:
                  busy ? null : () => load('pickUpload', {'kind': 'cover'}),
              child: const Text('เปลี่ยนรูปปก')),
          Center(
              child: CircleAvatar(
                  radius: 38,
                  backgroundImage: avatar == null ? null : MemoryImage(avatar!),
                  child: avatar == null ? const Icon(Icons.person) : null)),
          TextButton(
              onPressed:
                  busy ? null : () => load('pickUpload', {'kind': 'avatar'}),
              child: const Text('เปลี่ยนรูปโปรไฟล์')),
          Text(profile!['email'].toString()),
          if (profile!['emailVerified'] == false)
            const Text('ยังไม่ได้ยืนยันอีเมล'),
          TextField(
              controller: name,
              enabled: !busy,
              decoration: const InputDecoration(labelText: 'ชื่อ')),
          TextField(
              controller: phone,
              enabled: !busy,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'เบอร์โทร')),
          FilledButton(
              onPressed: busy
                  ? null
                  : () {
                      if (name.text.trim().isEmpty) {
                        setState(() => error = 'กรุณากรอกชื่อ');
                        return;
                      }
                      load('update',
                          {'name': name.text.trim(), 'phone': phone.text.trim()});
                    },
              child: const Text('บันทึก'))
        ]
      ]));
}
