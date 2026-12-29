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
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff10b981))
              .copyWith(primary: const Color(0xff0f172a),
                  secondary: const Color(0xff059669), surface: Colors.white),
          scaffoldBackgroundColor: const Color(0xfff8fafc),
          appBarTheme: const AppBarTheme(
            backgroundColor: Colors.white, foregroundColor: Color(0xff0f172a),
            elevation: 0, surfaceTintColor: Colors.transparent),
          filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(
            minimumSize: const Size(48, 48),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)))),
          outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(
            minimumSize: const Size(48, 48),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)))),
          inputDecorationTheme: InputDecorationTheme(
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            filled: true, fillColor: Colors.white),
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
                      itemBuilder: (_, i) {
                        final product = products[i];
                        return Card(
                          margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                          child: ListTile(
                            leading: product.imageUrl == null
                              ? const Icon(Icons.shopping_bag_outlined, color: Color(0xff64748b))
                              : PublicCatalogImage(url: product.imageUrl!),
                            title: Text(product.name),
                            subtitle: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text([
                                  if (product.shopName.isNotEmpty) product.shopName,
                                  if (product.available == false) 'สินค้าหมด',
                                  if (product.available == null) 'ยังไม่ทราบจำนวนสต็อก',
                                ].join(' · ')),
                                Text(product.price,
                                    style: const TextStyle(fontWeight: FontWeight.w700)),
                              ],
                            ),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: () async {
                              if (Platform.isIOS && _personalizedOwner != null) {
                                try {
                                  final account = await const MobileAuth().account();
                                  if (account != null &&
                                      account['accountType'] == 'marketplace' &&
                                      account['id'] == _personalizedOwner &&
                                      primaryChatId(product.id)) {
                                    await const MobileAuth().personalization(account['id']!, {
                                      'action': 'view', 'productId': product.id,
                                    });
                                  }
                                } catch (_) {
                                  // Consent-gated personalization is optional.
                                }
                              }
                              if (!context.mounted) return;
                              await Navigator.of(context).push(MaterialPageRoute(
                                builder: (_) => ProductDetailsScreen(
                                  product: product,
                                  loadChoices: widget.detail,
                                  commerceEnabled: Platform.isIOS,
                                  onAccountChanged: _refreshPersonalization,
                                ),
                              ));
                            },
                          ),
                        );
                      },
                    );
                  })),
        ])),
      );
}

/// Real published product details. Both read-only preview and iOS use the
/// same public catalog; only iOS exposes the existing native commerce bridge.
/// Buy-now and cart additions require the same confirmed variant/quantity.
class ProductDetailsScreen extends StatefulWidget {
  const ProductDetailsScreen({
    super.key, required this.product, required this.commerceEnabled,
    this.loadChoices, this.onAccountChanged,
  });

  final Product product;
  final bool commerceEnabled;
  final LoadPurchaseChoices? loadChoices;
  final VoidCallback? onAccountChanged;

  @override
  State<ProductDetailsScreen> createState() => _ProductDetailsState();
}

class _ProductDetailsState extends State<ProductDetailsScreen> {
  List<PurchaseChoice>? choices;
  PurchaseChoice? choice;
  int quantity = 1;
  int generation = 0;
  bool loading = false, busy = false, failed = false;

  @override
  void initState() {
    super.initState();
    refresh();
  }

  @override
  void dispose() {
    generation++;
    super.dispose();
  }

  Future<void> refresh() async {
    if (loading || busy || widget.loadChoices == null ||
        !primaryChatId(widget.product.id)) return;
    final gen = ++generation;
    setState(() {
      loading = true;
      failed = false;
      choices = null;
      choice = null;
      quantity = 1;
    });
    try {
      final data = await widget.loadChoices!(widget.product.id);
      if (data.isEmpty) throw const FormatException('Product unavailable');
      if (mounted && gen == generation) setState(() {
        choices = data;
        if (data.length == 1) choice = data.single;
      });
    } catch (_) {
      if (mounted && gen == generation) setState(() => failed = true);
    } finally {
      if (mounted && gen == generation) setState(() => loading = false);
    }
  }

  bool get purchaseReady => widget.commerceEnabled && !loading && !busy &&
      choice != null && choice!.satang > 0 && choice!.stock >= quantity && quantity >= 1 && quantity <= 99;

