import 'primary_personalization.dart';
import 'primary_customer_support.dart';
import 'dart:io';
import 'package:flutter/material.dart';
import 'mobile_auth.dart';
import 'primary_password_change.dart';
import 'primary_sessions.dart';
import 'catalog.dart';
import 'public_catalog_image.dart';
import 'primary_commerce.dart';
import 'delivery_preview.dart';
import 'primary_profile.dart';
import 'primary_orders.dart';
import 'primary_chat.dart';
import 'primary_wishlist.dart';
import 'primary_notifications.dart';

typedef SearchProducts = Future<List<Product>> Function(String);
typedef LoadPurchaseChoices = Future<List<PurchaseChoice>> Function(String);

void main() {
  final catalog = Catalog(const String.fromEnvironment('VELNOX_CATALOG_ORIGIN',
      defaultValue: publicCatalogOrigin));
  runApp(VelShop(
      search: catalog.endpoint('') == null ? null : catalog.search,
      detail: catalog.detail));
}

class VelShop extends StatelessWidget {
  const VelShop({super.key, this.search, this.detail});
  final SearchProducts? search;
  final LoadPurchaseChoices? detail;
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'VelShop',
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff10b981)),
          scaffoldBackgroundColor: const Color(0xfff8fafc),
          useMaterial3: true,
        ),
        home: Market(search: search, detail: detail),
      );
}

class Market extends StatefulWidget {
  const Market({super.key, required this.search, this.detail});
  final SearchProducts? search;
  final LoadPurchaseChoices? detail;
  @override
  State<Market> createState() => _MarketState();
}

