'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crm = require('../services/crm');

test('CRM phone normalization SQL maps Egyptian canonical, local, and international formats to the same digits', () => {
  const sql = crm.normalizedPhoneSql('$1');
  assert.match(sql, /LIKE '0020%' AND length\(/);
  assert.match(sql, /LIKE '20%' AND length\(/);
  assert.match(sql, /LIKE '1%' AND length\(/);
  assert.match(crm.customerAccountMatchSql('c', 'u'), /c\.user_id = u\.id/);
  assert.match(crm.customerAccountMatchSql('c', 'u'), /c\.email/);
});
