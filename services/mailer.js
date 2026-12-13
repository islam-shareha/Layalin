'use strict';

const nodemailer = require('nodemailer');

// Values shipped in .env.example, or anything that still looks like a sample,
// count as "not configured": sending with them fails in a confusing way.
const PLACEHOLDER_HINTS = [
  'your_email',
  'your_16_char',
  'your_postgres',
  'your_cloud',
  'your_password',
  'your_name',
  'example.com',
  'changeme'
];

function looksLikePlaceholder(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return false;
  return PLACEHOLDER_HINTS.some((hint) => text.includes(hint));
}

// Resend speaks HTTPS, so it needs no SMTP server and no Google Cloud project.
// When RESEND_API_KEY is set it becomes the delivery path; without it nothing
// about the SMTP path changes.
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function getResendConfig() {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM || process.env.MAIL_FROM || '').trim();
  const active = Boolean(apiKey);
  const problems = [];

  if (active) {
    if (looksLikePlaceholder(apiKey) || !/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey)) {
      problems.push('مفتاح RESEND_API_KEY شكله مش مظبوط: لازم يبدأ بـ re_ ويكون كامل زي اللي في resend.com/api-keys.');
    }
    const bareFrom = from.replace(/^.*<([^>]+)>$/, '$1').trim();
    if (!from) {
      problems.push('MAIL_FROM مش متحدد: لازم تحدد عنوان المرسل على دومين متحقق منه في Resend.');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bareFrom) || looksLikePlaceholder(from) || /yourdomain/i.test(from)) {
      problems.push('MAIL_FROM مش عنوان بريد صالح: حط عنوان على دومين متحقق منه في Resend.');
    }
  }

  return {
    active,
    enabled: active && problems.length === 0,
    apiKey,
    from: from || null,
    problem: problems.length > 0 ? problems[0] : null
  };
}

// Turns a Resend API failure into something a manager can act on. The
// provider's own words are appended by the caller, never swallowed.
function describeResendError(status, providerMessage) {
  const text = String(providerMessage || '');
  if (status === 401 || status === 403) {
    return 'Resend رفض المفتاح: المفتاح غلط أو اتشال. اعمل مفتاح جديد من resend.com/api-keys وحطه في RESEND_API_KEY.';
  }
  if (status === 422 || /domain|from/i.test(text)) {
    return 'Resend رفض البيانات: غالباً عنوان المرسل مش على دومين متحقق منه. راجع MAIL_FROM والدومين في Resend.';
  }
  if (status === 429) {
    return 'Resend رفض الطلب: تعديت حد الإرسال. استنى شوية وجرب تاني.';
  }
  if (status >= 500) {
    return 'Resend عنده مشكلة مؤقتة في السيرفر. جرب تاني بعد شوية.';
  }
  return text || 'Resend رفض الطلب.';
}

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const from = String(process.env.SMTP_FROM || user || 'noreply@layalin.app').trim();
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;

  const missing = [];
  if (!host) missing.push('SMTP_HOST');
  if (!user) missing.push('SMTP_USER');
  if (!pass) missing.push('SMTP_PASS');

  const placeholders = [];
  if (looksLikePlaceholder(host)) placeholders.push('SMTP_HOST');
  if (looksLikePlaceholder(user)) placeholders.push('SMTP_USER');
  if (looksLikePlaceholder(pass)) placeholders.push('SMTP_PASS');

  return {
    enabled: missing.length === 0 && placeholders.length === 0,
    host,
    port,
    secure,
    user,
    pass,
    from,
    missing,
    placeholders,
    placeholder: placeholders.length > 0
  };
}

function notConfiguredMessage(cfg) {
  if (cfg.placeholders.length > 0) {
    return `الإرسال الحقيقي مقفول: القيم اللي في .env لسه قيم تجريبية (${cfg.placeholders.join('، ')}). حط بيانات بريدك الحقيقية.`;
  }
  return `الإرسال الحقيقي مقفول: ناقص في .env (${cfg.missing.join('، ')}).`;
}

// Turns a nodemailer/provider failure into something a manager can act on.
function describeSmtpError(err) {
  const raw = (err && (err.message || err.toString())) || '';
  const code = err && (err.responseCode || err.code);
  if (code === 535 || /535|invalid login|authentication failed|EAUTH/i.test(raw)) {
    return 'خادم البريد رفض تسجيل الدخول (535): الباسورد غالباً مش App Password، أو الحساب مش مفعّل عليه التحقق بخطوتين.';
  }
  if (code === 'ETIMEDOUT' || code === 'ECONNECTION' || /timeout|timed? ?out/i.test(raw)) {
    return 'مفيش اتصال بخادم البريد (انتهت المهلة): راجع SMTP_HOST وSMTP_PORT والشبكة/الجدار الناري.';
  }
  if (code === 'ENOTFOUND' || code === 'EDNS' || /ENOTFOUND|getaddrinfo|dns/i.test(raw)) {
    return 'اسم خادم البريد غير معروف: راجع SMTP_HOST.';
  }
  if (code === 'ESOCKET' || /ssl|tls|certificate/i.test(raw)) {
    return 'مشكلة في تشفير الاتصال (SSL/TLS): جرّب SMTP_PORT=587 مع SMTP_SECURE=false، أو 465 مع true.';
  }
  if (code === 550 || code === 553 || /550|553|sender/i.test(raw)) {
    return 'الخادم رفض عنوان المرسل (SMTP_FROM): لازم يكون نفس حساب SMTP_USER أو عنوان مسموح بيه.';
  }
  return raw || 'فشل الإرسال عبر خادم البريد.';
}