class _MarketState extends State<Market> {
  final query = TextEditingController();
  Future<List<Product>>? pending;
  final _adding = <String>{};
  String? _personalizedOwner;
  int _personalizationEpoch = 0;
  void _refreshPersonalization() {
    if (mounted)
      setState(() {
        _personalizedOwner = null;
        _personalizationEpoch++;
      });
  }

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
          actions: [
            if (Platform.isIOS)
              MobileAccountButton(onChanged: _refreshPersonalization)
          ],
        ),
        body: SafeArea(
            child: Column(children: [
          if (Platform.isIOS)
            PersonalizedMarketRail(
                key: ValueKey(_personalizationEpoch),
                onConsent: (owner) => _personalizedOwner = owner,
                onSearch: (name) {
                  query.text = name;
                  refresh();
                }),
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
                          leading: products[i].imageUrl == null
                              ? null
                              : PublicCatalogImage(url: products[i].imageUrl!),
                          title: Text(products[i].name),
                          onTap: Platform.isIOS && products[i].available == true
                              ? () async {
                                  final product = products[i];
                                  try {
                                    final account =
                                        await const MobileAuth().account();
                                    if (!context.mounted) return;
                                    if (account?['accountType'] !=
                                            'marketplace' ||
                                        !primaryChatId(account?['id'])) {
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(const SnackBar(
                                              content: Text(
                                                  'กรุณาเข้าสู่ระบบก่อน')));
                                      return;
                                    }
                                    if (_personalizedOwner == account!['id']) {
                                      try {
                                        await const MobileAuth()
                                            .personalization(account['id']!, {
                                          'action': 'view',
                                          'productId': product.id
                                        });
                                      } catch (_) {
                                        /* optional personalization never blocks a purchase */
                                      }
                                      if (!context.mounted) return;
                                    }
                                    Navigator.of(context).push(
                                        MaterialPageRoute(
                                            builder: (_) =>
                                                DeliveryPreviewScreen(
                                                    ownerId: account['id']!,
                                                    displayLines: [
                                                      CheckoutReviewLine(
                                                          name: product.name,
                                                          quantity: 1,
                                                          priceSatang:
                                                              product.satang,
                                                          shopName:
                                                              product.shopName,
                                                          imageUrl:
                                                              product.imageUrl)
                                                    ],
                                                    buyNow: {
                                                      'productId': product.id,
                                                      'quantity': 1
                                                    })));
                                  } catch (_) {
                                    if (context.mounted)
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(const SnackBar(
                                              content: Text(
                                                  'ไม่สามารถยืนยันบัญชีได้ กรุณาลองใหม่')));
                                  }
                                }
                              : null,
                          subtitle: Text([
                            if (products[i].shopName.isNotEmpty)
                              products[i].shopName,
                            if (products[i].available == false) 'สินค้าหมด',
                            if (products[i].available == null)
                              'ยังไม่ทราบจำนวนสต็อก',
                            if (Platform.isIOS && products[i].available == true)
                              'แตะเพื่อตรวจสอบค่าจัดส่ง',
                          ].join(' · ')),
                          trailing:
                              Row(mainAxisSize: MainAxisSize.min, children: [
                            Text(products[i].price),
                            if (Platform.isIOS && primaryChatId(products[i].id))
                              IconButton(
                                  tooltip: 'รายการโปรด',
                                  icon: const Icon(Icons.favorite_border),
                                  onPressed: () async {
                                    try {
                                      final account =
                                          await const MobileAuth().account();
                                      if (!context.mounted) return;
                                      if (account?['accountType'] !=
                                              'marketplace' ||
                                          !primaryChatId(account?['id'])) {
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content: Text(
                                                    'กรุณาเข้าสู่ระบบก่อน')));
                                        return;
                                      }
                                      Navigator.of(context).push(
                                          MaterialPageRoute(
                                              builder: (_) =>
                                                  PrimaryWishlistScreen(
                                                      ownerId: account!['id']!,
                                                      product: products[i])));
                                    } catch (_) {
                                      if (context.mounted)
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content: Text(
                                                    'เปิดรายการโปรดไม่ได้ กรุณาลองใหม่')));
                                    }
                                  }),
                            if (Platform.isIOS &&
                                primaryChatId(products[i].shopId))
                              IconButton(
                                  tooltip: 'คุยกับร้านค้า',
                                  icon: const Icon(Icons.chat_bubble_outline),
                                  onPressed: () async {
                                    try {
                                      final account =
                                          await const MobileAuth().account();
                                      if (!context.mounted) return;
                                      if (account?['accountType'] !=
                                              'marketplace' ||
                                          !primaryChatId(account?['id'])) {
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content: Text(
                                                    'กรุณาเข้าสู่ระบบก่อน')));
                                        return;
                                      }
                                      Navigator.of(context).push(
                                          MaterialPageRoute(
                                              builder: (_) => PrimaryChatScreen(
                                                  ownerId: account!['id']!,
                                                  shopId: products[i].shopId)));
                                    } catch (_) {
                                      if (context.mounted)
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content: Text(
                                                    'เปิดข้อความไม่ได้ กรุณาลองใหม่')));
                                    }
                                  }),
                            if (Platform.isIOS && products[i].available == true)
                              IconButton(
                                  tooltip: 'เพิ่มลงรถเข็น',
                                  icon: const Icon(Icons.add_shopping_cart),
                                  onPressed: () async {
                                    try {
                                      final productId = products[i].id;
                                      final account =
                                          await const MobileAuth().account();
                                      if (!context.mounted) return;
                                      if (account?['accountType'] !=
                                              'marketplace' ||
                                          !primaryChatId(account?['id'])) {
                                        throw const FormatException(
                                            'Buyer account required');
                                      }
                                      if (widget.detail == null ||
                                          _adding.contains(productId)) return;
                                      _adding.add(productId);
                                      try {
                                        final choices =
                                            await widget.detail!(productId);
                                        if (!context.mounted) return;
                                        final choice = choices.length == 1 &&
                                                choices.single.variantId == null
                                            ? choices.single
                                            : await showDialog<PurchaseChoice>(
                                                context: context,
                                                builder: (ctx) => SimpleDialog(
                                                        title: const Text(
                                                            'เลือกตัวเลือกสินค้า'),
                                                        children: [
                                                          for (final option
                                                              in choices)
                                                            SimpleDialogOption(
                                                                onPressed: option
                                                                            .stock >
                                                                        0
                                                                    ? () => Navigator
                                                                        .pop(
                                                                            ctx,
                                                                            option)
                                                                    : null,
                                                                child: Text(
                                                                    '${option.label} · ${option.price} · ${option.stock > 0 ? "เหลือ ${option.stock}" : "หมด"}'))
                                                        ]));
                                        if (choice == null || !context.mounted)
                                          return;
                                        if (choice.stock < 1)
                                          throw const FormatException(
                                              'Stock unavailable');
                                        await const PrimaryCommerce()
                                            .call('add', {
                                          'ownerId': account!['id']!,
                                          'productId': productId,
                                          'variantId': choice.variantId,
                                          'quantity': 1
                                        });
                                      } finally {
                                        _adding.remove(productId);
                                      }
                                      if (context.mounted)
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content:
                                                    Text('เพิ่มลงรถเข็นแล้ว')));
                                    } catch (_) {
                                      if (context.mounted)
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(const SnackBar(
                                                content: Text(
                                                    'เพิ่มไม่ได้ กรุณาเข้าสู่ระบบหรือลองใหม่')));
                                    }
                                  })
                          ])),
                    );
                  })),
        ])),
      );
}

