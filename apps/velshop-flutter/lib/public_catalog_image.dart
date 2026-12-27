import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'catalog.dart';

const _maxBytes = 5 * 1024 * 1024;
Future<Uint8List> fetchCatalogImage(String url) async {
  if (canonicalCatalogImage(url) == null)
    throw const FormatException('Invalid catalog image');
  final http = HttpClient()..connectionTimeout = const Duration(seconds: 8);
  try {
    final request =
        await http.getUrl(Uri.parse(url)).timeout(const Duration(seconds: 8));
    request.followRedirects = false;
    request.headers.set('accept', 'image/png,image/jpeg,image/webp');
    final response = await request.close().timeout(const Duration(seconds: 8));
    final mime = response.headers.contentType?.mimeType;
    if (response.statusCode != 200 ||
        !['image/png', 'image/jpeg', 'image/webp'].contains(mime) ||
        response.contentLength <= 0 ||
        response.contentLength > _maxBytes)
      throw const FormatException('Image unavailable');
    final b = BytesBuilder(copy: false);
    await for (final chunk in response.timeout(const Duration(seconds: 8))) {
      if (b.length + chunk.length > _maxBytes)
        throw const FormatException('Too large');
      b.add(chunk);
    }
    final bytes = b.takeBytes();
    if (bytes.length != response.contentLength ||
        !validCatalogImageBytes(mime!, bytes))
      throw const FormatException('Invalid image');
    return bytes;
  } finally {
    http.close(force: true);
  }
}

bool validCatalogImageBytes(String type, Uint8List b) {
  bool at(int offset, List<int> sig) =>
      offset >= 0 &&
      offset + sig.length <= b.length &&
      List.generate(sig.length, (i) => b[offset + i] == sig[i]).every((v) => v);
  if (b.length > _maxBytes) return false;
  if (type == 'image/png')
    return b.length >= 45 &&
        at(0, [137, 80, 78, 71, 13, 10, 26, 10]) &&
        at(12, [73, 72, 68, 82]) &&
        at(b.length - 8, [73, 69, 78, 68]);
  if (type == 'image/jpeg')
    return b.length >= 8 &&
        at(0, [255, 216, 255]) &&
        at(b.length - 2, [255, 217]);
  if (type == 'image/webp')
    return b.length >= 20 && at(0, [82, 73, 70, 70]) && at(8, [87, 69, 66, 80]);
  return false;
}

class PublicCatalogImage extends StatefulWidget {
  const PublicCatalogImage(
      {super.key, required this.url, this.load = fetchCatalogImage, this.size = 56});
  final String url;
  final double size;
  final Future<Uint8List> Function(String) load;
  @override
  State<PublicCatalogImage> createState() => _PublicCatalogImageState();
}

class _PublicCatalogImageState extends State<PublicCatalogImage> {
  Future<Uint8List>? pending;
  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void didUpdateWidget(covariant PublicCatalogImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url || oldWidget.load != widget.load) _start();
  }

  void _start() {
    pending = canonicalCatalogImage(widget.url) == null
        ? null
        : widget.load(widget.url);
  }

  Widget placeholder() => const Icon(Icons.image_outlined, color: Colors.grey);
  @override
  Widget build(BuildContext context) => SizedBox(
      width: widget.size,
      height: widget.size,
      child: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: FutureBuilder<Uint8List>(
              future: pending,
              key: ValueKey(widget.url),
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done ||
                    !snapshot.hasData) return placeholder();
                return Image.memory(snapshot.data!,
                    fit: BoxFit.cover,
                    cacheWidth: 160,
                    errorBuilder: (_, __, ___) => placeholder());
              })));
}
