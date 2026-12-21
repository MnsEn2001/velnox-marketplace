import 'package:flutter/material.dart';
import 'catalog.dart';

typedef SearchProducts = Future<List<Product>> Function(String);

void main() {
  final catalog =
      Catalog(const String.fromEnvironment('VELNOX_CATALOG_ORIGIN'));
  runApp(VelShop(search: catalog.endpoint('') == null ? null : catalog.search));
}

class VelShop extends StatelessWidget {
  const VelShop({super.key, this.search});
  final SearchProducts? search;
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'VelShop',
        theme: ThemeData(colorSchemeSeed: const Color(0xff047857)),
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
        appBar: AppBar(title: const Text('VelShop · ตลาด')),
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
                          trailing: Text(products[i].price)),
                    );
                  })),
        ])),
      );
}
