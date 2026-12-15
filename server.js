'use strict';

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const crypto = require('node:crypto');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const logger = require('./services/logger');
const { initializeDatabase } = require('./db/init');
const { getPool } = require('./db/pool');
const { attachUser } = require('./middleware/auth');
const apiRouter = require('./routes/api');
const crmHubRouter = require('./routes/crm-hub');
const customerAdminRouter = require('./routes/customer-admin');
const partyOffersRouter = require('./routes/party-offers');
const royalGateRouter = require('./routes/royal-gate');
const eventEquipmentRouter = require('./routes/event-equipment');
const dashboardRouter = require('./routes/dashboard');
const galleryRouter = require('./routes/gallery');
const venuesRouter = require('./routes/venues');
const promosReviewsRouter = require('./routes/promos-reviews');
const ticketsRouter = require('./routes/tickets');
const ticketWebhooksRouter = require('./routes/ticket-webhooks');

function buildFingerprint() {
  const root = path.join(__dirname, 'public');
  const hash = crypto.createHash('sha256');
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const relative = path.relative(root, full).split(path.sep).join('/');
        hash.update(relative).update('\0').update(fs.readFileSync(full)).update('\0');
      }
    }
  }
  visit(root);
  return hash.digest('hex').slice(0, 16);
}

function createApp() {
  const app = express();
  const deploymentVersion = buildFingerprint();

  app.use((req, res, next) => {
    const requestId = String(req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
    req.id = requestId;
    req.log = logger.child({ requestId, method: req.method, path: req.path });
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
        connectSrc: ["'self'", 'https://res.cloudinary.com'],
        workerSrc: ["'self'", 'blob:'],
        frameSrc: ["'self'", 'https://accept.paymob.com'],
        upgradeInsecureRequests: null
      }
    }
  }));


  // The raw body is kept for the payment webhooks: a gateway signs the bytes it
  // sent, and re-serialising the parsed JSON would change them.
  app.use(express.json({
    limit: '10mb',
    verify: (req, _res, buf) => { req.rawBody = buf; }
  }));
  app.use(cookieParser());

  // Expose local jsQR bundle cleanly for browser camera scanning without CDN
  app.get('/vendor/jsQR.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'jsqr', 'dist', 'jsQR.js'));
  });

  // The vendored Three.js bundle for the hero robot. It is only imported after
  // the page has painted, and it is sent gzipped (166 KB instead of 670 KB) and
  // cached for good, because the file name only changes when the bundle does.
  const threePlain = path.join(__dirname, 'public', 'vendor', 'three.module.min.js');
  const threeGzip = path.join(__dirname, 'public', 'vendor', 'three.module.min.js.gz');
  app.get('/vendor/three.module.min.js', (req, res, next) => {
    if (!fs.existsSync(threePlain)) return next();
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.type('application/javascript');
    const acceptsGzip = /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
    if (acceptsGzip && fs.existsSync(threeGzip)) {
      res.set('Content-Encoding', 'gzip');
      res.set('Vary', 'Accept-Encoding');
      return res.sendFile(threeGzip);
    }
    return res.sendFile(threePlain);
  });

  // The customer site asks for an account before anything is shown: the root and
  // the customer page send a signed-out visitor to /login and remember where they
  // were heading. The login page itself always stays reachable, and a visitor who
  // is already signed in is sent on instead of seeing the form again.
  const HOME_BY_ROLE = { manager: '/manager', staff: '/staff' };

  function safeNext(raw) {
    const value = String(raw || '');
    if (!value.startsWith('/') || value.startsWith('//')) return '';
    if (value === '/login' || value.startsWith('/login?')) return '';
    return value;
  }

  function requirePageAuth(req, res, next) {
    return attachUser(req, res, () => {
      if (req.user) return next();
      const target = safeNext(req.originalUrl || req.url || '/');
      const suffix = target ? `?next=${encodeURIComponent(target)}` : '';
      return res.redirect(302, `/login${suffix}`);
    });
  }

  function loginPage(req, res, next) {
    return attachUser(req, res, () => {
      if (!req.user) return next();
      // Signed in already: finish the trip they were on before the login page.
      const target = safeNext(req.query && req.query.next);
      return res.redirect(302, target || HOME_BY_ROLE[req.user.role] || '/');
    });
  }

  app.get('/', requirePageAuth, (_req, res) => {
    res.set('Cache-Control', 'no-store, private');
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
  app.get('/index.html', requirePageAuth, (_req, res) => {
    res.set('Cache-Control', 'no-store, private');
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
  app.get('/login', loginPage, (_req, res) => {
    res.set('Cache-Control', 'no-store, private');
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
  });

  app.get('/health', async (_req, res) => {
    try {
      await getPool().query('SELECT 1');
      return res.json({ ok: true });
    } catch (_err) {
      return res.status(503).json({ ok: false });
    }
  });

  app.get('/build-version', (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json({ version: deploymentVersion });
  });

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store, private');
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.path.startsWith('/webhooks')) {
      const origin = String(req.headers.origin || '').trim();
      const referer = String(req.headers.referer || '').trim();
      const expectedHost = String(req.get('host') || '').toLowerCase();
      const sourceUrl = origin || referer;
      if (sourceUrl && expectedHost) {
        try {
          const parsed = new URL(sourceUrl);
          if (parsed.host.toLowerCase() !== expectedHost) {
            return res.status(403).json({ error: 'طلب مرفوض لحماية CSRF.' });
          }
        } catch (_err) {
          return res.status(403).json({ error: 'طلب مرفوض لحماية CSRF.' });
        }
      }
    }
    return next();
  });

  function portalPage(allowedRoles, fileName) {
    return (req, res) => {
      return attachUser(req, res, () => {
        if (req.user && !allowedRoles.includes(req.user.role)) {
          return res.redirect(302, HOME_BY_ROLE[req.user.role] || '/');
        }
        res.set('Cache-Control', 'no-store, private');
        return res.sendFile(path.join(__dirname, 'public', fileName));
      });
    };
  }

  app.get('/staff', portalPage(['staff', 'manager'], 'staff.html'));
  app.get('/staff.html', portalPage(['staff', 'manager'], 'staff.html'));
  app.get('/manager', portalPage(['manager'], 'manager.html'));
  app.get('/manager.html', portalPage(['manager'], 'manager.html'));

  app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders(res, filePath) {
      if (/(?:^|[\\/])(?:index|login|manager|staff)\.html$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-store, private');
      } else if (filePath.endsWith('/manifest.webmanifest') || filePath.endsWith('/service-worker.js') || filePath.endsWith('/js/pwa.js')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
    }
  }));
  app.use('/photos', express.static(path.join(__dirname, 'photos')));

  app.use('/api', attachUser, crmHubRouter);
  app.use('/api', attachUser, customerAdminRouter);
  app.use('/api', attachUser, royalGateRouter);
  app.use('/api', attachUser, partyOffersRouter);
  app.use('/api', attachUser, eventEquipmentRouter);
  app.use('/api', attachUser, dashboardRouter);
  app.use('/api', attachUser, galleryRouter);
  app.use('/api', attachUser, venuesRouter);
  app.use('/api', attachUser, promosReviewsRouter);
  // Provider callbacks: no session, the signature is the authentication.
  app.use('/api', ticketWebhooksRouter);
  app.use('/api', attachUser, ticketsRouter);
  app.use('/api', attachUser, apiRouter);
  // An unknown API path answers as JSON, never as a half-rendered page.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'الصفحة المطلوبة غير موجودة.' });
  });

  app.use((err, req, res, _next) => {
    if (err && err.status && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: err.message });
    }
    (req.log || logger).error({ err }, 'Unexpected server error');
    return res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم.' });
  });

  return app;
}

