import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from playwright.sync_api import sync_playwright

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TEST_PORT = int(os.environ.get("E2E_PORT", "3199"))
BASE_URL = f"http://127.0.0.1:{TEST_PORT}"
TEST_DB = os.environ.get("E2E_PGDATABASE", "layali_test")
SCREENSHOT_DIR = os.environ.get(
    "E2E_SCREENSHOT_DIR",
    os.path.join(tempfile.gettempdir(), "layali-e2e-screenshots"),
)


def seed_isolated_test_db():
    """Initialize layali_test and ensure >= 15 active events exist for Load More pagination tests."""
    env = os.environ.copy()
    env["PGDATABASE"] = TEST_DB
    seed_script = r"""
    require('dotenv').config();
    const { initializeDatabase } = require('./db/init');
    const { getPool, closePool } = require('./db/pool');
    (async () => {
      await initializeDatabase();
      const pool = getPool();
      await pool.query("DELETE FROM bookings WHERE event_id IN (SELECT id FROM events WHERE title LIKE 'E2E باقة اختبار %')");
      await pool.query("DELETE FROM events WHERE title LIKE 'E2E باقة اختبار %'");
      const countRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM events WHERE is_active = true");
      const existing = countRes.rows[0].cnt;
      const needed = Math.max(0, 15 - existing);
      for (let i = 1; i <= needed; i += 1) {
        await pool.query(
          `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price, event_date, time_slot, price, description, image_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            `E2E باقة اختبار ${i}`,
            i % 2 === 0 ? 'مؤتمرات' : 'vip/عيد الميلاد',
            'RoyalGate',
            120,
            100,
            2000,
            '2026-12-30',
            'مسائية (6:00 م - 10:00 م)',
            9000 + i * 250,
            'باقة اختبار تلقائي للتحقق من العرض والترقيم.',
            '/images/pkg-royal-wedding.jpg'
          ]
        );
      }
      await closePool();
    })().catch((err) => { console.error(err); process.exit(1); });
    """
    subprocess.run(["node", "-e", seed_script], cwd=ROOT_DIR, env=env, check=True)


def wait_for_server(url, timeout_sec=20):
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError(f"Server did not become ready at {url} within {timeout_sec}s")


