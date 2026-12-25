import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';
import 'package:velshop_flutter/primary_notifications.dart';

const owner = '11111111-1111-4111-8111-111111111111',
    event = '22222222-2222-4222-8222-222222222222';
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));
  testWidgets(
      'owner-bound notifications read and dismiss after bridge confirmation',
      (tester) async {
    final ops = <String>[];
    var read = false, visible = true, wrong = false, malformed = false;
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      expect(args['ownerId'], owner);
      final op = args['operation'] as String;
      ops.add(op);
      if (op == 'notifications')
        return {
          'testOnly': false,
          'ownerId': wrong ? event : owner,
          'items': [
            if (visible)
              {
                'id': malformed ? 'invalid' : event,
                'type': 'chat',
                'title': 'New message',
                'message': null,
                'isRead': read,
                'link': 'messages'
              }
          ]
        };
      if (op == 'notificationsReadAll') read = true;
      if (op == 'notificationDismiss') {
        expect(args['id'], event);
        visible = false;
      }
      return {'testOnly': false, 'ownerId': owner, 'updated': true};
    });
    await tester.pumpWidget(
        const MaterialApp(home: PrimaryNotificationsScreen(ownerId: owner)));
    await tester.pumpAndSettle();
    expect(find.text('New message'), findsOneWidget);
    expect(find.text('null'), findsNothing);
    await tester.tap(find.byTooltip('อ่านทั้งหมด'));
    await tester.pumpAndSettle();
    expect(read, true);
    await tester.tap(find.byTooltip('ลบการแจ้งเตือน'));
    await tester.pumpAndSettle();
    expect(find.text('New message'), findsNothing);
    expect(ops, [
      'notifications',
      'notificationsReadAll',
      'notifications',
      'notificationDismiss',
      'notifications'
    ]);
    wrong = true;
    visible = true;
    await tester.tap(find.byTooltip('รีเฟรช'));
    await tester.pumpAndSettle();
    expect(find.text('New message'), findsNothing);
    expect(find.text('โหลดการแจ้งเตือนไม่ได้ กรุณาลองใหม่'), findsOneWidget);
    wrong = false;
    malformed = true;
    await tester.tap(find.text('ลองใหม่'));
    await tester.pumpAndSettle();
    expect(find.text('New message'), findsNothing);
    malformed = false;
    await tester.tap(find.text('ลองใหม่'));
    await tester.pumpAndSettle();
    expect(find.text('New message'), findsOneWidget);
  });
}
