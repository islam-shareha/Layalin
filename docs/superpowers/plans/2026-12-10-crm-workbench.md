# CRM Workbench Implementation Plan

> **For agentic workers:** Implement inline in this session. Keep the current checkout and its existing local edits intact.

**Goal:** Make manager and staff CRM follow-up easier with a searchable, compact task list, useful filters, and a collapsed manager task form.

**Architecture:** Extend the existing `/api/crm/tasks` filters so search and status/category/priority filters apply consistently to pages, summaries, and calendar results. Add a compact CRM task renderer in the existing vanilla JS catalog, retain all current task data and actions, and wire the manager and staff pages to the filters. Keep the existing calendar, pagination, and edit/update flows.

**Tech Stack:** Existing Express/PostgreSQL APIs and vanilla HTML/CSS/JavaScript. No new dependencies.

**Spec:** Approved in chat: operations-first CRM workbench, with customer search, clearer task follow-up, and a lighter manager workflow.

## Global Constraints

- Preserve existing CRM fields, role permissions, calendar behavior, pagination, and Arabic-first interface.
- Preserve all pre-existing uncommitted changes; build on the current working tree.
- Do not add or run tests in this task because the active session instructions prohibit it unless the user requests verification.

## Review Focus

- Search/filter changes must apply to both task pages and the calendar/KPI results.
- Cursor pagination must continue to use the same deterministic schedule-date and ID ordering.
- Staff must only search/filter tasks already scoped to their own assignment.
- Empty search results and mobile-width task cards must remain readable.
- Existing CRM actions (manager PDF/edit/delete; staff update) must remain reachable.

---

### Task 1: API search and filtering

**Files:** `routes/api.js`

- Add case-insensitive `q` matching for customer name, phone, customer code, and next move.
- Add category and priority filters alongside current manager staff and status filters.
- Reuse the full filter predicate for paginated tasks, first-page KPI summary, and calendar events.
- Keep staff assignment scoping and cursor ordering unchanged.

### Task 2: Compact CRM task views and filters

**Files:** `public/js/crm-catalog.js`, `public/manager.html`, `public/staff.html`, `public/js/pages/manager.js`, `public/js/pages/staff.js`, `public/css/styles.css`

- Add a compact, responsive task list renderer with due date, next action, customer, assignee, status, and priority.
- Preserve manager PDF/edit/delete actions and staff update action; put secondary CRM fields in an expandable detail area.
- Add debounced customer search and status/category/priority filters, preserving pagination reset behavior.
- Keep the existing operations calendar and the full set of CRM fields.
- Collapse the manager create/edit form by default and expand it for add/edit actions.

### Task 3: Manual review

- Review the final diff against the user's pre-existing working changes.
- Inspect all affected manager/staff/API paths and verify selectors, event wiring, HTML nesting, and CSS responsiveness by code review only.
- Do not claim automated tests ran.
