import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/primary_chat.dart';
import 'package:velshop_flutter/mobile_auth.dart';

const owner = '11111111-1111-4111-8111-111111111111';
const shop = '22222222-2222-4222-8222-222222222222';
const thread = '33333333-3333-4333-8333-333333333333';
const msg = '44444444-4444-4444-8444-444444444444';
const client = '55555555-5555-4555-8555-555555555555';
Map<String, dynamic> threadRow() => {
      'id': thread,
      'shopId': shop,
      'shopName': 'Fixture shop',
      'counterpartyName': 'Fixture shop',
      'lastMessageAt': '2026-12-24T00:00:00Z'
    };
Map<String, dynamic> textRow(bool own,
        {String? c, String body = 'Fixture reply'}) =>
    {
      'id': msg,
      'threadId': thread,
      'senderRole': own ? 'buyer' : 'seller',
      'own': own,
      'clientId': own ? (c ?? client) : null,
      'body': body,
      'createdAt': '2026-12-24T00:00:00Z'
    };
Map<String, dynamic> page() => {
      'ownerId': owner,
      'thread': threadRow(),
      'items': [textRow(false)],
      'nextCursor': null
    };
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  test('strict IDs, sender ownership, cursor and account', () {
    expect(primaryChatId(chatUuid()), isTrue);
    expect(chatUuid(), isNot(chatUuid()));
    expect(decodeChatPage(page(), owner, thread: thread).items.single['own'],
        isFalse);
    expect(() => decodeChatPage(page(), shop, thread: thread),
        throwsFormatException);
    expect(
        () =>
            decodeChatMessage({...textRow(false), 'clientId': client}, thread),
        throwsFormatException);
    expect(
        () => decodeChatMessage(
            {...textRow(true), 'senderRole': 'seller'}, thread),
        throwsFormatException);
    expect(
        () => decodeChatPage({...page(), 'nextCursor': msg}, owner,
            thread: thread),
        throwsFormatException);
  });
  testWidgets('native bridge exact retry ID and text only', (tester) async {
    final writes = <Map<String, dynamic>>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      if (call.method == 'cancelPrimaryChat') return null;
      expect(call.method, 'primaryChat');
      final a = Map<String, dynamic>.from(call.arguments as Map);
      expect(a['ownerId'], owner);
      expect(primaryChatId(a['requestId']), isTrue);
      expect(a.containsKey('token'), isFalse);
      if (a['operation'] == 'thread') {
        expect(a['threadId'], thread);
        return page();
      }
      if (a['operation'] == 'send') {
        writes.add(a);
        if (writes.length == 1) throw PlatformException(code: 'UNAVAILABLE');
        return {
          'ownerId': owner,
          'message': {
            ...textRow(true, c: a['clientId'], body: a['body']),
            'id': '66666666-6666-4666-8666-666666666666'
          }
        };
      }
      throw StateError('unexpected');
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryChatScreen(ownerId: owner, threadId: thread)));
    await tester.pumpAndSettle();
    expect(find.text('Fixture reply'), findsOneWidget);
    expect(find.byIcon(Icons.attach_file), findsNothing);
    await tester.enterText(find.byType(TextField), 'ข้อความทดสอบ');
    await tester.pump();
    await tester.tap(find.byTooltip('ส่ง'));
    await tester.pumpAndSettle();
    expect(find.text('ส่งไม่สำเร็จ ลองใหม่'), findsOneWidget);
    await tester.tap(find.text('ส่งไม่สำเร็จ ลองใหม่'));
    await tester.pumpAndSettle();
    expect(writes.length, 2);
    expect(writes[0]['clientId'], writes[1]['clientId']);
    expect(find.text('ข้อความทดสอบ'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });
  testWidgets('dispose cancels in-flight native request', (tester) async {
    final pending = Completer<Map<String, dynamic>>();
    String? request, cancelled;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final a = Map<String, dynamic>.from(call.arguments as Map);
      if (call.method == 'cancelPrimaryChat') {
        cancelled = a['requestId'] as String;
        return null;
      }
      request = a['requestId'] as String;
      return pending.future;
    });
    await tester.pumpWidget(const MaterialApp(
        home: PrimaryChatScreen(ownerId: owner, threadId: thread)));
    await tester.pump();
    expect(request, isNotNull);
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
    expect(cancelled, request);
    pending.complete(page());
    await tester.pump();
    expect(find.text('Fixture reply'), findsNothing);
  });
}
