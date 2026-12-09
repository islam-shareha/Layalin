'use strict';

/**
 * Encode a keyset cursor payload into an opaque Base64URL token.
 * @param {Record<string, unknown>} payload
 * @returns {string}
 */
function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/**
 * Decode and validate an opaque Base64URL cursor token.
 * Throws an Error with status=400 if malformed or missing expected keys.
 * @param {string | undefined | null} rawCursor
 * @param {string[]} expectedKeys
 * @returns {Record<string, unknown> | null}
 */
function decodeCursor(rawCursor, expectedKeys = []) {
  if (rawCursor === undefined || rawCursor === null) return null;
  const trimmed = String(rawCursor).trim();
  if (!trimmed) return null;

  let parsed;
  try {
    const jsonStr = Buffer.from(trimmed, 'base64url').toString('utf8');
    parsed = JSON.parse(jsonStr);
  } catch (_err) {
    const err = new Error('رمز الترقيم (cursor) غير صالح.');
    err.status = 400;
    throw err;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new Error('رمز الترقيم (cursor) غير صالح.');
    err.status = 400;
    throw err;
  }

  for (const key of expectedKeys) {
    if (!(key in parsed) || parsed[key] === undefined || parsed[key] === null || parsed[key] === '') {
      const err = new Error('رمز الترقيم (cursor) ناقص أو غير صالح.');
      err.status = 400;
      throw err;
    }
  }

  return parsed;
}

/**
 * Parse and bound a ?limit= query parameter.
 * @param {unknown} rawLimit
 * @param {number} defaultLimit
 * @param {number} maxLimit
 * @returns {number}
 */
function parseLimit(rawLimit, defaultLimit = 20, maxLimit = 50) {
  if (rawLimit === undefined || rawLimit === null || String(rawLimit).trim() === '') {
    return defaultLimit;
  }
  const num = Number(rawLimit);
  if (!Number.isInteger(num) || num <= 0) {
    const err = new Error('قيمة عدد العناصر (limit) غير صالحة.');
    err.status = 400;
    throw err;
  }
  return Math.min(num, maxLimit);
}

/**
 * Slice a `limit + 1` query result into a page and keyset cursor metadata.
 * @template T
 * @param {T[]} rows
 * @param {number} limit
 * @param {(lastRow: T) => Record<string, unknown>} buildCursor
 */
function sliceCursorPage(rows, limit, buildCursor) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore && items.length > 0 ? encodeCursor(buildCursor(items[items.length - 1])) : null;
  return {
    items,
    pagination: {
      limit,
      nextCursor,
      hasMore
    }
  };
}

function cursorError(msg = 'رمز الترقيم (cursor) غير صالح.') {
  const err = new Error(msg);
  err.status = 400;
  return err;
}

function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function parseCursorPositiveBigint(val, errorMsg) {
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val <= 0) {
    throw cursorError(errorMsg);
  }
  return val;
}

function parseCursorRank(val, errorMsg) {
  if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > 2) {
    throw cursorError(errorMsg);
  }
  return val;
}

function parseCursorDate(val, errorMsg) {
  if (typeof val !== 'string') throw cursorError(errorMsg);
  const m = val.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw cursorError(errorMsg);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!isValidCalendarDate(y, mo, d)) throw cursorError(errorMsg);
  return m[0];
}

function parseCursorIsoTimestamp(val, errorMsg) {
  if (typeof val !== 'string') throw cursorError(errorMsg);
  const trimmed = val.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/);
  if (!m) throw cursorError(errorMsg);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  const ss = Number(m[6]);
  if (!isValidCalendarDate(y, mo, d) || hh > 23 || mm > 59 || ss > 59 || Number.isNaN(Date.parse(trimmed))) {
    throw cursorError(errorMsg);
  }
  return trimmed;
}

module.exports = {
  encodeCursor,
  decodeCursor,
  parseLimit,
  sliceCursorPage,
  parseCursorPositiveBigint,
  parseCursorRank,
  parseCursorDate,
  parseCursorIsoTimestamp
};
