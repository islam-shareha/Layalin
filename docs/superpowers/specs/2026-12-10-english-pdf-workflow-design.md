# English PDF Workflow and Portal Layout Design

## Intent

Make it clear when managers and staff create PDFs for a new package offer or a package/custom booking request. All text in those PDFs and CRM task reports must be English, including Arabic free-text fields. The CRM report's follow-up section should be a compact table with explicit scheduled hours. Keep the portal header at the top and the footer at the bottom of the viewport.

## Goals

- Add an explicit **إنشاء PDF** action to the manager and staff package-offer form and package/custom booking forms. Clicking it saves the form, then downloads its English PDF; ordinary save/submit actions keep their existing purpose without triggering an unsolicited download.
- Translate Arabic text server-side before generating booking, offer, and CRM PDFs. Keep non-translatable codes, phone numbers, dates, amounts, and counts intact.
- Use Google Cloud Translation Basic v2 through Node's built-in `fetch`; batch source strings in a single request per document. Do not add a runtime dependency or store a key in source control.
- Fail closed if translation is unavailable: return a clear error and do not generate a mixed-language PDF.
- Render CRM follow-up fields as a two-column label/value table and weekly appointments as a separate table with Week, Day, Start, and End columns. Support multiple pages without cutting off notes or omitting schedule rows.
- Keep the portal navigation sticky at the top. Pin the shared footer to the viewport bottom on manager and staff pages and reserve matching scroll space so it does not hide the final content.

## Non-goals

- Translating guest QR passes or customer-facing PDFs beyond the booking summary, package offer, and CRM reports named above.
- Adding a local dictionary or pretending to translate arbitrary Arabic free text without a translation service.
- Adding, publishing, or deleting offers/bookings without the user clicking the form action.

## Constraints

- External translation was approved by the user for CRM text. Send only text that appears in the PDF; do not send phone numbers, booking/task codes, database IDs, dates, currency values, or counts for translation.
- Read `GOOGLE_TRANSLATE_API_KEY` from the server environment. The current `.env` has no translation key; document the setting in `.env.example` and report that it must be configured before real PDFs can be generated.
- Google Cloud Translation v2 accepts a `q` array of up to 128 strings per request, uses `POST /language/translate/v2`, and supports API key authentication. Reference: [Google Cloud Translation v2 translate](https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate).
- Preserve role checks and staff task assignment checks on all PDF endpoints.
- Preserve the existing brand and Arabic interface labels; only PDF output text is English.

## Approaches

1. **Server-side translation API (chosen):** batch Arabic/non-English PDF values through Google Cloud Translation, then build PDFs from translated values. This handles existing and future free-text values and keeps API credentials off the browser. It requires the user to configure a Google Cloud API key and can incur provider charges.
2. **Manual English fields in the CRM:** add English counterparts for every free-text field. This avoids sending text externally, but requires staff entry and cannot translate existing Arabic values automatically, so it does not meet the request as stated.
3. **Fixed local phrase dictionary:** translate common labels and known option names only. It cannot handle arbitrary notes, client names, or new catalog values and would leave mixed-language reports.

## Implementation calls

- Keep existing save/submit buttons. Add distinct PDF submit buttons, and generate the PDF only when the matching PDF action submitted the form.
- Use one shared translation service for booking summaries, offer PDFs, and CRM reports. If the key is missing, or the provider errors/times out, surface a clear server error and generate no PDF.
- English output means Latin-script text: send text values containing non-Latin letters for auto-detected translation to English, preserve ASCII values, and leave codes/numbers/contact digits unchanged.
- After translation, reject a result if any non-Latin letters remain. Do not retry with an untranslated fallback or emit a mixed-language PDF.
- Latin-script names with accents remain valid; non-Latin names are passed through the same translation request so the provider can render them in Latin script.
- Use fixed-position footer only on manager/staff portals, with reserved page padding. Keep the existing sticky navbar.
- Parse recognized time ranges into Start/End columns; keep unrecognized schedule text visible in the Time cell instead of dropping it.

## Open to the implementer

- Exact English report typography, table row spacing, and page-break rules within the existing PDFKit service.
- The error message copy and toast wording in Arabic/English.
