import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/material.dart';
import 'mobile_auth.dart';

final _uuid = RegExp(r'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$');
bool primaryChatId(Object? v) => v is String && _uuid.hasMatch(v);
bool _text(Object? v) =>
    v is String &&
    v.trim().isNotEmpty &&
    v.length <= 4000 &&
    utf8.encode(v).length <= 16000 &&
    !v.contains('\u0000');
String chatUuid() {
  final r = Random.secure(), b = List.generate(16, (_) => r.nextInt(256));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  final s = b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
  return '${s.substring(0, 8)}-${s.substring(8, 12)}-${s.substring(12, 16)}-${s.substring(16, 20)}-${s.substring(20)}';
}

Map<String, dynamic> _map(Object? x) {
  if (x is! Map) throw const FormatException('Invalid chat response');
  return Map<String, dynamic>.from(x);
}

Map<String, dynamic> decodeChatThread(Object? raw) {
  final r = _map(raw);
  if (!primaryChatId(r['id']) ||
      !primaryChatId(r['shopId']) ||
      !_text(r['shopName']) ||
      !_text(r['counterpartyName']) ||
      r['lastMessageAt'] is! String ||
      DateTime.tryParse(r['lastMessageAt']) == null)
    throw const FormatException('Invalid thread');
  return {
    for (final k in [
      'id',
      'shopId',
      'shopName',
      'counterpartyName',
      'lastMessageAt'
    ])
      k: r[k]
  };
}

Map<String, dynamic> decodeChatMessage(Object? raw, String thread) {
  final r = _map(raw), own = r['own'];
  if (!primaryChatId(r['id']) ||
      r['threadId'] != thread ||
      own is! bool ||
      r['senderRole'] != (own ? 'buyer' : 'seller') ||
      (own ? !primaryChatId(r['clientId']) : r['clientId'] != null) ||
      !_text(r['body']) ||
      r['createdAt'] is! String ||
      DateTime.tryParse(r['createdAt']) == null)
    throw const FormatException('Invalid message');
  return {
    for (final k in [
      'id',
      'threadId',
      'clientId',
      'senderRole',
      'own',
      'body',
      'createdAt'
    ])
      k: r[k]
  };
}

class ChatPage {
  const ChatPage(this.items, this.cursor, {this.thread});
  final List<Map<String, dynamic>> items;
  final String? cursor;
  final Map<String, dynamic>? thread;
}

ChatPage decodeChatPage(Object? raw, String owner, {String? thread}) {
  final r = _map(raw), items = r['items'], cursor = r['nextCursor'];
  final max = thread == null ? 30 : 50;
  if (r['ownerId'] != owner ||
      items is! List ||
      items.length > max ||
      !r.containsKey('nextCursor') ||
      (cursor != null && !primaryChatId(cursor)))
    throw const FormatException('Invalid page');
  final decoded = items
      .map((x) =>
          thread == null ? decodeChatThread(x) : decodeChatMessage(x, thread))
      .toList();
  final seen = decoded.map((x) => x['id']).toSet();
  if (seen.length != decoded.length ||
      (cursor != null &&
          (decoded.length != max || decoded.last['id'] != cursor)))
    throw const FormatException('Invalid cursor');
  final t = thread == null ? null : decodeChatThread(r['thread']);
  if (thread != null && t?['id'] != thread)
    throw const FormatException('Wrong thread');
  return ChatPage(decoded, cursor as String?, thread: t);
}

class PrimaryChatApi {
  const PrimaryChatApi();
  Future<Map<String, dynamic>> call(
      String owner, String requestId, String operation,
      [Map<String, dynamic> args = const {}]) async {
    if (!primaryChatId(owner) || !primaryChatId(requestId))
      throw const FormatException('Invalid account');
    final result = await MobileAuth.channel.invokeMapMethod<String, dynamic>(
        'primaryChat', {
      'ownerId': owner,
      'requestId': requestId,
      'operation': operation,
      ...args
    });
    if (result == null || result['ownerId'] != owner)
      throw const FormatException('Chat unavailable');
    return result;
  }

  Future<void> cancel(String requestId) async {
    try {
      await MobileAuth.channel
          .invokeMethod<void>('cancelPrimaryChat', {'requestId': requestId});
    } catch (_) {}
  }
}