/// Account-only QA surface. Existing catalogue and its visual layout stay unchanged.
class MobileAccountButton extends StatefulWidget {
  const MobileAccountButton({super.key, this.onChanged});
  final VoidCallback? onChanged;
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
        final credentials = await showDialog<Map<String, String>>(
            context: context, builder: (_) => const MobileCredentialsDialog());
        if (credentials == null) return;
        if (credentials['mode'] == 'register') {
          final registered = await auth.register(credentials['name']!,
              credentials['email']!, credentials['password']!);
          if (mounted && registered)
            ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
                content:
                    Text('ได้รับคำขอสมัครสมาชิกแล้ว กรุณาลองเข้าสู่ระบบ')));
          return;
        }
        user =
            await auth.login(credentials['email']!, credentials['password']!);
        if (user != null && mounted) widget.onChanged?.call();
      }
      if (!mounted || user == null) return;
      final signedUser = user;
      final logout = await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: const Text("บัญชี VelShop"),
          content: Text(
              '${signedUser['name'] ?? ''}\n${signedUser['email']}\n${signedUser["emailVerified"] == "false" ? "ยังไม่ได้ยืนยันอีเมล\n" : ""}\nชำระเงินเมื่อระบบพร้อม (Stripe Sandbox เท่านั้น)'),
          actions: [
            if (signedUser['accountType'] == 'marketplace') ...[
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => PrimaryNotificationsScreen(
                            ownerId: signedUser['id']!)));
                  },
                  child: const Text('การแจ้งเตือน')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) =>
                            PrimaryWishlistScreen(ownerId: signedUser['id']!)));
                  },
                  child: const Text('รายการโปรด')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) =>
                            PrimaryChatScreen(ownerId: signedUser['id']!)));
                  },
                  child: const Text('ข้อความ')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) =>
                            PrimaryOrdersScreen(ownerId: signedUser['id']!)));
                  },
                  child: const Text('คำสั่งซื้อ')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) =>
                            PrimaryProfileScreen(ownerId: signedUser['id']!)));
                  },
                  child: const Text('แก้ไขโปรไฟล์')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => PrimaryPasswordChangeScreen(
                            ownerId: signedUser['id']!)));
                  },
                  child: const Text('เปลี่ยนรหัสผ่าน')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) =>
                            PrimarySessionsScreen(ownerId: signedUser['id']!)));
                  },
                  child: const Text('ความปลอดภัยบัญชี')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => PrimaryCustomerSupportScreen(
                            ownerId: signedUser['id']!)));
                  },
                  child: const Text('ติดต่อฝ่ายช่วยเหลือ')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context)
                        .push(MaterialPageRoute(
                            builder: (_) => PersonalizationSettingsScreen(
                                owner: signedUser['id']!)))
                        .then((_) => widget.onChanged?.call());
                  },
                  child: const Text('การแนะนำและความเป็นส่วนตัว')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => PrimaryCommerceScreen(
                            addresses: false, ownerId: signedUser['id']!)));
                  },
                  child: const Text('รถเข็น')),
              TextButton(
                  onPressed: () {
                    Navigator.pop(dialog, false);
                    Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => PrimaryCommerceScreen(
                            addresses: true, ownerId: signedUser['id']!)));
                  },
                  child: const Text('ที่อยู่จัดส่ง')),
            ],
            TextButton(
                onPressed: () => Navigator.pop(dialog, false),
                child: const Text('ปิด')),
            TextButton(
                onPressed: () => Navigator.pop(dialog, true),
                child: const Text('ออกจากระบบ')),
          ],
        ),
      );
      if (logout == true) {
        await auth.logout();
        if (mounted) widget.onChanged?.call();
      }
    } catch (error) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(mobileAuthErrorMessage(error))));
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

class MobileCredentialsDialog extends StatefulWidget {
  const MobileCredentialsDialog();
  @override
  State<MobileCredentialsDialog> createState() =>
      MobileCredentialsDialogState();
}