def run_e2e():
    os.makedirs(SCREENSHOT_DIR, exist_ok=True)
    seed_isolated_test_db()

    server_env = os.environ.copy()
    server_env["PGDATABASE"] = TEST_DB
    server_env["PORT"] = str(TEST_PORT)
    server_proc = subprocess.Popen(
        ["node", "server.js"],
        cwd=ROOT_DIR,
        env=server_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        wait_for_server(BASE_URL)
        console_errors = []
        page_errors = []

        def attach_error_listeners(page):
            page.on(
                "console",
                lambda msg: console_errors.append(f"[{page.url}] {msg.text}")
                if msg.type == "error"
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(f"[{page.url}] {err}"))

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            attach_error_listeners(page)

            # 1. Home page desktop checks + Load More cursor pagination
            page.goto(f"{BASE_URL}/", wait_until="networkidle")
            page.wait_for_selector("#events-grid .event-card")
            initial_cards = page.locator("#events-grid .event-card").count()
            assert initial_cards == 12, f"Expected 12 events on page 1, got {initial_cards}"

            overflow_desktop = page.evaluate(
                "document.documentElement.scrollWidth > window.innerWidth"
            )
            assert not overflow_desktop, "Horizontal overflow detected on / desktop (1440px)"

            load_more_btn = page.locator("#events-pagination button")
            assert load_more_btn.is_visible(), "Expected #events-pagination Load More button to be visible"
            load_more_btn.click()
            page.wait_for_function(
                "document.querySelectorAll('#events-grid .event-card').length > 12"
            )
            after_cards = page.locator("#events-grid .event-card").count()
            assert after_cards >= 15, f"Expected >= 15 events after Load More, got {after_cards}"

            event_ids = page.evaluate(
                "Array.from(document.querySelectorAll('#events-grid .event-card')).map(el => el.getAttribute('data-event-id'))"
            )
            assert len(event_ids) == len(set(event_ids)), f"Duplicate event IDs found: {event_ids}"

            # 2. Dark & Light theme toggle + contrast verification
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "home-dark-desktop.png"), full_page=False)
            page.locator("#theme-toggle-btn").click()
            page.wait_for_function("document.documentElement.getAttribute('data-theme') === 'light'")
            page.wait_for_timeout(250)
            light_body_color = page.evaluate("getComputedStyle(document.body).color")
            light_card_bg = page.evaluate("getComputedStyle(document.querySelector('#booking-form-card')).backgroundColor")
            light_hero_h1_color = page.evaluate("getComputedStyle(document.querySelector('.g3d-display')).color")
            light_active_tab_bg = page.evaluate("getComputedStyle(document.querySelector('.tab-btn.active')).backgroundImage")
            light_active_tab_color = page.evaluate("getComputedStyle(document.querySelector('.tab-btn.active')).color")
            light_active_cat_color = page.evaluate("getComputedStyle(document.querySelector('.ly-cat-pill.active')).color")
            assert light_body_color == "rgb(15, 23, 42)", f"Unexpected light body color: {light_body_color}"
            assert light_card_bg == "rgb(255, 255, 255)", f"Unexpected light card bg: {light_card_bg}"
            assert light_hero_h1_color == "rgb(255, 255, 255)", f"Hero h1 unreadable in light mode: {light_hero_h1_color}"
            assert "linear-gradient" in light_active_tab_bg, f"Active tab missing gradient in light mode: {light_active_tab_bg}"
            assert light_active_tab_color == "rgb(255, 255, 255)", f"Unexpected active tab color: {light_active_tab_color}"
            assert light_active_cat_color == "rgb(194, 65, 12)", f"Unexpected active cat pill color: {light_active_cat_color}"
            selected_card_bg = page.evaluate("getComputedStyle(document.querySelector('#events-grid .event-card.selected')).backgroundColor")
            assert selected_card_bg == "rgb(255, 247, 237)", f"Expected #fff7ed on selected card in light mode, got {selected_card_bg}"
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "home-light-desktop.png"), full_page=False)

            # Toggle back to Dark
            page.locator("#theme-toggle-btn").click()
            page.wait_for_function("document.documentElement.getAttribute('data-theme') === 'dark'")

            # 3. Language AR <-> EN toggle
            page.locator("#lang-toggle-btn").click()
            page.wait_for_function("document.documentElement.dir === 'ltr'")
            assert page.evaluate("document.documentElement.lang") == "en"
            page.locator("#lang-toggle-btn").click()
            page.wait_for_function("document.documentElement.dir === 'rtl'")

            # 3b. Category filter on / keeps valid booking selection & enabled confirm button (Important #3)
            page.locator("#events-category-bar button[data-cat='مؤتمرات']").click()
            page.wait_for_timeout(400)
            confirm_disabled = page.locator("#confirm-booking-btn").is_disabled()
            assert not confirm_disabled, "Confirm booking button became disabled after category filter"
            selected_ev_val = page.locator("#booking-event-id").input_value()
            assert selected_ev_val and int(selected_ev_val) > 0, f"Expected valid selected event ID after filter, got {selected_ev_val}"
            page.locator("#events-category-bar button[data-cat='all']").click()
            page.wait_for_timeout(400)

            # 4. Accessible #auth-modal Escape + focus return
            page.locator("#nav-login-btn").click()
            page.wait_for_selector("#auth-modal:not(.hidden)")
            active_in_modal = page.evaluate("Boolean(document.activeElement && document.activeElement.closest('#auth-modal'))")
            assert active_in_modal, "Focus should move inside #auth-modal on open"
            page.keyboard.press("Escape")
            page.wait_for_selector("#auth-modal.hidden", state="attached")
            active_id_after = page.evaluate("document.activeElement ? document.activeElement.id : ''")
            assert active_id_after == "nav-login-btn", f"Focus should return to #nav-login-btn, got {active_id_after}"

            # 5. Register customer & submit booking
            unique_tag = str(int(time.time() * 1000))
            cust_email = f"e2e_{unique_tag}@example.com"
            party_title = f"حفل بلايرايت {unique_tag}"

            page.locator("#nav-login-btn").click()
            page.locator("#reg-fullname").fill("عميل بلايرايت")
            page.locator("#reg-phone").fill("01011223344")
            page.locator("#reg-email").fill(cust_email)
            page.locator("#reg-password").fill("Pass@1234")
            page.locator("#register-form button[type='submit']").click()
            page.wait_for_selector("#nav-user-chip:not(.hidden)")

            page.locator("#booking-title").fill(party_title)
            page.locator("#booking-date").fill("2026-12-29")
            page.locator("#booking-guests").fill("50")
            page.locator("#confirm-booking-btn").click()
            page.wait_for_selector("#bookings-view:not(.hidden)")
            assert party_title in page.locator("#my-bookings-list").inner_text()

            # 6. Mobile viewport check (375x812)
            page.set_viewport_size({"width": 375, "height": 812})
            page.locator("[data-section='events-view']").click()
            page.wait_for_selector("#events-view:not(.hidden)")
            overflow_mobile = page.evaluate(
                "document.documentElement.scrollWidth > window.innerWidth"
            )
            assert not overflow_mobile, "Horizontal overflow detected on / mobile (375px)"
            btn_height = page.evaluate("document.querySelector('#open-custom-booking-btn').getBoundingClientRect().height")
            assert btn_height >= 44, f"Expected mobile button height >= 44px, got {btn_height}"
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "home-dark-mobile.png"), full_page=False)

            # 7. Manager Portal: login, KPI accuracy, approve booking, CRM calendar
            mgr_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            mgr_page = mgr_ctx.new_page()
            attach_error_listeners(mgr_page)
            mgr_page.goto(f"{BASE_URL}/manager", wait_until="networkidle")
            mgr_page.locator("#mgr-username").fill(os.environ.get("MANAGER_USERNAME", "Shady"))
            mgr_page.locator("#mgr-password").fill(os.environ.get("MANAGER_PASSWORD", "12345678"))
            mgr_page.locator("#mgr-login-form button[type='submit']").click()
            mgr_page.wait_for_selector("#mgr-workspace:not(.hidden)")
            mgr_page.wait_for_selector("#mgr-bookings-list article")
            mgr_event_opts = mgr_page.locator("#mgr-event-select option").count()
            assert mgr_event_opts >= 15, f"Expected >= 15 events in manager select (not truncated at 12), got {mgr_event_opts}"

            booking_card = mgr_page.locator("#mgr-bookings-list article", has_text=party_title).first
            assert booking_card.is_visible(), f"Booking {party_title} not visible on manager portal"
            booking_card.locator("button[data-decision='approved']").click()
            mgr_page.wait_for_timeout(600)

            mgr_page.locator("[data-mgr-open='crm']").click()
            mgr_page.wait_for_selector("#mgr-crm-calendar .cal-v2-shell")
            mgr_page.locator("#theme-toggle-btn").click()
            mgr_page.wait_for_function("document.documentElement.getAttribute('data-theme') === 'light'")
            mgr_page.wait_for_timeout(250)
            crm_week_hdr_color = mgr_page.evaluate("getComputedStyle(document.querySelector('.crm-week-h1')).color")
            crm_cell_color = mgr_page.evaluate("getComputedStyle(document.querySelector('.crm-cell-blue')).color")
            cal_wday_color = mgr_page.evaluate("getComputedStyle(document.querySelector('.cal-v2-wday')).color")
            crm_kpi_colors = mgr_page.evaluate("Array.from(document.querySelectorAll('#mgr-crm-kpis .kpi-value')).map(e => getComputedStyle(e).color)")
            assert crm_week_hdr_color == "rgb(255, 255, 255)", f"CRM week header unreadable in light mode: {crm_week_hdr_color}"
            assert crm_cell_color == "rgb(255, 255, 255)", f"CRM colored cell unreadable in light mode: {crm_cell_color}"
            assert cal_wday_color == "rgb(194, 65, 12)", f"Expected #c2410c on .cal-v2-wday in light mode, got {cal_wday_color}"
            assert "rgb(249, 115, 22)" not in crm_kpi_colors and "rgb(56, 189, 248)" not in crm_kpi_colors, f"Low-contrast KPI colors in light mode: {crm_kpi_colors}"
            mgr_page.locator("#theme-toggle-btn").click()
            mgr_page.wait_for_function("document.documentElement.getAttribute('data-theme') === 'dark'")
            mgr_page.screenshot(path=os.path.join(SCREENSHOT_DIR, "manager-crm-desktop.png"), full_page=False)
            mgr_ctx.close()

            # 8. Staff Portal: login, generate QR pass, verify QR token manually
            stf_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            stf_page = stf_ctx.new_page()
            attach_error_listeners(stf_page)
            stf_page.goto(f"{BASE_URL}/staff", wait_until="networkidle")
            stf_page.locator("#staff-username").fill(os.environ.get("STAFF_USERNAME", "Alexander"))
            stf_page.locator("#staff-password").fill(os.environ.get("STAFF_PASSWORD", "12345678"))
            stf_page.locator("#staff-login-form button[type='submit']").click()
            stf_page.wait_for_selector("#staff-workspace:not(.hidden)")
            stf_event_opts = stf_page.locator("#staff-event-select option").count()
            assert stf_event_opts >= 15, f"Expected >= 15 events in staff select (not truncated at 12), got {stf_event_opts}"

            stf_page.locator("#staff-tabs button[data-filter='approved']").click()
            approved_item = stf_page.locator("#staff-bookings-list .order-item", has_text=party_title).first
            approved_item.wait_for(state="visible")
            approved_item.click()

            stf_page.locator("#guest-names-input").fill("ضيف اختبار بلايرايت")
            stf_page.locator("#generate-passes-form button[type='submit']").click()
            token_el = stf_page.locator("#staff-generator-panel .pass-card .token-code").first
            token_el.wait_for(state="visible")
            qr_token = token_el.inner_text().strip()
            assert qr_token.startswith("LAYALI-"), f"Unexpected QR token: {qr_token}"

            stf_page.locator("#manual-qr-input").fill(qr_token)
            stf_page.locator("#manual-verify-form button[type='submit']").click()
            stf_page.wait_for_selector("#scan-verdict-container .verdict-box.accepted")
            stf_page.screenshot(path=os.path.join(SCREENSHOT_DIR, "staff-qr-desktop.png"), full_page=False)
            stf_ctx.close()

            context.close()
            browser.close()

        assert not console_errors, f"Console errors detected: {console_errors}"
        assert not page_errors, f"Uncaught page errors detected: {page_errors}"
        print(f"E2E PASS: All Playwright assertions passed (screenshots saved to {SCREENSHOT_DIR}).")
    finally:
        server_proc.terminate()
        try:
            server_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server_proc.kill()


if __name__ == "__main__":
    try:
        run_e2e()
    except Exception as exc:
        print(f"E2E FAIL: {exc}", file=sys.stderr)
        sys.exit(1)
