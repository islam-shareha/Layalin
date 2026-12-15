import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/config/server_config.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  group('ServerConfig', () {
    test('normalizeUrl strips trailing slash and rejects non-http schemes', () {
      expect(
        ServerConfig.normalizeUrl('http://192.168.1.10:3000/'),
        equals('http://192.168.1.10:3000'),
      );
      expect(
        ServerConfig.normalizeUrl('  https://layalin.example.com///  '),
        equals('https://layalin.example.com'),
      );
      expect(
        ServerConfig.normalizeUrl('http://localhost:3000/api/'),
        equals('http://localhost:3000/api'),
      );

      expect(
        () => ServerConfig.normalizeUrl('ftp://bad'),
        throwsA(isA<FormatException>()),
      );
      expect(
        () => ServerConfig.normalizeUrl('not a url'),
        throwsA(isA<FormatException>()),
      );
      expect(
        () => ServerConfig.normalizeUrl(''),
        throwsA(isA<FormatException>()),
      );
      expect(
        () => ServerConfig.normalizeUrl('http://'),
        throwsA(isA<FormatException>()),
      );
      expect(
        () => ServerConfig.normalizeUrl('http://bad host:3000'),
        throwsA(isA<FormatException>()),
      );
    });

    test(
      'defaultBaseUrl returns LAN IP for Android and localhost otherwise',
      () {
        expect(
          ServerConfig.defaultBaseUrl(isAndroid: true),
          equals('http://192.168.1.7:3000'),
        );
        expect(
          ServerConfig.defaultBaseUrl(isAndroid: false),
          equals('http://localhost:3000'),
        );
      },
    );

    test(
      'persists and reloads normalized baseUrl via SharedPreferences',
      () async {
        SharedPreferences.setMockInitialValues({});
        final prefs = await SharedPreferences.getInstance();

        final config = ServerConfig(prefs, isAndroid: false);
        expect(config.baseUrl, equals('http://localhost:3000'));

        await config.setBaseUrl('https://portal.layalin.eg:8443/');
        expect(config.baseUrl, equals('https://portal.layalin.eg:8443'));

        final reloaded = ServerConfig(prefs, isAndroid: false);
        expect(reloaded.baseUrl, equals('https://portal.layalin.eg:8443'));
      },
    );

    test(
      'setBaseUrl throws FormatException without overwriting valid URL',
      () async {
        SharedPreferences.setMockInitialValues({});
        final prefs = await SharedPreferences.getInstance();
        final config = ServerConfig(prefs, isAndroid: true);

        await config.setBaseUrl('http://192.168.1.25:3000');
        await expectLater(
          () => config.setBaseUrl('ftp://invalid-scheme'),
          throwsA(isA<FormatException>()),
        );
        expect(config.baseUrl, equals('http://192.168.1.25:3000'));
      },
    );
  });
}