  Future<String?> account() async {
    final user = await const MobileAuth().account();
    if (!mounted) return null;
    if (user?['accountType'] != 'marketplace' || !primaryChatId(user?['id'])) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
        content: Text('กรุณาเข้าสู่ระบบด้วยปุ่มบัญชี')));
      return null;
    }
    return user!['id'];
  }

  Future<void> action(String type) async {
    if (!widget.commerceEnabled || busy) return;
    final selected = choice, qty = quantity;
    if ((type == 'buy' || type == 'cart') && !purchaseReady) return;
    setState(() => busy = true);
    try {
      final owner = await account();
      if (!mounted || owner == null) return;
      final product = widget.product;
      if (type == 'wishlist') {
        await Navigator.of(context).push(MaterialPageRoute(builder: (_) =>
          PrimaryWishlistScreen(ownerId: owner, product: product)));
      } else if (type == 'chat') {
        await Navigator.of(context).push(MaterialPageRoute(builder: (_) =>
          PrimaryChatScreen(ownerId: owner, shopId: product.shopId)));
      } else if (selected != null) {
        // Supply the same selected server-validated variant to either path.
        final args = <String, dynamic>{
          'productId': product.id, 'variantId': selected.variantId, 'quantity': qty,
        };
        if (type == 'cart') {
          await const PrimaryCommerce().call('add', {'ownerId': owner, ...args});
          if (mounted) ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('เพิ่มลงรถเข็นแล้ว')));
        } else if (type == 'buy') {
          await Navigator.of(context).push(MaterialPageRoute(builder: (_) =>
            DeliveryPreviewScreen(
              ownerId: owner,
              displayLines: [CheckoutReviewLine(
                name: selected.variantId == null ? product.name :
                  '${product.name} · ${selected.label}',
                quantity: qty, priceSatang: selected.satang,
                shopName: product.shopName, imageUrl: product.imageUrl,
              )],
              buyNow: args,
            )));
        }
      }
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('ดำเนินการไม่ได้ กรุณาลองใหม่')));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final product = widget.product;
    return Scaffold(
      appBar: AppBar(title: const Text('รายละเอียดสินค้า'), actions: [
        if (widget.commerceEnabled)
          MobileAccountButton(onChanged: widget.onAccountChanged),
        IconButton(tooltip: 'รีเฟรชสินค้า', icon: const Icon(Icons.refresh),
          onPressed: loading || busy || widget.loadChoices == null ? null : refresh),
      ]),
      body: SafeArea(child: Center(child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620),
        child: ListView(
          key: const ValueKey('product-detail-list'),
          padding: const EdgeInsets.all(16),
          children: [
            Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (product.imageUrl != null)
                  Center(child: PublicCatalogImage(url: product.imageUrl!, size: 200))
                else
                  const SizedBox(height: 100,
                    child: Icon(Icons.image_not_supported_outlined, size: 48,
                      color: Color(0xff64748b))),
                Text(product.name, style: Theme.of(context).textTheme.titleLarge),
                if (product.shopName.isNotEmpty) Text(product.shopName),
                const SizedBox(height: 8),
                Text(choice == null ? product.price : choice!.price,
                  style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700)),
                if (choice == null) const Text('ราคาจากแค็ตตาล็อก'),
              ],
            ))),
            if (loading) const LinearProgressIndicator(),
            if (failed) ...[
              const Text('ไม่สามารถยืนยันตัวเลือกและสต็อกสินค้าได้'),
              OutlinedButton(onPressed: refresh, child: const Text('ลองใหม่')),
            ],
            if (choices != null)
              Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('ตัวเลือกสินค้า', style: Theme.of(context).textTheme.titleMedium),
                  for (final option in choices!)
                    RadioListTile<PurchaseChoice>(
                      contentPadding: EdgeInsets.zero,
                      value: option, groupValue: choice,
                      onChanged: busy || option.stock == 0 || option.satang <= 0 ? null : (value) =>
                        setState(() { choice = value; quantity = 1; }),
                      title: Text(option.label),
                      subtitle: Text('${option.price} · ${option.satang <= 0 ? "ราคาไม่พร้อม" : option.stock == 0 ? "สินค้าหมด" : "เหลือ ${option.stock} ชิ้น"}'),
                    ),
                  if (widget.commerceEnabled && choice != null && choice!.stock > 0)
                    Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                      const Text('จำนวน'),
                      IconButton(tooltip: 'ลดจำนวน', icon: const Icon(Icons.remove),
                        onPressed: busy || quantity <= 1 ? null : () => setState(() => quantity--)),
                      Text('$quantity'),
                      IconButton(tooltip: 'เพิ่มจำนวน', icon: const Icon(Icons.add),
                        onPressed: busy || quantity >= choice!.stock || quantity >= 99
                          ? null : () => setState(() => quantity++)),
                    ]),
                  if (widget.commerceEnabled)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Text(
                        choice != null && choice!.satang > 0 && choice!.stock >= quantity
                          ? 'ยอดค่าสินค้า (ไม่รวมค่าจัดส่ง): ${reviewMoney(choice!.satang * quantity)}'
                          : 'เลือกตัวเลือกที่พร้อมขายเพื่อยืนยันราคาและสต็อก',
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                        key: const ValueKey('product-subtotal'),
                      ),
                    ),
                ],
              ))),
            if (!widget.commerceEnabled)
              const Text('แอปตัวอย่างเปิดดูสินค้าได้เท่านั้น ใช้แอป Velnox หลักเพื่อสั่งซื้อ')
            else ...[
              Wrap(spacing: 8, runSpacing: 4, children: [
                if (primaryChatId(product.id))
                  OutlinedButton.icon(icon: const Icon(Icons.favorite_border),
                    label: const Text('รายการโปรด'),
                    onPressed: busy ? null : () => action('wishlist')),
                if (primaryChatId(product.shopId))
                  OutlinedButton.icon(icon: const Icon(Icons.chat_bubble_outline),
                    label: const Text('แชทร้านค้า'),
                    onPressed: busy ? null : () => action('chat')),
              ]),
              const SizedBox(height: 8),
              if (busy) const LinearProgressIndicator(),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: const Color(0xff059669),
                  foregroundColor: Colors.white),
                onPressed: purchaseReady ? () => action('cart') : null,
                icon: const Icon(Icons.add_shopping_cart),
                label: const Text('เพิ่มลงรถเข็น')),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: const Color(0xff0f172a),
                  foregroundColor: Colors.white),
                onPressed: purchaseReady ? () => action('buy') : null,
                child: const Text('ซื้อทันที')),
              const Text('คุณเลือกขนส่งเอง และชำระเงินผ่าน Stripe Sandbox เมื่อระบบพร้อมเท่านั้น'),
            ],
          ],
        ),
      ))),
    );
  }
}

