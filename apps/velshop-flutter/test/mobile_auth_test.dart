import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:velshop_flutter/main.dart' show MobileCredentialsDialog;
import 'package:flutter_test/flutter_test.dart';
import 'package:velshop_flutter/mobile_auth.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(MobileAuth.channel, null));

  test('native bridge exposes only server-verified buyer fields', () async {
    final calls = <String>[];
    messenger.setMockMethodCallHandler(MobileAuth.channel, (call) async {
      calls.add(call.method);
      if (call.method == 'login')
        expect(call.arguments,
            {'email': 'test@example.invalid', 'password': 'password'});
      if (call.method == 'login' || call.method == 'account') {
        return {
          'id': 'qa-id',
          'name': 'Buyer',
          'email': 'qa@example.invalid',
          'role': 'customer'
        };
      }
      return null;
    });
    const auth = MobileAuth();
    final user = await auth.login('test@example.invalid', 'password');
    expect(user?['id'], 'qa-id');
    expect(user?.containsKey('accessToken'), false);
    expect(await auth.account(), user);
    await auth.logout();
    expect(calls, ['login', 'account', 'logout']);
  });

  test(
      'native bridge refuses seller response and expects no account by default',
      () async {
    messenger.setMockMethodCallHandler(MobileAuth.channel,
        (MethodCall call) async {
      if (call.method == 'account') return null;
      return {'id': 's', 'email': 's@example.invalid', 'role': 'seller'};
    });
    const auth = MobileAuth();
    expect(await auth.account(), isNull);
    await expectLater(
        auth.login('test@example.invalid', 'password'), throwsFormatException);
  });

  test('registration accepts eight ASCII letters/digits, rejects invalid input',
      () {
    expect(registrationPasswordError('Test1234'), isNull);
    expect(registrationPasswordError('Test123'), isNotNull);
    expect(registrationPasswordError('12345678'), isNotNull);
    expect(registrationPasswordError('abcdefgh'), isNotNull);
    expect(registrationPasswordError('กขคง1234'), isNotNull);
    expect(registrationPasswordError('Test๑๒๓๔'), isNotNull);
  });
  testWidgets(
      'native credential dialog registers with eight characters after consent',
      (tester) async {
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: Builder(
                builder: (context) => TextButton(
                    onPressed: () async {
                      await showDialog<Map<String, String>>(
                          context: context,
                          builder: (_) => const MobileCredentialsDialog());
                    },
                    child: const Text('open'))))));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('สร้างบัญชี'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('อ่านข้อกำหนดและข้อมูลความเป็นส่วนตัว'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('อ่านข้อกำหนดและข้อมูลความเป็นส่วนตัว'));
    await tester.pumpAndSettle();
    expect(find.text('ข้อมูลก่อนเปิดบริการ'), findsOneWidget);
    expect(find.textContaining('Neon'), findsOneWidget);
    await tester.tap(find.text('กลับ'));
    await tester.pumpAndSettle();
    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Buyer');
    await tester.enterText(fields.at(1), 'buyer@example.invalid');
    await tester.enterText(fields.at(2), 'Test1234');
    await tester.enterText(fields.at(3), 'Test1234');
    await tester.tap(find.text('ดำเนินการต่อ'));
    await tester.pumpAndSettle();
    expect(find.text('กรุณายอมรับข้อกำหนด'), findsOneWidget);
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pumpAndSettle();
    await tester.tap(find.text('ดำเนินการต่อ'));
    await tester.pumpAndSettle();
    expect(find.byType(MobileCredentialsDialog), findsNothing);
  });

  test('provisional bridge retains unverified browse scope but no token',
      () async {
    messenger.setMockMethodCallHandler(
        MobileAuth.channel,
        (call) async => {
              'id': 'p',
              'email': 'p@example.invalid',
              'name': 'Buyer',
              'role': 'customer',
              'scope': 'provisional-browse',
              'accountType': 'marketplace',
              'emailVerified': 'false',
              'accessToken': 'secret'
            });
    final user =
        await const MobileAuth().login('p@example.invalid', 'Test1234');
    expect(user?['scope'], 'provisional-browse');
    expect(user?['emailVerified'], 'false');
    expect(user?.containsKey('accessToken'), false);
  });
  test('verification failures have distinct messages and match Unicode minimum',
      () {
    expect(
        mobileAuthErrorMessage(
            PlatformException(code: 'BOT_VERIFICATION_FAILED')),
        contains('ยืนยันใหม่'));
    expect(
        mobileAuthErrorMessage(
            PlatformException(code: 'VALIDATION_OR_VERIFICATION')),
        contains('ตรวจสอบข้อมูล'));
    expect(registrationPasswordError('A1😀😀😀'), isNotNull);
    expect(registrationPasswordError('A1😀😀😀abc'), isNull);
  });
}
