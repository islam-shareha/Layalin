/**
 * The browser copy of the sign-up field rules in services/validation.js.
 * Keep the two in step: this one decides which Arabic message is shown, the
 * server one decides whether the account is created.
 */
(function (root) {
  'use strict';

  const MOBILE_LOCAL = /^01[0125]\d{8}$/;
  // Exactly four parts, the same as services/validation.js.
  const NAME_PARTS = 4;

  const MESSAGES = {
    phone: 'رقم الموبايل لازم يكون رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).',
    email: 'يرجى إدخال بريد إلكتروني صالح مثل name@example.com.',
    name: 'الاسم لازم يكون رباعي (أربع أسماء بالظبط، مش أكتر ومش أقل).'
  };

  function normalizePhone(value) {
    let text = String(value == null ? '' : value).trim().replace(/[\s\-().\u00a0\u200f\u200e]/g, '');
    if (text.startsWith('+')) text = text.slice(1);
    if (text.startsWith('00')) text = text.slice(2);
    if (text.startsWith('20') && text.length > 10) text = '0' + text.slice(2);
    return text.replace(/\D/g, '');
  }

  function isValidPhone(value) {
    return MOBILE_LOCAL.test(normalizePhone(value));
  }

  function isValidEmail(value) {
    const email = String(value == null ? '' : value).trim();
    if (!email || email.length > 254) return false;
    const at = email.indexOf('@');
    if (at < 1 || at !== email.lastIndexOf('@')) return false;
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (!local || local.length > 64) return false;
    if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
    if (!/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return false;
    if (!domain || domain.length > 253 || domain.includes('..')) return false;
    const labels = domain.split('.');
    if (labels.length < 2) return false;
    for (let i = 0; i < labels.length; i += 1) {
      const label = labels[i];
      if (!label || label.length > 63) return false;
      if (!/^[A-Za-z0-9-]+$/.test(label)) return false;
      if (label.startsWith('-') || label.endsWith('-')) return false;
    }
    return /^[A-Za-z]{2,}$/.test(labels[labels.length - 1]);
  }

  function nameParts(value) {
    return String(value == null ? '' : value).trim().split(/\s+/).filter(Boolean);
  }

  function isValidFullName(value) {
    return nameParts(value).length === NAME_PARTS;
  }

  root.LayaliValidate = {
    MESSAGES: MESSAGES,
    NAME_PARTS: NAME_PARTS,
    MIN_NAME_PARTS: NAME_PARTS,
    normalizePhone: normalizePhone,
    isValidPhone: isValidPhone,
    isValidEmail: isValidEmail,
    nameParts: nameParts,
    isValidFullName: isValidFullName
  };
})(window);
