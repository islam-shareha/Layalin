'use strict';

const nodemailer = require('nodemailer');

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const from = String(process.env.SMTP_FROM || user || 'noreply@layalin.app').trim();
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;

  return {
    enabled: Boolean(host && user && pass),
    host,
    port,
    secure,
    user,
    pass,
    from
  };
}

async function sendEmail({ to, subject, text, html }) {
  const cfg = getSmtpConfig();
  if (!cfg.enabled) {
    return {
      sent: false,
      status: 'saved',
      info: 'تم تسجيل الإيميل بنجاح (أضف SMTP_HOST وSMTP_USER وSMTP_PASS في ملف .env للإرسال الفعلي عبر البريد).'
    };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass
    }
  });

  const info = await transporter.sendMail({
    from: cfg.from,
    to,
    subject,
    text,
    html: html || undefined
  });

  return {
    sent: true,
    status: 'sent',
    info: info.messageId || 'تم الإرسال عبر خادم البريد بنجاح'
  };
}

module.exports = {
  getSmtpConfig,
  sendEmail
};