class MobileCredentialsDialogState extends State<MobileCredentialsDialog> {
  final email = TextEditingController();
  final password = TextEditingController();
  final confirmation = TextEditingController();
  bool attempted = false;
  final name = TextEditingController();
  bool register = false;
  bool consent = false;
  final form = GlobalKey<FormState>();
  @override
  void dispose() {
    email.dispose();
    password.dispose();
    confirmation.dispose();
    name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text(register ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ'),
        content: SingleChildScrollView(
            child: Form(
                key: form,
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  if (register)
                    TextFormField(
                        controller: name,
                        decoration: const InputDecoration(labelText: 'ชื่อ'),
                        validator: (v) =>
                            v == null || v.trim().isEmpty ? 'ระบุชื่อ' : null),
                  TextFormField(
                      controller: email,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(labelText: 'อีเมล'),
                      validator: (v) => v == null ||
                              !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')
                                  .hasMatch(v.trim())
                          ? 'ระบุอีเมลให้ถูกต้อง'
                          : null),
                  TextFormField(
                      controller: password,
                      obscureText: true,
                      decoration: InputDecoration(
                          labelText: 'รหัสผ่าน',
                          helperText: register
                              ? '8 ตัวอักษรขึ้นไป มีตัวอักษรภาษาอังกฤษและตัวเลข'
                              : null),
                      validator: (v) => register
                          ? registrationPasswordError(v)
                          : (v == null || v.isEmpty ? 'ระบุรหัสผ่าน' : null)),
                  if (register)
                    TextFormField(
                        controller: confirmation,
                        obscureText: true,
                        decoration:
                            const InputDecoration(labelText: 'ยืนยันรหัสผ่าน'),
                        validator: (v) =>
                            v != password.text || (v ?? '').isEmpty
                                ? 'รหัสผ่านไม่ตรงกัน'
                                : null),
                  if (register)
                    CheckboxListTile(
                        value: consent,
                        onChanged: (v) => setState(() => consent = v ?? false),
                        title: const Text(
                            'ยอมรับข้อกำหนดและนโยบายความเป็นส่วนตัว')),
                  if (register)
                    TextButton(
                      onPressed: () => showDialog<void>(
                        context: context,
                        builder: (dialog) => AlertDialog(
                          title: const Text('ข้อมูลก่อนเปิดบริการ'),
                          content: const SingleChildScrollView(
                            child: Text('Velnox อยู่ในระยะทดสอบ การชำระเงินใช้ Stripe Sandbox เท่านั้น ยังไม่เรียกเก็บเงินจริงหรือจัดส่งจริง โปรดอย่าใส่ข้อมูลบัตรจริง\n\nข้อมูลบัญชีและการเข้าสู่ระบบ โปรไฟล์ ที่อยู่ ข้อความ และข้อมูลการซื้อขายที่คุณให้ จะถูกส่งไปยัง Cloudflare และ Neon ที่เว็บไซต์และแอปใช้ร่วมกัน รูปที่อัปโหลดอาจจัดเก็บใน R2 คุณสามารถเปิด ปิด และล้างประวัติการดูสินค้าสำหรับคำแนะนำได้\n\nข้อมูลนี้ยังไม่ใช่ข้อกำหนดและนโยบายฉบับสมบูรณ์สำหรับเปิดบริการเชิงพาณิชย์'),
                          ),
                          actions: [TextButton(onPressed: () => Navigator.pop(dialog), child: const Text('กลับ'))],
                        ),
                      ),
                      child: const Text('อ่านข้อกำหนดและข้อมูลความเป็นส่วนตัว'),
                    ),
                  if (register && attempted && !consent)
                    const Text('กรุณายอมรับข้อกำหนด',
                        style: TextStyle(color: Colors.red)),
                  TextButton(
                      onPressed: () => setState(() {
                            register = !register;
                            attempted = false;
                            confirmation.clear();
                          }),
                      child:
                          Text(register ? 'กลับไปเข้าสู่ระบบ' : 'สร้างบัญชี')),
                ]))),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('ยกเลิก')),
          TextButton(
              onPressed: () {
                setState(() => attempted = true);
                if (form.currentState!.validate() && (!register || consent))
                  Navigator.pop(context, {
                    'mode': register ? 'register' : 'login',
                    'email': email.text.trim(),
                    'password': password.text,
                    'name': name.text.trim()
                  });
              },
              child: const Text('ดำเนินการต่อ')),
        ],
      );
}
