'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LOGO_PATH = path.join(__dirname, '..', 'public', 'images', 'layalin-logo.jpg');
let cachedLogoDataUri = null;
function getLogoDataUri() {
  if (cachedLogoDataUri !== null) return cachedLogoDataUri;
  try {
    const buf = fs.readFileSync(LOGO_PATH);
    cachedLogoDataUri = `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch (_err) {
    cachedLogoDataUri = '';
  }
  return cachedLogoDataUri;
}

/**
 * UTF-8 BOM CSV builder for Arabic-friendly Excel downloads.
 */

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Prevent CSV formula injection when opened in Excel
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [];
  lines.push(headers.map(escapeCsvCell).join(','));
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function escapeHtml(val) {
  return String(val == null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toExcelHtml(title, headers, rows) {
  const logoUri = getLogoDataUri();
  const logoHtml = logoUri
    ? `<img src="${logoUri}" width="44" height="44" style="vertical-align:middle;margin-left:10px;" alt="Layalin" />`
    : '';
  const ths = headers.map((h) =>
    `<th style="background:#1B4D3E;color:#FFFFFF;padding:8px 12px;border:1px solid #14532D;height:36px;vertical-align:middle;white-space:nowrap;font-weight:bold;text-align:center;">${escapeHtml(h)}</th>`
  ).join('');
  const trs = rows.length
    ? rows.map((row, idx) =>
      `<tr style="background:${idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF'};">${row.map((cell) =>
        `<td style="padding:7px 10px;border:1px solid #CBD5E1;height:28px;vertical-align:middle;text-align:center;white-space:nowrap;">${escapeHtml(cell)}</td>`
      ).join('')}</tr>`
    ).join('')
    : `<tr><td colspan="${headers.length}" style="padding:14px;text-align:center;color:#475569;border:1px solid #CBD5E1;height:34px;">لا توجد سجلات في هذه الفترة</td></tr>`;
  return `\uFEFF<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" dir="rtl" lang="ar">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; direction: rtl; }
  table { border-collapse: collapse; width: 100%; }
  td, th { mso-number-format: "\\@"; }
</style>
</head>
<body>
<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-family:Tahoma,Arial,sans-serif;font-size:11pt;">
  <thead>
    <tr>
      <th colspan="${headers.length}" style="background:#0B0912;color:#FFFFFF;padding:12px 16px;height:62px;vertical-align:middle;text-align:right;font-size:14pt;border:1px solid #0B0912;">
        ${logoHtml}<span style="color:#FDBA74;">LAYALIN</span> — ${escapeHtml(title)}
      </th>
    </tr>
    <tr>${ths}</tr>
  </thead>
  <tbody>${trs}</tbody>
</table>
</body></html>`;
}

module.exports = {
  escapeCsvCell,
  toCsv,
  toExcelHtml
};
