# Design System Master File — Layalin

> **Source of Truth:** Generated with `ui-ux-pro-max` and calibrated to preserve Layalin's signature dark-stage & warm-orange event hospitality identity across Dark (default) and Light modes, with full Arabic RTL + English LTR parity.

**Project:** Layalin (`ليالي`)  
**Updated:** 2026-12-09  
**Category:** Event & Hospitality Booking Platform (Customer, Staff, Manager)

---

## 1. Semantic Token Architecture (Dark Default + Light Override)

| Semantic Token | Dark Mode (`:root`) | Light Mode (`html[data-theme="light"]`) | Purpose |
|---|---|---|---|
| `--bg-canvas` | `#090812` | `#F8FAFC` | Page canvas background |
| `--bg-surface` | `rgba(18, 16, 32, 0.92)` | `#FFFFFF` | Cards, panels, modals |
| `--bg-surface-solid` | `#14121E` | `#FFFFFF` | Sticky headers, table sticky cells |
| `--bg-subtle` | `rgba(255, 255, 255, 0.05)` | `#F1F5F9` | Subtle cards, summary strips, choice pills |
| `--ink-primary` | `#F8FAFC` | `#0F172A` | Primary headings & body text (>= 4.5:1) |
| `--ink-muted` | `#CBD5E1` | `#475569` | Secondary labels & metadata (>= 4.5:1) |
| `--border-hairline` | `rgba(255, 255, 255, 0.12)` | `#E2E8F0` | Card & list borders |
| `--border-strong` | `rgba(255, 255, 255, 0.24)` | `#CBD5E1` | Inputs, secondary buttons |
| `--accent-primary` | `#EA580C` | `#C2410C` | Primary CTA & active indicators |
| `--accent-primary-hover` | `#C2410C` | `#9A3412` | Hover state (>= 4.5:1 with `#FFFFFF`) |
| `--accent-bright` | `#FB923C` | `#EA580C` | Price highlights & active borders |
| `--accent-soft` | `rgba(249, 115, 22, 0.14)` | `#FFF7ED` | Active card/pill fills |
| `--status-approved` / `-bg` | `#6EE7B7` / `rgba(16, 185, 129, 0.16)` | `#065F46` / `#D1FAE5` | Approved status |
| `--status-review` / `-bg` | `#7DD3FC` / `rgba(56, 189, 248, 0.16)` | `#075985` / `#E0F2FE` | Pending / Review status |
| `--status-staff` / `-bg` | `#FDE68A` / `rgba(245, 158, 11, 0.16)` | `#92400E` / `#FEF3C7` | Custom / Staff attention |
| `--status-rejected` / `-bg` | `#FCA5A5` / `rgba(239, 68, 68, 0.16)` | `#991B1B` / `#FEE2E2` | Rejected / Error status |

> **Hero Stage Exception:** `.g3d-stage` intentionally remains a high-contrast dark obsidian showcase (`#000000` / `#0D091A`) with white typography (`#FFFFFF`) and orange 3D accents in both themes.

---

## 2. Typography & RTL / LTR Rules

- **Fonts:** `'Cairo', 'Tajawal', 'Segoe UI', Tahoma, sans-serif` (supports Arabic + Latin cleanly with `font-variant-numeric: tabular-nums` via `.tabular`).
- **Direction:** Logical CSS properties (`inset-inline-start`, `padding-inline-start`) preferred over physical `left`/`right` for search icons and controls so switching `dir="rtl"` ↔ `dir="ltr"` mirrors cleanly.

---

## 3. Accessibility & Pre-Delivery Quality Floor

- [x] **Contrast >= 4.5:1** on body text, muted labels, `.notif-item`, `.kpi-card`, `.choice-pill`, tables, and buttons in both Dark and Light modes.
- [x] **Visible Keyboard Focus:** `:focus-visible` `2px solid var(--accent-bright)` with `2px` offset.
- [x] **Modal Keyboard Trap:** `#auth-modal` traps `Tab`/`Shift+Tab`, closes on `Escape` or backdrop click, and returns focus to opener.
- [x] **Touch Targets:** Minimum `44×44px` on interactive buttons, category pills, and tabs on mobile viewports (`<= 720px`).
- [x] **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` disables non-essential transitions and animations.
- [x] **Responsive Breakpoints:** Verified at `375px`, `768px`, `1024px`, `1440px` with zero horizontal overflow.
