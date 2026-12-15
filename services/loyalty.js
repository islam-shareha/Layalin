'use strict';

const crypto = require('node:crypto');

const POINT_VALUE_EGP = 1;
const REFERRAL_DISCOUNT_MAX_EGP = 50;
const REFERRAL_DISCOUNT_MAX_RATIO = 0.25;
const REFERRER_BONUS_POINTS = 50;
const REFERRED_BONUS_POINTS = 25;

function generateReferralCode() {
  return `LAYALI-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function ensureUserReferralCode(db, userId) {
  const existing = await db.query(
    'SELECT referral_code FROM users WHERE id = $1',
    [userId]
  );
  if (!existing.rowCount) return '';
  if (existing.rows[0].referral_code) return existing.rows[0].referral_code;

  for (let i = 0; i < 5; i += 1) {
    const code = generateReferralCode();
    try {
      const updated = await db.query(
        `UPDATE users
            SET referral_code = $2
          WHERE id = $1 AND (referral_code IS NULL OR referral_code = '')
          RETURNING referral_code`,
        [userId, code]
      );
      if (updated.rowCount) return updated.rows[0].referral_code;
      const recheck = await db.query('SELECT referral_code FROM users WHERE id = $1', [userId]);
      if (recheck.rowCount && recheck.rows[0].referral_code) return recheck.rows[0].referral_code;
    } catch (err) {
      if (err.code !== '23505') throw err;
    }
  }
  return '';
}

async function getLoyaltyProfile(db, userId) {
  const referralCode = await ensureUserReferralCode(db, userId);
  const userRes = await db.query(
    'SELECT loyalty_points FROM users WHERE id = $1',
    [userId]
  );
  const loyaltyPoints = userRes.rowCount ? Number(userRes.rows[0].loyalty_points || 0) : 0;

  const txRes = await db.query(
    `SELECT id, points, reason, booking_id, created_at
       FROM loyalty_transactions
      WHERE user_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 30`,
    [userId]
  );

  return {
    referralCode,
    loyaltyPoints,
    pointValueEgp: POINT_VALUE_EGP,
    referrerBonusPoints: REFERRER_BONUS_POINTS,
    referredBonusPoints: REFERRED_BONUS_POINTS,
    transactions: txRes.rows
  };
}

async function validateReferralCode(db, { code, currentUserId = null, orderAmount = 0 }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) {
    const err = new Error('أدخل كود الدعوة الأول.');
    err.status = 400;
    throw err;
  }

  const found = await db.query(
    'SELECT id, full_name, referral_code FROM users WHERE UPPER(referral_code) = $1 AND is_active = true',
    [cleanCode]
  );
  if (!found.rowCount) {
    const err = new Error('كود الدعوة غير صحيح.');
    err.status = 404;
    throw err;
  }

  const referrer = found.rows[0];
  if (currentUserId && Number(referrer.id) === Number(currentUserId)) {
    const err = new Error('لا يمكنك استخدام كود الدعوة الخاص بك.');
    err.status = 400;
    throw err;
  }

  const amount = Math.max(0, Number(orderAmount) || 0);
  const discountAmount = amount > 0
    ? Math.min(REFERRAL_DISCOUNT_MAX_EGP, Math.round(amount * REFERRAL_DISCOUNT_MAX_RATIO))
    : REFERRAL_DISCOUNT_MAX_EGP;

  return {
    valid: true,
    referrerId: Number(referrer.id),
    referrerName: referrer.full_name,
    code: referrer.referral_code,
    discountAmount
  };
}

async function applyLoyaltyAndReferral(db, {
  userId,
  orderAmount,
  referralCode = '',
  redeemPoints = 0
}) {
  let remainingAmount = Math.max(0, Number(orderAmount) || 0);
  let referralDiscount = 0;
  let referralCodeUsed = '';
  let referrerId = null;

  const cleanRef = String(referralCode || '').trim().toUpperCase();
  if (cleanRef) {
    const check = await validateReferralCode(db, {
      code: cleanRef,
      currentUserId: userId,
      orderAmount: remainingAmount
    });
    referralDiscount = Math.min(remainingAmount, check.discountAmount);
    remainingAmount = Math.max(0, remainingAmount - referralDiscount);
    referralCodeUsed = check.code;
    referrerId = check.referrerId;
  }

  let pointsUsed = 0;
  let loyaltyDiscount = 0;
  const requestedPoints = Math.max(0, Math.floor(Number(redeemPoints) || 0));
  if (requestedPoints > 0 && userId && remainingAmount > 0) {
    const uRes = await db.query(
      'SELECT loyalty_points FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    const available = uRes.rowCount ? Number(uRes.rows[0].loyalty_points || 0) : 0;
    if (requestedPoints > available) {
      const err = new Error(`رصيد نقاطك الحالي (${available} نقطة) لا يكفي.`);
      err.status = 400;
      throw err;
    }
    const maxRedeemable = Math.floor(remainingAmount / POINT_VALUE_EGP);
    pointsUsed = Math.min(requestedPoints, maxRedeemable);
    loyaltyDiscount = pointsUsed * POINT_VALUE_EGP;
    remainingAmount = Math.max(0, remainingAmount - loyaltyDiscount);
  }

  return {
    finalAmount: remainingAmount,
    referralCodeUsed,
    referrerId,
    referralDiscount,
    pointsUsed,
    loyaltyDiscount,
    totalLoyaltyDiscount: referralDiscount + loyaltyDiscount
  };
}

async function commitLoyaltyAndReferral(db, {
  userId,
  bookingId,
  referralCodeUsed = '',
  referrerId = null,
  pointsUsed = 0
}) {
  if (pointsUsed > 0 && userId) {
    await db.query(
      'UPDATE users SET loyalty_points = GREATEST(0, loyalty_points - $2) WHERE id = $1',
      [userId, pointsUsed]
    );
    await db.query(
      `INSERT INTO loyalty_transactions (user_id, points, reason, booking_id)
       VALUES ($1, $2, $3, $4)`,
      [userId, -pointsUsed, 'استبدال نقاط ولاء في حجز', bookingId]
    );
  }

  if (referrerId && referralCodeUsed) {
    await db.query(
      'UPDATE users SET loyalty_points = loyalty_points + $2 WHERE id = $1',
      [referrerId, REFERRER_BONUS_POINTS]
    );
    await db.query(
      `INSERT INTO loyalty_transactions (user_id, points, reason, booking_id)
       VALUES ($1, $2, $3, $4)`,
      [referrerId, REFERRER_BONUS_POINTS, `مكافأة دعوة صديق (${referralCodeUsed})`, bookingId]
    );

    if (userId) {
      await db.query(
        `UPDATE users
            SET loyalty_points = loyalty_points + $2,
                referred_by = COALESCE(referred_by, $3)
          WHERE id = $1`,
        [userId, REFERRED_BONUS_POINTS, referrerId]
      );
      await db.query(
        `INSERT INTO loyalty_transactions (user_id, points, reason, booking_id)
         VALUES ($1, $2, $3, $4)`,
        [userId, REFERRED_BONUS_POINTS, `مكافأة استخدام كود دعوة (${referralCodeUsed})`, bookingId]
      );
    }
  }
}

module.exports = {
  POINT_VALUE_EGP,
  REFERRER_BONUS_POINTS,
  REFERRED_BONUS_POINTS,
  ensureUserReferralCode,
  getLoyaltyProfile,
  validateReferralCode,
  applyLoyaltyAndReferral,
  commitLoyaltyAndReferral
};
