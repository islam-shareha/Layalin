'use strict';

/**
 * Sales dashboards.
 *
 *  - Manager: «تقارير الموظفين والارباح» — greeting, KPI cards with the change
 *    against last month, a monthly chart (this year against last year) beside
 *    the target ring, the ranked staff table where the manager sets each
 *    target, and the latest bookings.
 *  - Staff: «لوحة أدائي ومبيعاتي» — the same structure with that person's own
 *    numbers only.
 *
 * The charts are drawn here as inline SVG: no CDN, no chart library. Figures
 * come from GET /api/dashboard/sales and GET /api/dashboard/me.
 */
(function (root) {
  const { escapeHtml, formatCurrency, statusBadge, showToast, api } = root.LayaliUI;

  const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const MONTHS_SHORT = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];

  function currentMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  function monthLabel(month) {
    const [year, mon] = String(month || '').split('-');
    const idx = Number(mon) - 1;
    return MONTHS_AR[idx] ? `${MONTHS_AR[idx]} ${year}` : month;
  }

  function monthShort(month) {
    const idx = Number(String(month || '').split('-')[1]) - 1;
    return MONTHS_SHORT[idx] || month;
  }

  function pctLabel(value) {
    if (value === null || value === undefined) return 'بدون تارجت';
    return `${Number(value).toLocaleString('en-US')}%`;
  }

  function num(value) {
    return Number(value || 0).toLocaleString('en-US');
  }

  function deltaBadge(value) {
    if (value === null || value === undefined) {
      return '<span class="kpi-delta is-flat">لا مقارنة</span>';
    }
    const up = value >= 0;
    return `<span class="kpi-delta ${up ? 'is-up' : 'is-down'}">${up ? '▲' : '▼'} ${num(Math.abs(value))}% <span class="kpi-delta-note">عن الشهر السابق</span></span>`;
  }

  function kpi(label, value, hint, delta) {
    return `<div class="kpi-card">
      <div class="kpi-label">${escapeHtml(label)}</div>
      <div class="kpi-value">${value}</div>
      ${delta !== undefined ? deltaBadge(delta) : hint ? `<div class="dash-hint">${escapeHtml(hint)}</div>` : ''}
    </div>`;
  }

  /* ---------------------------------------------------------------- charts */

  function lineChart(series, months) {
    const rows = series.slice(-months);
    if (!rows.length) return '<p class="dash-hint">لا توجد بيانات كافية بعد.</p>';
    const W = 720;
    const H = 260;
    const padL = 64;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const max = Math.max.apply(null, rows.map((r) => Math.max(r.sales, r.lastYear, 1)));
    const step = Math.pow(10, Math.floor(Math.log10(max))) / 2;
    const top = Math.ceil(max / step) * step || 1;

    const x = (i) => padL + (rows.length === 1 ? innerW / 2 : (innerW * i) / (rows.length - 1));
    const y = (v) => padT + innerH - (innerH * Math.min(v, top)) / top;

    const path = (key) => rows.map((r, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(' ');
    const area = `${path('sales')} L${x(rows.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${x(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

    const gridLines = [0, 0.25, 0.5, 0.75, 1]
      .map((f) => {
        const value = top * f;
        const gy = y(value);
        return `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" class="chart-grid" />
          <text x="${padL - 10}" y="${(gy + 4).toFixed(1)}" class="chart-axis" text-anchor="end">${num(Math.round(value))}</text>`;
      })
      .join('');

    const dots = rows
      .map(
        (r, i) =>
          `<circle cx="${x(i).toFixed(1)}" cy="${y(r.sales).toFixed(1)}" r="3.5" class="chart-dot"><title>${escapeHtml(monthLabel(r.month))}: ${escapeHtml(formatCurrency(r.sales))}</title></circle>`
      )
      .join('');

    const labels = rows
      .map((r, i) => `<text x="${x(i).toFixed(1)}" y="${H - 12}" class="chart-axis" text-anchor="middle">${escapeHtml(monthShort(r.month))}</text>`)
      .join('');

    return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="مبيعات الشهور">
      ${gridLines}
      <path d="${area}" class="chart-area" />
      <path d="${path('lastYear')}" class="chart-line is-last" />
      <path d="${path('sales')}" class="chart-line is-now" />
      ${dots}
      ${labels}
    </svg>`;
  }

  function ringChart(percent, caption) {
    const value = percent === null || percent === undefined ? 0 : Math.max(0, Math.min(100, Number(percent)));
    const R = 62;
    const C = 2 * Math.PI * R;
    const dash = (C * value) / 100;
    const label = percent === null || percent === undefined ? '—' : `${num(percent)}%`;
    return `<svg class="ring-svg" viewBox="0 0 160 160" role="img" aria-label="نسبة تحقيق التارجت">
      <circle cx="80" cy="80" r="${R}" class="ring-track" />
      <circle cx="80" cy="80" r="${R}" class="ring-fill"
              stroke-dasharray="${dash.toFixed(1)} ${(C - dash).toFixed(1)}"
              transform="rotate(-90 80 80)" />
      <text x="80" y="76" class="ring-value" text-anchor="middle">${escapeHtml(label)}</text>
      <text x="80" y="98" class="ring-caption" text-anchor="middle">${escapeHtml(caption)}</text>
    </svg>`;
  }

  function breakdownList(rows) {
    return `<ul class="dash-legend">${rows
      .map(
        (r) => `<li><span class="legend-dot is-${escapeHtml(r.key)}"></span>${escapeHtml(r.label)}<strong>${num(r.count)}</strong></li>`
      )
      .join('')}</ul>`;
  }

  function chartPanel(data, title, subtitle) {
    return `<div class="card stack-sm dash-panel-wide">
      <div class="row-between">
        <div>
          <h3 class="card-title" style="margin:0;">${escapeHtml(title)}</h3>
          <p class="dash-hint" style="margin:2px 0 0;">${escapeHtml(subtitle)}</p>
        </div>
        <div class="dash-chart-controls">
          <span class="legend-key"><span class="legend-dot is-now"></span>السنة الحالية</span>
          <span class="legend-key"><span class="legend-dot is-last"></span>السنة الماضية</span>
          <select class="form-control dash-range" data-chart-range>
            <option value="6">آخر 6 شهور</option>
            <option value="12">آخر 12 شهر</option>
          </select>
        </div>
      </div>
      <div class="chart-wrap" data-chart-body>${lineChart(data.series, 6)}</div>
    </div>`;
  }

  function ringPanel(data, title) {
    const ring = data.ring || { target: 0, sales: 0, percent: null };
    return `<div class="card stack-sm">
      <div class="row-between">
        <h3 class="card-title" style="margin:0;">${escapeHtml(title)}</h3>
        <span class="dash-hint">${escapeHtml(monthLabel(data.month))}</span>
      </div>
      <div class="ring-wrap">
        ${ringChart(ring.percent, 'من التارجت')}
        <div class="ring-side">
          <div class="ring-line"><span>المبيعات</span><strong>${escapeHtml(formatCurrency(ring.sales))}</strong></div>
          <div class="ring-line"><span>التارجت</span><strong>${ring.target > 0 ? escapeHtml(formatCurrency(ring.target)) : 'لم يُحدد'}</strong></div>
        </div>
      </div>
      <p class="dash-hint" style="margin:10px 0 0;">حجوزات الشهر بحالتها</p>
      ${breakdownList(data.breakdown || [])}
    </div>`;
  }

  /* ----------------------------------------------------------------- views */

  function greeting(data, subtitle, extra) {
    return `<div class="dash-head">
      <div>
        <h2 class="dash-greeting">مرحبًا، ${escapeHtml((data.greeting && data.greeting.name) || '')}</h2>
        <p class="dash-hint" style="margin:2px 0 0;">${escapeHtml(subtitle)}</p>
      </div>
      <div class="dash-head-actions">${extra || ''}</div>
    </div>`;
  }

  function staffTable(data) {
    if (!data.staff.length) return '<p class="dash-hint">لا يوجد موظفون مفعّلون بعد.</p>';
    const rows = data.staff
      .map((s, i) => {
        const rank = i + 1;
        return `<tr data-staff-row="${escapeHtml(s.userId)}">
          <td><span class="rank-badge ${rank === 1 ? 'is-first' : ''}">${rank}</span> ${escapeHtml(s.name)}</td>
          <td>${num(s.bookings)}</td>
          <td class="num">${escapeHtml(formatCurrency(s.sales))}</td>
          <td class="num">${escapeHtml(formatCurrency(s.collected))}</td>
          <td class="num">${escapeHtml(formatCurrency(s.outstanding))}</td>
          <td class="num">${s.target > 0 ? escapeHtml(formatCurrency(s.target)) : '<span class="dash-hint">لم يُحدد</span>'}</td>
          <td class="target-cell">
            <div class="target-line">${progressBar(s.percent)}<span class="target-pct">${escapeHtml(pctLabel(s.percent))}</span></div>
          </td>
          <td class="target-set">
            <input type="number" min="0" step="500" class="target-input" data-target-input="${escapeHtml(s.userId)}" value="${s.target || ''}" placeholder="التارجت">
            <button type="button" class="btn btn-secondary btn-sm" data-target-save="${escapeHtml(s.userId)}">حفظ</button>
          </td>
        </tr>`;
      })
      .join('');
    return `<div class="table-wrap"><table class="data-table dash-table">
      <thead><tr>
        <th>الترتيب / الموظف</th><th>الحجوزات</th><th>المبيعات</th><th>المحصّل</th><th>المستحق</th>
        <th>التارجت</th><th>نسبة التحقيق</th><th>تحديد التارجت</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  function progressBar(percent) {
    if (percent === null || percent === undefined) {
      return '<div class="progress-track"><div class="progress-fill" style="width:0%"></div></div>';
    }
    const width = Math.max(0, Math.min(100, Number(percent)));
    const cls = percent >= 100 ? 'is-hit' : percent >= 60 ? 'is-mid' : 'is-low';
    return `<div class="progress-track"><div class="progress-fill ${cls}" style="width:${width}%"></div></div>`;
  }

  function recentTable(rows, withStaff) {
    if (!rows || !rows.length) return '<p class="dash-hint">لا توجد حجوزات في هذا الشهر.</p>';
    return `<div class="table-wrap"><table class="data-table dash-table">
      <thead><tr><th>الكود</th><th>العميل</th><th>الحفلة</th><th>تاريخ الحفلة</th><th>القيمة</th><th>الحالة</th>${withStaff ? '<th>الموظف</th>' : ''}</tr></thead>
      <tbody>${rows
        .map(
          (b) => `<tr>
            <td>${escapeHtml(b.code)}</td>
            <td>${escapeHtml(b.client || '—')}</td>
            <td>${escapeHtml(b.title)}</td>
            <td>${escapeHtml(b.date || '')}</td>
            <td class="num">${escapeHtml(formatCurrency(b.total))}</td>
            <td>${statusBadge(b.status)}</td>
            ${withStaff ? `<td>${escapeHtml(b.staff || '')}</td>` : ''}
          </tr>`
        )
        .join('')}</tbody>
    </table></div>`;
  }

  function revenueBreakdownCard(data, role) {
    const r = role === 'manager' ? data.totals.revenueBreakdown : data.me.revenueBreakdown;
    if (!r) return '';
    const line = (label, sales, collected, note = '') => `<tr><td>${escapeHtml(label)}${note ? `<div class="dash-hint">${escapeHtml(note)}</div>` : ''}</td><td class="num">${escapeHtml(formatCurrency(sales))}</td><td class="num">${escapeHtml(formatCurrency(collected))}</td><td class="num">${escapeHtml(formatCurrency(Number(sales)-Number(collected)))}</td></tr>`;
    return `<div class="card stack-sm revenue-breakdown">
      <div class="row-between"><h3 class="card-title" style="margin:0;">إيرادات الشهر ومصادرها</h3><strong>${escapeHtml(formatCurrency(r.total))}</strong></div>
      <div class="table-wrap"><table class="data-table dash-table"><thead><tr><th>المصدر</th><th>إجمالي الحجز</th><th>المحصّل</th><th>المتبقي</th></tr></thead><tbody>
        ${line('حجوزات المناسبات',r.eventBookings.sales,r.eventBookings.collected,`${num(r.eventBookings.count)} حجز، تشمل قيمة التصوير`)}
        ${line('التذاكر المدفوعة',r.tickets.sales,r.tickets.collected,`${num(r.tickets.bookings)} طلب مدفوع، ${num(r.tickets.quantity)} تذكرة. لا تُحسب تذاكر QR ثانية`)}
        <tr class="revenue-total"><th>الإجمالي</th><th class="num">${escapeHtml(formatCurrency(r.total))}</th><th class="num">${escapeHtml(formatCurrency(r.collected))}</th><th class="num">${escapeHtml(formatCurrency(r.outstanding))}</th></tr>
      </tbody></table></div>
      <p class="dash-hint">عروض أسعار رويال جيت غير المحصّلة: ${escapeHtml(formatCurrency(r.royalGateQuotes.quoted))} (${num(r.royalGateQuotes.count)} عرض)، غير داخلة في الإيراد. لا توجد بيانات تكاليف لحساب صافي الربح.</p>
    </div>`;
  }

  const DEFINITIONS = `<div class="dash-note">
    <strong>معنى الأرقام:</strong>
    <ul>
      <li><strong>إيرادات الحجوزات</strong> = قيمة حجوزات المناسبات غير المرفوضة أو الملغاة، وتشمل التصوير داخل إجمالي الحجز، مع إظهار المدفوع الفعلي منفصلًا.</li>
      <li><strong>إيرادات التذاكر</strong> = إجمالي طلبات التذاكر المدفوعة فقط؛ تذاكر QR إثبات إصدار وليست مبلغًا إضافيًا.</li>
      <li><strong>المتبقي</strong> = إجمالي الحجز ناقص المحصّل، والحالتان مقصورتان على الحجوزات المؤهلة في الشهر المحدد.</li>
      <li><strong>المحصّل</strong> = الدفعات المسجّلة ناقص المرتجعات على الحجوزات المؤهلة، داخل نفس شهر الإنشاء المحدد.</li>
      <li>عروض أسعار رويال جيت غير المدفوعة منفصلة ولا تدخل في إجمالي الإيرادات.</li>
      <li><strong>صافي الربح</strong> غير متاح لأن النظام لا يسجّل تكاليف الحجوزات.</li>
      <li><strong>التارجت</strong> = رقم شهري يحدده المدير لكل موظف، والنسبة = المبيعات ÷ التارجت.</li>
    </ul>
  </div>`;

  function managerHtml(data) {
    const t = data.totals;
    return greeting(
      data,
      `ملخّص ${monthLabel(data.month)}: إيرادات الحجوزات والتذاكر، والمحصّل، وأداء كل موظف مقابل تارجه.`,
      ''
    ) +
      `<div class="kpi-grid">
        ${kpi('إجمالي الإيرادات', escapeHtml(formatCurrency(t.sales)), 'قيمة الحجوزات والتذاكر المؤهلة')}
        ${kpi('المحصّل', escapeHtml(formatCurrency(t.collected)), 'الدفعات ناقص المرتجعات')}
        ${kpi('المتبقي', escapeHtml(formatCurrency(t.outstanding)), 'الإيرادات ناقص المحصّل')}
        ${kpi('الحجوزات المؤهلة', num(t.bookings))}
        ${kpi('صافي الربح', 'غير متاح', 'التكاليف غير مسجّلة')}
      </div>
      ${revenueBreakdownCard(data, 'manager')}
      <div class="dash-panels">
        ${chartPanel(data, 'المبيعات شهر بشهر', 'مبيعات هذه السنة مقابل نفس الشهور من السنة الماضية')}
        ${ringPanel(data, 'تقدّم الفريق في التارجت')}
      </div>
      <div class="card stack-sm">
        <div class="row-between">
          <h3 class="card-title" style="margin:0;">أداء كل موظف مقابل التارجت — ${escapeHtml(monthLabel(data.month))}</h3>
          <span class="dash-hint">مرتّب من الأعلى مبيعًا</span>
        </div>
        ${staffTable(data)}
      </div>
      <div class="card stack-sm">
        <h3 class="card-title" style="margin:0;">آخر الحجوزات</h3>
        ${recentTable(data.recent, true)}
      </div>
      ${DEFINITIONS}`;
  }

  function staffHtml(data) {
    const m = data.me;
    return greeting(
      data,
      `أرقامك أنت فقط في ${monthLabel(data.month)}: إيراداتك ومحصّلك وتارجتك ونسبة تحقيقه.`,
      m.rank ? `<span class="rank-pill">ترتيبك ${num(m.rank)} من ${num(m.staffCount)}</span>` : ''
    ) +
      `<div class="kpi-grid">
        ${kpi('إجمالي الإيرادات', escapeHtml(formatCurrency(m.sales)), 'قيمة الحجوزات والتذاكر المؤهلة')}
        ${kpi('المحصّل', escapeHtml(formatCurrency(m.collected)), 'الدفعات ناقص المرتجعات')}
        ${kpi('المتبقي', escapeHtml(formatCurrency(m.outstanding)), 'الإيرادات ناقص المحصّل')}
        ${kpi('الحجوزات المؤهلة', num(m.bookings))}
        ${kpi('صافي الربح', 'غير متاح', 'التكاليف غير مسجّلة')}
        ${kpi('تارجتي', m.target > 0 ? escapeHtml(formatCurrency(m.target)) : 'لم يُحدد', m.target > 0 ? pctLabel(m.percent) : 'حدده المدير')}
      </div>
      ${revenueBreakdownCard(data, 'staff')}
      <div class="dash-panels">
        ${chartPanel(data, 'مبيعاتي شهر بشهر', 'مبيعاتي هذه السنة مقابل نفس الشهور من السنة الماضية')}
        ${ringPanel(data, 'تقدّمي في التارجت')}
      </div>
      <div class="card stack-sm">
        <h3 class="card-title" style="margin:0;">حجوزاتي في ${escapeHtml(monthLabel(data.month))}</h3>
        ${recentTable(data.recent, false)}
        <p class="dash-hint">المبيعات في الأعلى لا تشمل الحجوزات الملغاة أو المرفوضة، لكنها تظهر هنا بحالتها.</p>
      </div>
      ${DEFINITIONS}`;
  }

  const state = {
    manager: { month: currentMonth(), data: null, loading: false, range: 6 },
    staff: { month: currentMonth(), data: null, loading: false, range: 6 }
  };

  function scopeEls(scope) {
    const prefix = scope === 'manager' ? 'mgr' : 'staff';
    return {
      root: document.getElementById(`${prefix}-dash-body`),
      month: document.getElementById(`${prefix}-dash-month`),
      refresh: document.getElementById(`${prefix}-dash-refresh`)
    };
  }

  function wireCharts(scope, rootEl) {
    const st = state[scope];
    rootEl.querySelectorAll('[data-chart-range]').forEach((select) => {
      select.value = String(st.range);
      select.addEventListener('change', () => {
        st.range = Number(select.value) || 6;
        const body = rootEl.querySelector('[data-chart-body]');
        if (body && st.data) body.innerHTML = lineChart(st.data.series, st.range);
      });
    });
  }

  async function load(scope, opts) {
    const els = scopeEls(scope);
    if (!els.root) return;
    const st = state[scope];
    if (st.loading) return;
    st.loading = true;
    const month = (els.month && els.month.value) || st.month;
    st.month = month;
    if (!opts || !opts.quiet) els.root.innerHTML = '<p class="dash-hint">جارٍ التحميل…</p>';
    try {
      const url = scope === 'manager' ? `/api/dashboard/sales?month=${encodeURIComponent(month)}` : `/api/dashboard/me?month=${encodeURIComponent(month)}`;
      const data = await api(url);
      st.data = data;
      els.root.innerHTML = scope === 'manager' ? managerHtml(data) : staffHtml(data);
      wireCharts(scope, els.root);
      if (scope === 'manager') wireTargets(els.root);
    } catch (err) {
      if (err && err.status === 401) {
        els.root.innerHTML = '<p class="dash-hint">سجّل الدخول لعرض اللوحة.</p>';
      } else {
        els.root.innerHTML = `<p class="dash-hint">تعذّر تحميل اللوحة: ${escapeHtml(err && err.message ? err.message : 'خطأ غير معروف')}</p>`;
      }
    } finally {
      st.loading = false;
    }
  }

  function wireTargets(rootEl) {
    rootEl.querySelectorAll('[data-target-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const userId = btn.getAttribute('data-target-save');
        const input = rootEl.querySelector(`[data-target-input="${userId}"]`);
        const value = Number(input && input.value);
        if (!Number.isFinite(value) || value < 0) {
          showToast('اكتب تارجت صحيح.', 'error');
          return;
        }
        btn.disabled = true;
        try {
          await api(`/api/staff-targets/${encodeURIComponent(userId)}`, {
            method: 'PUT',
            body: { month: state.manager.month, target: value }
          });
          showToast('تم حفظ التارجت.', 'success');
          await load('manager', { quiet: true });
        } catch (err) {
          showToast(err && err.message ? err.message : 'تعذّر حفظ التارجت.', 'error');
          btn.disabled = false;
        }
      });
    });
  }

  function mount(scope) {
    const els = scopeEls(scope);
    if (!els.root) return;
    if (els.month && !els.month.value) els.month.value = state[scope].month;
    if (els.month && !els.month.dataset.wired) {
      els.month.dataset.wired = '1';
      els.month.addEventListener('change', () => load(scope));
    }
    if (els.refresh && !els.refresh.dataset.wired) {
      els.refresh.dataset.wired = '1';
      els.refresh.addEventListener('click', () => load(scope));
    }
    load(scope);
  }

  root.LayaliDashboard = { mount, load, currentMonth };
})(window);
