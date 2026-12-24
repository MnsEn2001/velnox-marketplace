import '../lib/catalog.dart';

/// Read-only smoke test of the same Worker used by VelShop. No login, writes,
/// secrets, real payments, or test data generation.
Future<void> main(List<String> args) async {
  final catalog = Catalog(publicCatalogOrigin);
  final products = await catalog.search('');
  if (products.any((p) => p.id.isEmpty)) {
    throw StateError('Invalid published catalog data');
  }
  final outOfStock = products.where((product) => product.available == false);
  print(
      'Live catalog: ${products.length} products, ${outOfStock.length} unavailable');
  if (args.isNotEmpty) {
    final search = await catalog.search(args.join(' '));
    print('Live query: ${search.length} results');
    if (search.isEmpty) throw StateError('Search fixture not found');
  }
}
