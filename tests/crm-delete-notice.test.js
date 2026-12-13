'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('CRM delete fallback notice is specific and never surfaces the unrelated global 404 text', () => {
  const source = fs.readFileSync(require.resolve('../public/js/pages/manager.js'), 'utf8');
  const match = source.match(/function crmDeleteErrorMessage\(err, subject\) \{[\s\S]*?\n  \}/);
  assert.ok(match, 'manager bundle contains the CRM delete error formatter');
  const formatter = vm.runInNewContext(`(${match[0].replace(/^function crmDeleteErrorMessage/, 'function')})`);
  const displayedText = formatter({ message: 'الصفحة المطلوبة غير موجودة.' });
  assert.match(displayedText, /تعذر حذف ملف العميل: مسار الحذف غير متاح/);
  assert.doesNotMatch(displayedText, /الصفحة المطلوبة غير موجودة/);
});
