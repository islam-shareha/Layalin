import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/utils/validators.dart';

void main() {
  group('Validators', () {
    test(
      'normalizePhone handles +20, 0020, spaces, hyphens, and RTL marks',
      () {
        expect(
          Validators.normalizePhone('+20 100 123 4567'),
          equals('01001234567'),
        );
        expect(
          Validators.normalizePhone('0020\u200f100-123-4567'),
          equals('01001234567'),
        );
        expect(
          Validators.normalizePhone('00201001234567'),
          equals('01001234567'),
        );
        expect(
          Validators.normalizePhone(' \u200e(0100)-123.4567\u00a0 '),
          equals('01001234567'),
        );
        expect(Validators.normalizePhone(null), equals(''));
      },
    );

    test(
      'isValidPhone accepts Egyptian mobile prefixes 010/011/012/015 only',
      () {
        expect(Validators.isValidPhone('+20 100 123 4567'), isTrue);
        expect(Validators.isValidPhone('01112345678'), isTrue);
        expect(Validators.isValidPhone('01212345678'), isTrue);
        expect(Validators.isValidPhone('01512345678'), isTrue);

        expect(Validators.isValidPhone('01312345678'), isFalse);
        expect(Validators.isValidPhone('0101234567'), isFalse);
        expect(Validators.isValidPhone('010123456789'), isFalse);
        expect(Validators.isValidPhone(''), isFalse);
      },
    );

    test('isValidFullName requires exact 4 parts', () {
      expect(Validators.isValidFullName('Ahmed Mohamed Ali'), isFalse);
      expect(Validators.isValidFullName('Ahmed Mohamed Ali Hassan'), isTrue);
      expect(Validators.isValidFullName('  أحمد   محمد  علي   حسن  '), isTrue);
      expect(
        Validators.isValidFullName('Ahmed Mohamed Ali Hassan Ibrahim'),
        isFalse,
      );
      expect(Validators.isValidFullName(null), isFalse);
    });

    test('isValidEmail rejects missing TLD or single-char TLD', () {
      expect(Validators.isValidEmail('a@b.c'), isFalse);
      expect(Validators.isValidEmail('user@localhost'), isFalse);
      expect(Validators.isValidEmail('user@example.12'), isFalse);
      expect(Validators.isValidEmail('.user@layalin.com'), isFalse);
      expect(Validators.isValidEmail('user..name@layalin.com'), isFalse);
      expect(Validators.isValidEmail('user@layalin.com'), isTrue);
      expect(Validators.isValidEmail('  User.Name+1@sub.layalin.eg  '), isTrue);
    });

    test('isPasswordValid requires at least 8 characters', () {
      expect(Validators.isPasswordValid(null), isFalse);
      expect(Validators.isPasswordValid(''), isFalse);
      expect(Validators.isPasswordValid('1234567'), isFalse);
      expect(Validators.isPasswordValid('12345678'), isTrue);
    });
  });
}
