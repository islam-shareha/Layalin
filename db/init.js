'use strict';

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { getPgConfig, getPool } = require('./pool');
const { hashPassword } = require('../services/auth');

const SEED_EVENTS = [
  {
    title: 'باقة الزفاف',
    category: 'زفاف',
    venue_name: ' قاعة جراند ستار -اسيوط',
    capacity: 350,
    chairs_count: 350,
    event_date: '2026-12-20',
    time_slot: 'ليلية (8:00 م - 1:00 ص)',
    price: 32000,
    description: 'تشمل 350 كرسي شيفاري ذهبي وطاولات دائرية + ساوند سيستم Line Array احترافي مع DJ + إضاءة مسرحية وكوشة زفاف وتنسيق زهور.',
    image_url: '/photos/Screenshot 2026-12-03 182447.png'
  },
  {
    title: 'باقة الخطوبة JBL',
    category: 'خطوبة',
    venue_name: 'هابي دولفين —اسيوط',
    capacity: 150,
    chairs_count: 150,
    event_date: '2026-12-25',
    time_slot: 'مسائية (5:00 م - 10:00 م)',
    price: 16500,
    description: 'تشمل 150 كرسي أبيض مبطن + ساوند سيستم JBL مزدوج وميكروفونات لاسلكية + ممر استقبال مزين بالورد وإضاءة حدائق دافئة.',
    image_url: '/photos/Screenshot 2026-12-03 182709.png'
  },
  {
    title: 'باقة التخرج والحفلات (مسرح + ساوند سيستم + كراسي)',
    category: 'تخرج',
    venue_name: 'قاعة جراند ستار -اسيوط',
    capacity: 250,
    chairs_count: 250,
    event_date: '2026-12-28',
    time_slot: 'مسائية (4:00 م - 9:00 م)',
    price: 19500,
    description: 'تشمل 250 كرسي مسرحي + ساوند سيستم عالي القدرة مع Subwoofers وDJ + شاشة LED عملاقة وإضاءة ليزر ومنصة تصوير.',
    image_url: '/photos/Screenshot 2026-12-03 182858.png'
  },
  {
    title: 'باقة السهرة',
    category: 'vip/عيد الميلاد',
    venue_name: 'aligria cafe-اسيوط',
    capacity: 80,
    chairs_count: 80,
    event_date: '2026-12-30',
    time_slot: 'مسائية (6:00 م - 11:30 م)',
    price: 9800,
    description: 'تشمل 80 كرسي ولاونج VIP بإطلالة مباشرة على النيل + ساوند سيستم محيطي مع قائمة تشغيل مخصصة + طاولات ضيافة وإضاءة دافئة.',
    image_url: '/photos/HappyDolphen1.jpg'
  }
];

async function ensureDatabaseExists() {
  const targetDb = process.env.PGDATABASE || 'ليالي';
  const adminClient = new Client(getPgConfig('postgres'));
  await adminClient.connect();
  try {
    const check = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [targetDb]);
    if (check.rowCount === 0) {
      const safeIdent = `"${targetDb.replace(/"/g, '""')}"`;
      try {
        await adminClient.query(`CREATE DATABASE ${safeIdent} WITH ENCODING 'UTF8'`);
      } catch (err) {
        // Another process created it between the check and the CREATE. Postgres
        // reports that as 42P04 (duplicate_database) or as the unique violation
        // on pg_database_datname_index, depending on which check loses the race.
        const lostRace = err.code === '42P04'
          || (err.code === '23505' && String(err.message || '').includes('pg_database_datname_index'));
        if (!lostRace) throw err;
      }
    }
  } finally {
    await adminClient.end();
  }
}