function buildTransport(cfg) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass }
  });
}

async function verifySmtp() {
  const cfg = getSmtpConfig();
  if (!cfg.enabled) {
    return {
      configured: false,
      ok: false,
      error: notConfiguredMessage(cfg),
      host: cfg.host || null,
      port: cfg.port,
      from: cfg.from,
      missing: cfg.missing,
      placeholders: cfg.placeholders
    };
  }
  try {
    await buildTransport(cfg).verify();
    return {
      configured: true,
      ok: true,
      error: null,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      from: cfg.from,
      user: cfg.user,
      missing: [],
      placeholders: []
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      error: describeSmtpError(err),
      detail: (err && err.message) || String(err),
      code: (err && (err.responseCode || err.code)) || null,
      host: cfg.host,
      port: cfg.port,
      from: cfg.from,
      user: cfg.user,
      missing: [],
      placeholders: []
    };
  }
}

async function sendViaResend(cfg, { to, subject, text, html }) {
  const payload = { from: cfg.from, to: [to], subject, text };
  if (html) payload.html = html;

  let response;
  let body = {};
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const raw = await response.text();
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch (_parseErr) {
      body = { message: raw };
    }
  } catch (err) {
    const friendly = 'مفيش اتصال بـ Resend (شبكة أو DNS): راجع الإنترنت أو الجدار الناري.';
    const wrapped = new Error(`الإرسال عبر Resend فشل: ${friendly}`);
    wrapped.transport = 'resend';
    wrapped.deliveryError = friendly;
    wrapped.providerDetail = (err && err.message) || String(err);
    throw wrapped;
  }

  if (!response.ok) {
    const providerMessage = (body && (body.message || body.error)) || `HTTP ${response.status}`;
    const friendly = describeResendError(response.status, providerMessage);
    const wrapped = new Error(`الإرسال عبر Resend فشل: ${friendly} (رد Resend: ${providerMessage})`);
    wrapped.transport = 'resend';
    wrapped.deliveryError = friendly;
    wrapped.providerDetail = providerMessage;
    wrapped.providerStatus = response.status;
    throw wrapped;
  }

  const id = body && body.id;
  return {
    sent: true,
    status: 'sent',
    transport: 'resend',
    info: id ? `تم الإرسال عبر Resend (id: ${id})` : 'تم الإرسال عبر Resend بنجاح'
  };
}

async function sendEmail({ to, subject, text, html }) {
  const resend = getResendConfig();
  if (resend.active) {
    if (!resend.enabled) {
      return {
        sent: false,
        status: 'saved',
        transport: 'resend',
        info: `الإرسال الحقيقي مقفول عبر Resend: ${resend.problem} الرسالة اتحفظت في السجل بس.`
      };
    }
    return sendViaResend(resend, { to, subject, text, html });
  }

  const cfg = getSmtpConfig();
  if (!cfg.enabled) {
    return {
      sent: false,
      status: 'saved',
      transport: 'smtp',
      info: `لم يتم الإرسال: ${notConfiguredMessage(cfg)} الرسالة اتحفظت في السجل بس.`
    };
  }

  try {
    const info = await buildTransport(cfg).sendMail({
      from: cfg.from,
      to,
      subject,
      text,
      html: html || undefined
    });
    return {
      sent: true,
      status: 'sent',
      transport: 'smtp',
      info: info.messageId || 'تم الإرسال عبر خادم البريد بنجاح'
    };
  } catch (err) {
    const friendly = describeSmtpError(err);
    const raw = (err && err.message) || String(err);
    const providerPart = raw && !friendly.includes(raw) ? ` (رد الخادم: ${raw})` : '';
    const wrapped = new Error(`الإرسال عبر خادم البريد (SMTP) فشل: ${friendly}${providerPart}`);
    wrapped.transport = 'smtp';
    wrapped.deliveryError = friendly;
    wrapped.smtpError = friendly;
    wrapped.smtpDetail = raw;
    wrapped.providerDetail = raw;
    wrapped.smtpCode = (err && (err.responseCode || err.code)) || null;
    throw wrapped;
  }
}

// Which path a send would take right now, and why it is closed if it is.
function getDeliveryStatus() {
  const resend = getResendConfig();
  if (resend.active) {
    return {
      transport: 'resend',
      configured: resend.enabled,
      from: resend.from,
      problem: resend.enabled ? null : `عبر Resend — ${resend.problem}`
    };
  }
  const cfg = getSmtpConfig();
  return {
    transport: 'smtp',
    configured: cfg.enabled,
    from: cfg.from,
    problem: cfg.enabled ? null : `عبر خادم البريد (SMTP) — ${notConfiguredMessage(cfg)}`
  };
}

module.exports = {
  getSmtpConfig,
  getResendConfig,
  describeResendError,
  getDeliveryStatus,
  notConfiguredMessage,
  describeSmtpError,
  verifySmtp,
  looksLikePlaceholder,
  sendEmail
};
