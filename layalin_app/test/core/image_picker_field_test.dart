import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:layalin_app/core/l10n/app_strings.dart';
import 'package:layalin_app/core/theme/layalin_theme.dart';
import 'package:layalin_app/core/utils/image_data_url.dart';
import 'package:layalin_app/core/widgets/image_picker_field.dart';

void main() {
  final validPng = Uint8List.fromList(<int>[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  ]);

  final validJpeg = Uint8List.fromList(<int>[
    0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46,
    0x49, 0x46, 0x00, 0x01,
  ]);

  group('ImagePickerField.validateImageBytes', () {
    test(
      'validateImageBytes rejects >6MB and non-image extensions; formats base64 Data URL',
      () {
        // Formats valid PNG bytes into a base64 Data URL.
        final pngUrl = ImagePickerField.validateImageBytes(validPng, 'png');
        expect(
          pngUrl,
          equals('data:image/png;base64,${base64Encode(validPng)}'),
        );

        // Accepts MIME strings as well as dotted/plain extensions.
        final jpegUrl =
            ImagePickerField.validateImageBytes(validJpeg, 'image/jpeg');
        expect(jpegUrl, startsWith('data:image/jpeg;base64,'));

        // Rejects empty bytes.
        expect(
          () => ImagePickerField.validateImageBytes(Uint8List(0), 'png'),
          throwsFormatException,
        );

        // Rejects payloads exceeding 6 MB.
        final oversized = Uint8List(ImageDataUrl.maxUploadBytes + 1);
        oversized.setRange(0, validPng.length, validPng);
        expect(
          () => ImagePickerField.validateImageBytes(oversized, 'png'),
          throwsFormatException,
        );

        // Rejects non-image extensions even with valid header or short bytes.
        expect(
          () => ImagePickerField.validateImageBytes(
            Uint8List.fromList(<int>[1, 2, 3, 4]),
            'txt',
          ),
          throwsFormatException,
        );
        expect(
          () => ImagePickerField.validateImageBytes(validPng, 'application/pdf'),
          throwsFormatException,
        );

        // Rejects >= 12 non-image bytes even when extension claims png.
        final fakeLongPayload = Uint8List.fromList(List<int>.filled(16, 0x41));
        expect(
          () => ImagePickerField.validateImageBytes(fakeLongPayload, 'png'),
          throwsFormatException,
        );
      },
    );
  });

  testWidgets('ImagePickerField picks, previews, validates, and clears image',
      (tester) async {
    String? latestValue;
    var nextPick = (bytes: validPng, ext: 'png');

    await tester.pumpWidget(
      MaterialApp(
        theme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
        locale: const Locale('en'),
        supportedLocales: AppStrings.supportedLocales,
        localizationsDelegates: AppStrings.localizationsDelegates,
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(16),
            child: ImagePickerField(
              label: 'Event Photo',
              onChanged: (value) => latestValue = value,
              picker: () async => nextPick,
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Event Photo'), findsOneWidget);

    // Pick valid image.
    await tester.tap(find.byKey(const ValueKey('image_picker_pick_button')));
    await tester.pumpAndSettle();

    expect(
      latestValue,
      equals('data:image/png;base64,${base64Encode(validPng)}'),
    );
    expect(find.byKey(const ValueKey('image_picker_clear_button')), findsOneWidget);

    // Clear image.
    await tester.tap(find.byKey(const ValueKey('image_picker_clear_button')));
    await tester.pumpAndSettle();
    expect(latestValue, isNull);

    // Oversized image displays inline error without updating value.
    final tooBig = Uint8List(ImageDataUrl.maxUploadBytes + 1);
    tooBig.setRange(0, validPng.length, validPng);
    nextPick = (bytes: tooBig, ext: 'png');

    await tester.tap(find.byKey(const ValueKey('image_picker_pick_button')));
    await tester.pumpAndSettle();

    expect(latestValue, isNull);
    expect(find.byKey(const ValueKey('image_picker_error')), findsOneWidget);
  });

  group('ImagePickerField fallback gating', () {
    test(
      'surfaces mobile PlatformException and MissingPluginException without launching fallback',
      () async {
        var fallbackCalls = 0;

        await expectLater(
          () => ImagePickerField.pickImageWithFallback(
            primaryPicker: () => throw PlatformException(
              code: 'photo_access_denied',
              message: 'Permission denied',
            ),
            fallbackPicker: () async {
              fallbackCalls++;
              return (bytes: validPng, ext: 'png');
            },
            isDesktop: false,
          ),
          throwsA(isA<PlatformException>()),
        );
        expect(fallbackCalls, equals(0));

        await expectLater(
          () => ImagePickerField.pickImageWithFallback(
            primaryPicker: () => throw MissingPluginException('not registered'),
            fallbackPicker: () async {
              fallbackCalls++;
              return (bytes: validPng, ext: 'png');
            },
            isDesktop: false,
          ),
          throwsA(isA<MissingPluginException>()),
        );
        expect(fallbackCalls, equals(0));
      },
    );

    test(
      'falls back to FilePicker on desktop MissingPluginException / UnimplementedError but surfaces PlatformException',
      () async {
        var fallbackCalls = 0;

        final fromMissingPlugin = await ImagePickerField.pickImageWithFallback(
          primaryPicker: () => throw MissingPluginException('desktop stub'),
          fallbackPicker: () async {
            fallbackCalls++;
            return (bytes: validPng, ext: 'png');
          },
          isDesktop: true,
        );
        expect(fallbackCalls, equals(1));
        expect(fromMissingPlugin?.ext, equals('png'));
        expect(fromMissingPlugin?.bytes, equals(validPng));

        final fromUnimplemented = await ImagePickerField.pickImageWithFallback(
          primaryPicker: () => throw UnimplementedError('no desktop picker'),
          fallbackPicker: () async {
            fallbackCalls++;
            return (bytes: validJpeg, ext: 'jpg');
          },
          isDesktop: true,
        );
        expect(fallbackCalls, equals(2));
        expect(fromUnimplemented?.ext, equals('jpg'));

        await expectLater(
          () => ImagePickerField.pickImageWithFallback(
            primaryPicker: () => throw PlatformException(
              code: 'read_failed',
              message: 'Corrupt file',
            ),
            fallbackPicker: () async {
              fallbackCalls++;
              return (bytes: validPng, ext: 'png');
            },
            isDesktop: true,
          ),
          throwsA(isA<PlatformException>()),
        );
        expect(fallbackCalls, equals(2));
      },
    );

    testWidgets(
      'ImagePickerField surfaces error when mobile picker throws instead of falling back',
      (tester) async {
        String? latestValue;
        var fallbackCalls = 0;

        await tester.pumpWidget(
          MaterialApp(
            theme: buildLayalinTheme(Brightness.dark, fontFamily: 'Cairo'),
            locale: const Locale('en'),
            supportedLocales: AppStrings.supportedLocales,
            localizationsDelegates: AppStrings.localizationsDelegates,
            home: Scaffold(
              body: Padding(
                padding: const EdgeInsets.all(16),
                child: ImagePickerField(
                  onChanged: (value) => latestValue = value,
                  picker: () => ImagePickerField.pickImageWithFallback(
                    primaryPicker: () => throw PlatformException(
                      code: 'photo_access_denied',
                      message: 'Permission denied',
                    ),
                    fallbackPicker: () async {
                      fallbackCalls++;
                      return (bytes: validPng, ext: 'png');
                    },
                    isDesktop: false,
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const ValueKey('image_picker_pick_button')));
        await tester.pumpAndSettle();

        expect(fallbackCalls, equals(0));
        expect(latestValue, isNull);
        expect(find.byKey(const ValueKey('image_picker_error')), findsOneWidget);
      },
    );
  });
}