async function seedDefaults(pool) {
  const managerUser = process.env.MANAGER_USERNAME || 'Shady';
  const managerPass = process.env.MANAGER_PASSWORD || '12345678';
  const managerName = process.env.MANAGER_NAME || 'مدير قاعات ليالي';

  const staffUser = process.env.STAFF_USERNAME || 'Alexander';
  const staffPass = process.env.STAFF_PASSWORD || '12345678';
  const staffName = process.env.STAFF_NAME || 'موظف تنظيم ليالي';

  const accounts = [
    { legacyUsername: 'layali_manager', username: managerUser, password: managerPass, fullName: managerName, role: 'manager' },
    { legacyUsername: 'layali_staff', username: staffUser, password: staffPass, fullName: staffName, role: 'staff' }
  ];

  for (const acc of accounts) {
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1)',
      [acc.username]
    );
    if (existing.rowCount > 0) {
      // The name belongs to the account holder: it is seeded once, then only the
      // manager's own rename may change it. Rewriting it on every boot is what
      // made a renamed account fall back to the .env name after a restart.
      await pool.query(
        'UPDATE users SET username = $1, password_hash = $2, role = $3 WHERE id = $4',
        [acc.username, hashPassword(acc.password), acc.role, existing.rows[0].id]
      );
    } else {
      const legacy = await pool.query(
        'SELECT id FROM users WHERE LOWER(username) = LOWER($1)',
        [acc.legacyUsername]
      );
      if (legacy.rowCount > 0) {
        await pool.query(
          'UPDATE users SET username = $1, password_hash = $2, full_name = $3, role = $4 WHERE id = $5',
          [acc.username, hashPassword(acc.password), acc.fullName, acc.role, legacy.rows[0].id]
        );
      } else {
        await pool.query(
          'INSERT INTO users (username, password_hash, full_name, role) VALUES ($1, $2, $3, $4)',
          [acc.username, hashPassword(acc.password), acc.fullName, acc.role]
        );
      }
    }
  }

  const existingEvents = await pool.query('SELECT id FROM events ORDER BY id ASC');
  if (existingEvents.rowCount === 0) {
    for (let i = 0; i < SEED_EVENTS.length; i += 1) {
      const ev = SEED_EVENTS[i];
      await pool.query(
        `INSERT INTO events (title, category, venue_name, capacity, chairs_count, photography_price, event_date, time_slot, price, description, image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          ev.title,
          ev.category,
          ev.venue_name,
          ev.capacity,
          ev.chairs_count || 0,
          2000,
          ev.event_date,
          ev.time_slot,
          ev.price,
          ev.description,
          ev.image_url
        ]
      );
    }
  }

  const existingCrm = await pool.query('SELECT id FROM crm_tasks LIMIT 1');
  if (existingCrm.rowCount === 0) {
    const mgrRow = (await pool.query("SELECT id FROM users WHERE role = 'manager' ORDER BY id ASC LIMIT 1")).rows[0];
    const staffRow = (await pool.query("SELECT id FROM users WHERE role = 'staff' ORDER BY id ASC LIMIT 1")).rows[0];
    if (mgrRow && staffRow) {
      const sampleTasks = [
        {
          code: 'CRM-1001',
          name: 'E& Egypt — إدارة الفعاليات',
          phone: '01277753420',
          area: 'Asyut',
          workplace: 'Royal Gate Conference Hall',
          category: 'Conferences',
          lastComment: 'تم إرسال عرض سعر القاعة الكبرى + Indoor Hall + Coffee Break لـ 15 فرد لمدة يومين.',
          nextMove: 'مراجعة العقد وتأكيد دفعة 50% قبل المؤتمر',
          partner1: 'Sound System 1',
          partner2: 'LCD 4K 50"',
          approved: true,
          meetings: 2,
          status: 'in_progress',
          priority: 'high',
          date: '2026-12-10',
          time: '11:00 - 13:00',
          weekSchedule: {
            w1_S1: { time: '11-1', color: 'blue' },
            w1_T: { time: '12-2', color: 'green' },
            w2_M: { time: '11-1', color: 'navy' }
          }
        },
        {
          code: 'CRM-1002',
          name: 'د. محمد صلاح — نقابة الأطباء',
          phone: '01005702272',
          area: 'Asyut',
          workplace: 'Main Garden & Exterior Nile Area',
          category: 'Conferences',
          lastComment: 'مهتم بباقة المؤتمرات 650 ج.م للفرد مع شاشة خارجية 18م².',
          nextMove: 'معاينة الحديقة والاتفاق على قائمة الغداء (Business Meals)',
          partner1: 'Data Show',
          partner2: 'Direct Internet',
          approved: true,
          meetings: 1,
          status: 'pending',
          priority: 'urgent',
          date: '2026-12-12',
          time: '16:00 - 18:00',
          weekSchedule: {
            w1_W: { time: '4-6', color: 'red' },
            w2_S1: { time: '4-6', color: 'blue' }
          }
        },
        {
          code: 'CRM-1003',
          name: 'شركة النيل للتطوير',
          phone: '01154543373',
          area: 'Asyut',
          workplace: 'Alegria Cafe & Lounge',
          category: 'Cafes',
          lastComment: 'اجتماع أولي لترتيب حفل إطلاق منتج في الكافيه.',
          nextMove: 'عرض باقات Coffee Break 2 والساوند سيستم المحيطي',
          partner1: 'Alegria VIP',
          partner2: 'Coffee Break 2',
          approved: false,
          meetings: 1,
          status: 'pending',
          priority: 'normal',
          date: '2026-12-15',
          time: '19:00 - 21:00',
          weekSchedule: {
            w2_T: { time: '7-9', color: 'blue' },
            w3_S1: { time: '7-9', color: 'navy' }
          }
        }
      ];

      for (const t of sampleTasks) {
        await pool.query(
          `INSERT INTO crm_tasks (
             customer_code, customer_name, contact_number, area, workplace, category,
             last_comment, next_move, partner_1, partner_2,
             assigned_staff_id, created_by, approved_by_management, meetings_count,
             status, priority, scheduled_date, scheduled_time, week_schedule
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb)`,
          [
            t.code, t.name, t.phone, t.area, t.workplace, t.category,
            t.lastComment, t.nextMove, t.partner1, t.partner2,
            staffRow.id, mgrRow.id, t.approved, t.meetings,
            t.status, t.priority, t.date, t.time, JSON.stringify(t.weekSchedule)
          ]
        );
      }
    }
  }
}

// Every process that boots the app runs the schema DDL. Two of them at once
// (two app instances, or Node's test runner loading two files in parallel) take
// conflicting locks and one dies with a deadlock. One cluster-wide advisory
// lock makes the second process wait for the first instead.
const INIT_LOCK_KEY = 872014001;

async function withInitLock(work) {
  // The lock is held on the maintenance connection, because the application
  // database may not exist yet when initialisation starts.
  const client = new Client(getPgConfig('postgres'));
  await client.connect();
  let locked = false;
  try {
    // The pool caps statements at 15s; a lock wait must be allowed to outlast that.
    await client.query('SET statement_timeout = 120000');
    await client.query('SELECT pg_advisory_lock($1)', [INIT_LOCK_KEY]);
    locked = true;
    return await work();
  } finally {
    if (locked) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [INIT_LOCK_KEY]);
      } catch (_err) {
        // The connection is going away, which releases the lock anyway.
      }
    }
    try {
      await client.end();
    } catch (_err) {
      // Already closed.
    }
  }
}

async function initializeDatabase() {
  // Creating the database and running the schema are one critical section: two
  // processes racing on either one is what produced the 40P01 deadlock.
  return withInitLock(async () => {
    await ensureDatabaseExists();
    return runSchemaAndSeed();
  });
}

async function runSchemaAndSeed() {
  const pool = getPool();
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schemaSql);
  const quoteOrdersMigrationPath = path.join(__dirname, 'migrations', '2026-12-12-rg-quote-orders.sql');
  await pool.query(fs.readFileSync(quoteOrdersMigrationPath, 'utf8'));
  const businessFeaturesMigrationPath = path.join(__dirname, 'migrations', '2026-12-13-business-features.sql');
  await pool.query(fs.readFileSync(businessFeaturesMigrationPath, 'utf8'));
  const auditLogsMigrationPath = path.join(__dirname, 'migrations', '2026-12-13-audit-logs.sql');
  await pool.query(fs.readFileSync(auditLogsMigrationPath, 'utf8'));
  const perfIndexesMigrationPath = path.join(__dirname, 'migrations', '2026-12-13-performance-indexes.sql');
  await pool.query(fs.readFileSync(perfIndexesMigrationPath, 'utf8'));
  const advancedFeaturesMigrationPath = path.join(__dirname, 'migrations', '2026-12-14-advanced-features.sql');
  await pool.query(fs.readFileSync(advancedFeaturesMigrationPath, 'utf8'));
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT ''");
  await pool.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx ON users (LOWER(email)) WHERE email IS NOT NULL AND email <> ''"
  );
  await pool.query(`CREATE TABLE IF NOT EXISTS password_reset_tokens (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, code_hash text NOT NULL, expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0), created_at timestamptz NOT NULL DEFAULT now(), used_at timestamptz)`);
  await pool.query('CREATE INDEX IF NOT EXISTS password_reset_tokens_user_latest_idx ON password_reset_tokens (user_id, created_at DESC, id DESC)');
  await pool.query(`CREATE TABLE IF NOT EXISTS password_reset_rate_limits (bucket_hash text PRIMARY KEY, window_started_at timestamptz NOT NULL DEFAULT now(), request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0))`);
  await pool.query("ALTER TABLE events ADD COLUMN IF NOT EXISTS image_url text NOT NULL DEFAULT ''");
  await pool.query('ALTER TABLE events ADD COLUMN IF NOT EXISTS chairs_count integer NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE events ADD COLUMN IF NOT EXISTS photography_price numeric(10, 2) NOT NULL DEFAULT 2000');
  await pool.query('ALTER TABLE bookings ALTER COLUMN event_id DROP NOT NULL');
  await pool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS booking_type text NOT NULL DEFAULT 'package'");
  await pool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS custom_venue text NOT NULL DEFAULT ''");
  await pool.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS wants_chairs boolean NOT NULL DEFAULT false');
  await pool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS chair_style text NOT NULL DEFAULT ''");
  await pool.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS chairs_count integer NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS wants_sound_system boolean NOT NULL DEFAULT false');
  await pool.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS sound_system_count integer NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS wants_photography boolean NOT NULL DEFAULT false');
  await pool.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS photography_price numeric(10, 2) NOT NULL DEFAULT 0');
  await pool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS client_name text NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS client_phone text NOT NULL DEFAULT ''");
  await pool.query('CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at)');
  await pool.query('CREATE INDEX IF NOT EXISTS events_active_id_idx ON events (id ASC) WHERE is_active = true');
  await pool.query('CREATE INDEX IF NOT EXISTS bookings_user_cursor_idx ON bookings (user_id, created_at DESC, id DESC)');
  await pool.query('CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON bookings (status, created_at DESC, id DESC)');
  await pool.query("CREATE INDEX IF NOT EXISTS bookings_decided_cursor_idx ON bookings ((COALESCE(decided_at, '1970-01-01T00:00:00Z'::timestamptz)) DESC, id DESC)");
  await pool.query('CREATE INDEX IF NOT EXISTS guest_passes_booking_id_desc_idx ON guest_passes (booking_id, id DESC)');
  await pool.query('CREATE INDEX IF NOT EXISTS notifications_user_cursor_idx ON notifications (user_id, created_at DESC, id DESC)');
  await pool.query(`CREATE TABLE IF NOT EXISTS rg_published_packages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    package_id INT NOT NULL UNIQUE REFERENCES rg_packages(id) ON DELETE CASCADE,
    event_id BIGINT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query("CREATE INDEX IF NOT EXISTS crm_tasks_cursor_idx ON crm_tasks ((COALESCE(scheduled_date, DATE '9999-12-31')) ASC, id DESC)");
  await pool.query(`
    INSERT INTO saved_email_contacts (email, contact_name, last_sent_at)
    SELECT DISTINCT ON (LOWER(recipient_email))
      LOWER(TRIM(recipient_email)),
      COALESCE(NULLIF(TRIM(recipient_name), ''), ''),
      created_at
    FROM sent_emails
    WHERE recipient_email IS NOT NULL AND TRIM(recipient_email) <> ''
    ORDER BY LOWER(recipient_email), created_at DESC
    ON CONFLICT (email) DO NOTHING
  `);
  await seedDefaults(pool);
}

if (require.main === module) {
  initializeDatabase()
    .then(() => {
      console.log('Database initialized successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Database initialization failed:', err && (err.code || 'unexpected error'));
      process.exit(1);
    });
}

module.exports = {
  initializeDatabase,
  ensureDatabaseExists,
  seedDefaults,
  withInitLock,
  INIT_LOCK_KEY
};