class PrimaryChatScreen extends StatefulWidget {
  const PrimaryChatScreen(
      {super.key,
      required this.ownerId,
      this.threadId,
      this.shopId,
      this.api = const PrimaryChatApi()});
  final String ownerId;
  final String? threadId, shopId;
  final PrimaryChatApi api;
  @override
  State<PrimaryChatScreen> createState() => _PrimaryChatState();
}

class _PrimaryChatState extends State<PrimaryChatScreen>
    with WidgetsBindingObserver {
  List<Map<String, dynamic>> rows = [];
  Map<String, dynamic>? thread;
  String? cursor, threadId, requestId, retryId, retryBody;
  final draft = TextEditingController();
  Timer? timer;
  bool covered = false;
  bool visible = true,
      busy = false,
      loaded = false,
      failed = false,
      sendFailed = false,
      older = false;
  int epoch = 0;
  bool get conversation => widget.threadId != null || widget.shopId != null;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    threadId = widget.threadId;
    _resume();
  }

  void _resume() {
    if (!mounted || covered) return;
    visible = true;
    timer?.cancel();
    unawaited(load());
    timer = Timer.periodic(const Duration(seconds: 15), (_) {
      if (visible) unawaited(load());
    });
  }

  void _pause() {
    visible = false;
    timer?.cancel();
    epoch++;
    final id = requestId;
    requestId = null;
    if (id != null) unawaited(widget.api.cancel(id));
    if (mounted)
      setState(() {
        busy = false;
        loaded = false;
        rows = [];
        thread = null;
        cursor = null;
        older = false;
      });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed)
      _resume();
    else
      _pause();
  }

  @override
  void didUpdateWidget(covariant PrimaryChatScreen old) {
    super.didUpdateWidget(old);
    if (old.ownerId != widget.ownerId ||
        old.threadId != widget.threadId ||
        old.shopId != widget.shopId) {
      _pause();
      draft.clear();
      retryId = null;
      retryBody = null;
      threadId = widget.threadId;
      _resume();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    epoch++;
    final id = requestId;
    if (id != null) unawaited(widget.api.cancel(id));
    draft.dispose();
    super.dispose();
  }

  bool valid(int e) => mounted && visible && e == epoch;
  Future<Map<String, dynamic>> _call(String op,
      [Map<String, dynamic> args = const {}]) {
    final id = chatUuid();
    requestId = id;
    return widget.api.call(widget.ownerId, id, op, args).whenComplete(() {
      if (requestId == id) requestId = null;
    });
  }

  List<Map<String, dynamic>> merge(
      List<Map<String, dynamic>> a, List<Map<String, dynamic>> b, int cap) {
    final ids = <Object?>{};
    return [...a, ...b].where((m) => ids.add(m['id'])).take(cap).toList();
  }

  Future<void> load({bool more = false}) async {
    if (!visible || busy || (more && cursor == null)) return;
    final e = epoch, anchor = more ? cursor : null;
    setState(() => busy = true);
    try {
      if (conversation && threadId == null) {
        final shop = widget.shopId;
        if (!primaryChatId(shop)) throw const FormatException('Invalid shop');
        final data = await _call('start', {'shopId': shop});
        if (!valid(e)) return;
        final r = decodeChatThread(data['thread']);
        if (r['shopId'] != shop) throw const FormatException('Wrong shop');
        threadId = r['id'] as String;
      }
      final data = await _call(conversation ? 'thread' : 'list', {
        if (conversation) 'threadId': threadId,
        if (anchor != null) 'cursor': anchor
      });
      if (!valid(e)) return;
      final result = decodeChatPage(data, widget.ownerId,
          thread: conversation ? threadId : null);
      if (anchor != null && result.cursor == anchor)
        throw const FormatException('Cursor replay');
      setState(() {
        rows = more
            ? merge(rows, result.items, conversation ? 500 : 300)
            : conversation && older
                ? merge(result.items, rows, 500)
                : result.items;
        thread = result.thread;
        if (more) {
          older = true;
          cursor = result.cursor;
        } else if (!conversation || !older) {
          cursor = result.cursor;
        }
        loaded = true;
        failed = false;
      });
    } catch (_) {
      if (valid(e))
        setState(() {
          rows = [];
          thread = null;
          cursor = null;
          loaded = false;
          older = false;
          failed = true;
        });
    } finally {
      if (valid(e)) setState(() => busy = false);
    }
  }

  Future<void> send() async {
    final text = draft.text.trim(), id = threadId;
    if (!visible || busy || !loaded || failed || id == null || !_text(text))
      return;
    final e = epoch,
        client = retryBody == text && retryId != null ? retryId! : chatUuid();
    retryId = client;
    retryBody = text;
    setState(() {
      busy = true;
      sendFailed = false;
    });
    try {
      final data = await _call(
          'send', {'threadId': id, 'clientId': client, 'body': text});
      if (!valid(e)) return;
      final m = decodeChatMessage(data['message'], id);
      if (m['own'] != true || m['clientId'] != client || m['body'] != text)
        throw const FormatException('Unexpected send');
      setState(() {
        rows = merge([m], rows, 500);
        retryId = null;
        retryBody = null;
        draft.clear();
      });
    } catch (_) {
      if (valid(e)) setState(() => sendFailed = true);
    } finally {
      if (valid(e)) setState(() => busy = false);
    }
  }

  Future<void> openThread(String id) async {
    covered = true;
    _pause();
    await Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => PrimaryChatScreen(
            ownerId: widget.ownerId, threadId: id, api: widget.api)));
    covered = false;
    if (mounted) _resume();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(
          title: Text(thread?['counterpartyName'] as String? ?? 'ข้อความ'),
          actions: [
            IconButton(
                onPressed: busy ? null : () => load(),
                tooltip: 'รีเฟรช',
                icon: const Icon(Icons.refresh))
          ]),
      body: SafeArea(
          child: Column(children: [
        Expanded(
            child: !visible
                ? const SizedBox()
                : failed
                    ? Center(
                        child:
                            Column(mainAxisSize: MainAxisSize.min, children: [
                        const Text('โหลดข้อความไม่สำเร็จ'),
                        TextButton(
                            onPressed: () => load(),
                            child: const Text('ลองใหม่'))
                      ]))
                    : !loaded
                        ? const Center(child: CircularProgressIndicator())
                        : ListView(
                            reverse: conversation,
                            padding: const EdgeInsets.all(12),
                            children: [
                                ...rows.map((m) => conversation
                                    ? Align(
                                        alignment: m['own'] == true
                                            ? Alignment.centerRight
                                            : Alignment.centerLeft,
                                        child: Container(
                                            margin: const EdgeInsets.symmetric(
                                                vertical: 3),
                                            padding: const EdgeInsets.all(12),
                                            constraints: const BoxConstraints(
                                                maxWidth: 280),
                                            decoration: BoxDecoration(
                                                color: m['own'] == true
                                                    ? Theme.of(context)
                                                        .colorScheme
                                                        .primaryContainer
                                                    : Theme.of(context)
                                                        .colorScheme
                                                        .surface,
                                                borderRadius:
                                                    BorderRadius.circular(16)),
                                            child: Text(m['body'] as String)))
                                    : Card(
                                        child: ListTile(
                                            leading: const Icon(Icons.chat_bubble_outline),
                                            title: Text(m['counterpartyName'] as String),
                                            onTap: () => openThread(m['id'] as String)))),
                                if (rows.isEmpty)
                                  const Center(child: Text('ยังไม่มีข้อความ')),
                                if (cursor != null &&
                                    rows.length < (conversation ? 500 : 300))
                                  TextButton(
                                      onPressed:
                                          busy ? null : () => load(more: true),
                                      child: const Text('โหลดข้อความก่อนหน้า')),
                              ])),
        if (conversation && visible) ...[
          if (sendFailed)
            TextButton(
                onPressed: busy ? null : send,
                child: const Text('ส่งไม่สำเร็จ ลองใหม่')),
          Padding(
              padding: const EdgeInsets.all(10),
              child: Row(children: [
                Expanded(
                    child: TextField(
                        controller: draft,
                        enabled: loaded && !failed && !busy,
                        maxLength: 4000,
                        maxLines: 3,
                        minLines: 1,
                        onChanged: (_) => setState(() => sendFailed = false),
                        decoration: const InputDecoration(
                            hintText: 'พิมพ์ข้อความ…',
                            counterText: '',
                            border: OutlineInputBorder()))),
                IconButton(
                    onPressed: loaded &&
                            !failed &&
                            !busy &&
                            draft.text.trim().isNotEmpty
                        ? send
                        : null,
                    icon: const Icon(Icons.send),
                    tooltip: 'ส่ง')
              ]))
        ]
      ])));
}
