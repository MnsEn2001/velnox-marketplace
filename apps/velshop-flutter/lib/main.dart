import 'dart:io';
import 'package:flutter/material.dart';
import 'mobile_auth.dart';
import 'catalog.dart';

typedef SearchProducts = Future<List<Product>> Function(String);

void main() {
  final catalog = Catalog(const String.fromEnvironment('VELNOX_CATALOG_ORIGIN',
      defaultValue: publicCatalogOrigin));
  runApp(VelShop(search: catalog.endpoint('') == null ? null : catalog.search));
}

class VelShop extends StatelessWidget {
  const VelShop({super.key, this.search});
  final SearchProducts? search;
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'VelShop',
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff10b981)),
          scaffoldBackgroundColor: const Color(0xfff8fafc),
          useMaterial3: true,
        ),
        home: Market(search: search),
      );
}

class Market extends StatefulWidget {
  const Market({super.key, required this.search});
  final SearchProducts? search;
  @override
  State<Market> createState() => _MarketState();
}

class _MarketState extends State<Market> {
  final query = TextEditingController();
  Future<List<Product>>? pending;
  @override
  void initState() {
    super.initState();
    pending = widget.search?.call('');
  }

  void refresh() {
    final next = widget.search?.call(query.text);
    setState(() {
      pending = next;
    });
  }

  @override
  void dispose() {
    query.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: const Text('VelShop · ตลาด'),
          actions: [if (Platform.isIOS) const MobileAccountButton()],
        ),
        body: SafeArea(
            child: Column(children: [
          if (widget.search != null)
            Padding(
                padding: const EdgeInsets.all(16),
                child: TextField(
                  controller: query,
                  maxLength: 80,
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => refresh(),
                  decoration: InputDecoration(
                    labelText: 'ค้นหาสินค้า',
                    suffixIcon: IconButton(
                        tooltip: 'ค้นหา',
                        onPressed: refresh,
                        icon: const Icon(Icons.search)),
                  ),
                )),
          Expanded(
              child: FutureBuilder<List<Product>>(
                  future: pending,
                  builder: (context, state) {
                    if (pending == null)
                      return const Center(
                          child: Text('ยังไม่ได้เชื่อมแค็ตตาล็อก'));
                    if (state.connectionState != ConnectionState.done)
                      return const Center(child: CircularProgressIndicator());
                    if (state.hasError)
                      return Center(
                          child:
                              Column(mainAxisSize: MainAxisSize.min, children: [
                        const Text('โหลดสินค้าไม่ได้'),
                        OutlinedButton(
                            onPressed: refresh, child: const Text('ลองใหม่')),
                      ]));
                    final products = state.data ?? const [];
                    if (products.isEmpty)
                      return const Center(child: Text('ไม่พบสินค้า'));
                    return ListView.builder(
                      itemCount: products.length,
                      itemBuilder: (_, i) => ListTile(
                          title: Text(products[i].name),
                          subtitle: Text([
                            if (products[i].shopName.isNotEmpty)
                              products[i].shopName,
                            if (products[i].available == false) 'สินค้าหมด',
                            if (products[i].available == null)
                              'ยังไม่ทราบจำนวนสต็อก',
                          ].join(' · ')),
                          trailing: Text(products[i].price)),
                    );
                  })),
        ])),
      );
}

/// Account-only QA surface. Existing catalogue and its visual layout stay unchanged.
class MobileAccountButton extends StatefulWidget {
  const MobileAccountButton({super.key});
  @override
  State<MobileAccountButton> createState() => _MobileAccountButtonState();
}

class _MobileAccountButtonState extends State<MobileAccountButton> {
  final auth = const MobileAuth();
  bool busy = false;

  Future<void> account() async {
    if (busy) return;
    setState(() => busy = true);
    try {
      var user = await auth.account();
      if (!mounted) return;
      if (user == null) {
        final code = await auth.prepare();
        if (code == null) throw const FormatException('Missing code');
        if (!mounted) return;
        final confirmed = await showDialog<bool>(
          context: context,
          builder: (dialog) => AlertDialog(
            title: const Text('ตรวจสอบรหัสอุปกรณ์'),
            content: Text('ตรวจสอบให้รหัสบนเว็บไซต์ตรงกันก่อนอนุมัติ\n\n$code'),
            actions: [
              TextButton(
                  onPressed: () => Navigator.pop(dialog, false),
                  child: const Text('ยกเลิก')),
              TextButton(
                  onPressed: () => Navigator.pop(dialog, true),
                  child: const Text('เปิดเว็บไซต์')),
            ],
          ),
        );
        if (confirmed != true) {
          await auth.cancel();
          return;
        }
        user = await auth.open();
      }
      if (!mounted || user == null) return;
      final signedUser = user;
      final logout = await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: const Text('บัญชี VelShop ที่ยืนยันแล้ว'),
          content: Text(
              '${signedUser['name'] ?? ''}\n${signedUser['email']}\n\nรุ่นทดสอบนี้ยังไม่เปิดซื้อขาย'),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(dialog, false),
                child: const Text('ปิด')),
            TextButton(
                onPressed: () => Navigator.pop(dialog, true),
                child: const Text('ออกจากระบบ')),
          ],
        ),
      );
      if (logout == true) await auth.logout();
    } catch (_) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
            content: Text('ไม่สามารถยืนยันบัญชีได้ กรุณาลองอีกครั้ง')));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: 'บัญชี',
        onPressed: busy ? null : account,
        icon: busy
            ? const SizedBox.square(
                dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
            : const Icon(Icons.person_outline),
      );
}