function printServerBanner(port, dbReady, dbError) {
  console.log('\n========================================================');
  console.log('  Layali Party Booking System (Node.js + PostgreSQL)');
  console.log('========================================================');
  console.log(`  Open the system:               http://localhost:${port}/login`);
  console.log('  PostgreSQL Database:           configured');
  if (dbReady) {
    console.log('  Database Status:               CONNECTED & READY');
  } else {
    console.log('  Database Status:               NOT CONNECTED');
    console.log(`  DB Error:                      ${dbError ? 'See server logs for details.' : 'Unavailable.'}`);
    console.log('  Action Needed:                 Set your Postgres password in .env (PGPASSWORD=...) and restart npm start.');
  }
  console.log('========================================================\n');
}

function listenWithFallback(app, startPort, maxTries = 10) {
  return new Promise((resolve, reject) => {
    let port = startPort;
    let attempts = 0;

    const tryListen = () => {
      const server = app.listen(port, () => resolve({ server, port }));
      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && attempts < maxTries) {
          attempts += 1;
          port += 1;
          tryListen();
        } else {
          reject(err);
        }
      });
    };

    tryListen();
  });
}

async function startServer() {
  const requestedPort = Number(process.env.PORT || 3000);
  let dbReady = false;
  let dbError = '';

  try {
    await initializeDatabase();
    dbReady = true;
    // The booking form's equipment list lives in the database; load its prices
    // into the charge table so a saved item is priced from the first request.
    try {
      await eventEquipmentRouter.loadEquipmentPrices(getPool());
    } catch (priceErr) {
      console.error('equipment price warm-up failed.');
    }
    // Same for the venue list the manager edits: the quote math reads its prices.
    try {
      await apiRouter.loadVenuePrices(getPool());
    } catch (venueErr) {
      console.error('venue price warm-up failed.');
    }
  } catch (err) {
    dbError = err.message;
  }

  const app = createApp();
  const { server, port } = await listenWithFallback(app, requestedPort);
  printServerBanner(port, dbReady, dbError);
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createApp,
  startServer
};
