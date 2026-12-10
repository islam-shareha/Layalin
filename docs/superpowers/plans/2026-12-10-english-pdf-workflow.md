# English PDF Workflow Implementation Plan

> **For agentic workers:** Use inline execution in the current checkout. Preserve all pre-existing local edits. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add explicit PDF actions for offers and package/custom booking requests, translate all text in booking/offer/CRM PDFs to English, improve CRM schedule tables, and pin portal chrome to the viewport edges.

**Architecture:** Add a small server-side Google Cloud Translation Basic v2 adapter that accepts an API key from the environment and batches non-Latin text for each PDF. Translate data before rendering with PDFKit; preserve numeric and identifier values. Add dedicated form submit actions that save then download only when selected. Keep portal templates and PDF generation in the existing Express/vanilla JS/PDFKit stack.

**Tech Stack:** Node.js 22, Express, PDFKit, browser `fetch`, Google Cloud Translation REST API, vanilla HTML/CSS/JavaScript, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-10-english-pdf-workflow-design.md`

## Global Constraints

- Never emit an Arabic/mixed-language PDF when translation is missing, fails, or leaves non-Latin letters in translated text.
- Do not put the Google API key in source control or send phone numbers, IDs, booking/task codes, dates, amounts, or counts for translation.
- Preserve authorization checks, staff assignment checks, existing non-PDF save actions, current CRM fields, and role-specific behavior.
- Do not add runtime dependencies.
- Preserve all pre-existing working-tree changes.

## Review Focus

- Missing/invalid translation keys and provider failures must fail closed with a clear message.
- Empty text, English text, multiple translated strings, and provider responses containing untranslated script must be handled deterministically.
- Booking, offer, and CRM PDFs must keep translated strings associated with their original fields and avoid translating contact digits/codes.
- Form submit paths must create at most one record; only the explicit PDF action downloads a PDF.
- Multi-page CRM reports must keep every note and schedule row visible, with header/footer content outside the body table.
- Fixed portal footer must not cover the last page content at desktop or mobile widths.

---

### Task 1: Translation adapter and tests

**Files:**
- Create: `services/translation.js`
- Modify: `.env.example`
- Test: `tests/layali.test.js`

**Interfaces:**
- Produce `translatePdfTexts(values, options?) -> Promise<string[]>`, preserving input order and passing through empty/ASCII-only values.
- Default to `GOOGLE_TRANSLATE_API_KEY`; allow an injected fetch function for deterministic tests.
- Send no more than 128 text values per Google v2 request; omit source language for detection, set target `en`, and set format `text`.
- Reject missing key, network/HTTP/API failures, response-count mismatch, or any result retaining a non-Latin letter.

- [ ] Write failing tests for missing key, pass-through values, batch ordering, provider error, and untranslated-script rejection.
- [ ] Run the focused tests and confirm expected failures.
- [ ] Implement the adapter with built-in `fetch` and a bounded timeout.
- [ ] Run the focused tests and confirm they pass.

### Task 2: English booking, offer, and CRM PDFs

**Files:**
- Modify: `services/pdf.js`
- Modify: `routes/api.js`
- Test: `tests/layali.test.js`

**Interfaces:**
- Make booking/offer/CRM report formatting async and translate every printable non-Latin text value before PDF rendering.
- Preserve numeric/identifier fields and use English labels, statuses, categories where fixed mappings exist, dates, and currency labels.
- Render CRM follow-up rows as Label/Details and weekly entries as Week/Day/Start/End; retain unparsed times in a visible time field.
- Keep all CRM content across pages rather than stopping at the first page's fixed box.
- Return a clear 503 error from PDF routes for missing translation configuration and a clear upstream error for provider failures.

- [ ] Write failing formatter assertions for Arabic booking/offer/CRM text and CRM schedule table rows.
- [ ] Run the focused tests and confirm expected failures.
- [ ] Implement async translation and PDFKit tables/pagination.
- [ ] Run focused PDF tests and confirm they pass.
- [ ] Update API integration test setup to inject a fake Google response while retaining the local server fetch behavior; verify PDF routes and error handling.

### Task 3: Explicit Create PDF actions

**Files:**
- Modify: `public/manager.html`, `public/staff.html`
- Modify: `public/js/common.js`, `public/js/pages/manager.js`, `public/js/pages/staff.js`, `public/js/crm-catalog.js`
- Test: `tests/layali.test.js`

- [ ] Add distinct submit buttons for PDF creation to offer and package/custom request forms; retain ordinary save/submit actions.
- [ ] Route the submitter intent through existing save flows and call PDF download only for the PDF action.
- [ ] Add a staff CRM report PDF action beside task update, retaining the existing server assignment check.
- [ ] Run the application tests and inspect manager/staff selectors and submit-handler wiring.

### Task 4: Portal header/footer placement

**Files:**
- Modify: `public/css/styles.css`
- Test: `tests/layali.test.js` (static structure checks only if already available; no new broad browser suite)

- [ ] Keep the existing sticky top navbar.
- [ ] Pin the shared manager/staff footer to the viewport bottom and reserve matching scroll space for content.
- [ ] Run the application tests, then manually inspect the responsive rules and existing theme overrides.

### Task 5: Review and verification

- [ ] Review the diff specifically for preservation of pre-existing local edits and key handling.
- [ ] Run `npm test` and record the full pass/fail count.
- [ ] Run `node --check` for changed JavaScript files.
- [ ] If the Google key is not configured locally, report that live translation remains unavailable until the user configures it; do not claim live provider translation was verified.