/// Signed-in entry to the original marketplace account features.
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
      final logout = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => MobileAccountScreen(
            signedUser: signedUser,
            onPersonalizationChanged: widget.onChanged,
          ),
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

/// A scrollable account/settings hub instead of a dialog with 13 actions.
/// Authenticated features keep their existing account scope and API adapters.
class MobileAccountScreen extends StatelessWidget {
  const MobileAccountScreen(
      {super.key, required this.signedUser, this.onPersonalizationChanged});

  final Map<String, String> signedUser;
  final VoidCallback? onPersonalizationChanged;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final isMarketplace = signedUser['accountType'] == 'marketplace';
    final owner = signedUser['id']!;
    Widget entry(String title, IconData icon, Widget Function() page,
            {VoidCallback? onReturn}) =>
        ListTile(
            leading: Icon(icon, color: scheme.secondary),
            title: Text(title),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              await Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => page()));
              if (context.mounted) onReturn?.call();
            });

    Widget section(String title, List<Widget> entries) => Card(
        margin: const EdgeInsets.only(bottom: 12),
        clipBehavior: Clip.antiAlias,
        child: Column(children: [
          Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
              child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(title,
                      style: Theme.of(context).textTheme.titleMedium))),
          ...entries,
        ]));

    return Scaffold(
        appBar: AppBar(title: const Text('บัญชี VelShop')),
        body: SafeArea(
            child: Center(
                child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 560),
                    child: ListView(
                        key: const ValueKey('mobile-account-list'),
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                        children: [
                          Card(
                              margin: const EdgeInsets.only(bottom: 12),
                              child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(signedUser['name'] ?? '',
                                            style: Theme.of(context)
                                                .textTheme
                                                .titleLarge),
                                        Text(signedUser['email'] ?? ''),
                                        if (signedUser['emailVerified'] == 'false')
                                          const Text('ยังไม่ได้ยืนยันอีเมล'),
                                        const SizedBox(height: 8),
                                        Text(
                                            'ระบบชำระเงินใช้ Stripe Sandbox เท่านั้น ไม่ใช่เงินจริง',
                                            style: Theme.of(context)
                                                .textTheme
                                                .bodySmall),
                                      ]))),
                          if (isMarketplace) ...[
                            section('การซื้อสินค้า', [
                              entry('คำสั่งซื้อ', Icons.receipt_long_outlined,
                                  () => PrimaryOrdersScreen(ownerId: owner)),
                              Padding(
                                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                                child: Wrap(spacing: 8, runSpacing: 4, children: [
                                  for (final status in PrimaryOrderFilter.values
                                      .where((value) => value != PrimaryOrderFilter.all))
                                    ActionChip(
                                      avatar: Icon(status.icon, size: 18,
                                          color: const Color(0xff059669)),
                                      label: Text(status.label),
                                      onPressed: () => Navigator.of(context).push(
                                        MaterialPageRoute(builder: (_) =>
                                          PrimaryOrdersScreen(ownerId: owner,
                                              initialFilter: status))),
                                    )
                                ]),
                              ),
                              const Divider(height: 1),
                              entry('รถเข็น', Icons.shopping_cart_outlined,
                                  () => PrimaryCommerceScreen(
                                      addresses: false, ownerId: owner)),
                              entry('รายการโปรด', Icons.favorite_border,
                                  () => PrimaryWishlistScreen(ownerId: owner)),
                              entry('ที่อยู่จัดส่ง', Icons.location_on_outlined,
                                  () => PrimaryCommerceScreen(
                                      addresses: true, ownerId: owner)),
                            ]),
                            section('การติดต่อและช่วยเหลือ', [
                              entry('การแจ้งเตือน', Icons.notifications_outlined,
                                  () => PrimaryNotificationsScreen(ownerId: owner)),
                              entry('ข้อความ', Icons.chat_bubble_outline,
                                  () => PrimaryChatScreen(ownerId: owner)),
                              entry('ติดต่อฝ่ายช่วยเหลือ', Icons.help_outline,
                                  () => PrimaryCustomerSupportScreen(ownerId: owner)),
                            ]),
                            section('บัญชีและความเป็นส่วนตัว', [
                              entry('แก้ไขโปรไฟล์', Icons.person_outline,
                                  () => PrimaryProfileScreen(ownerId: owner)),
                              entry('เปลี่ยนรหัสผ่าน', Icons.lock_outline,
                                  () => PrimaryPasswordChangeScreen(ownerId: owner)),
                              entry('ความปลอดภัยบัญชี', Icons.devices_outlined,
                                  () => PrimarySessionsScreen(ownerId: owner)),
                              entry('การแนะนำและความเป็นส่วนตัว',
                                  Icons.privacy_tip_outlined,
                                  () => PersonalizationSettingsScreen(owner: owner),
                                  onReturn: onPersonalizationChanged),
                            ]),
                          ],
                          Card(
                              margin: EdgeInsets.zero,
                              child: ListTile(
                                  leading: Icon(Icons.logout, color: scheme.error),
                                  title: Text('ออกจากระบบ',
                                      style: TextStyle(color: scheme.error)),
                                  onTap: () async {
                                    final confirmed = await showDialog<bool>(
                                      context: context,
                                      builder: (dialog) => AlertDialog(
                                        title: const Text('ออกจากระบบ?'),
                                        content: const Text('คุณสามารถเข้าสู่ระบบใหม่ได้ทุกเมื่อ'),
                                        actions: [
                                          TextButton(
                                              onPressed: () => Navigator.pop(dialog, false),
                                              child: const Text('ยกเลิก')),
                                          TextButton(
                                              onPressed: () => Navigator.pop(dialog, true),
                                              child: const Text('ออกจากระบบ')),
                                        ],
                                      ),
                                    );
                                    if (confirmed == true && context.mounted) {
                                      Navigator.of(context).pop(true);
                                    }
                                  })),
                        ])))));
  }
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
