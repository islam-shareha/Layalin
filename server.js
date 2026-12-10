'use strict';

require('dotenv').config();

const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { initializeDatabase } = require('./db/init');
const { attachUser } = require('./middleware/auth');
const apiRouter = require('./routes/api');
const crmHubRouter = require('./routes/crm-hub');
const customerAdminRouter = require('./routes/customer-admin');

function createApp() {
  const app = express();

  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());

  // Expose local jsQR bundle cleanly for browser camera scanning without CDN
  app.get('/vendor/jsQR.js', (_req, res) => {
    res.sendFile(path.join(__dirname, 'node_modules', 'jsqr', 'dist', 'jsQR.js'));
  });

  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/photos', express.static(path.join(__dirname, 'photos')));

  // Clean page routes for each role
  app.get('/', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
  app.get('/staff', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'staff.html'));
  });
  app.get('/manager', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'manager.html'));
  });

  app.use('/api', attachUser, crmHubRouter);
  app.use('/api', attachUser, customerAdminRouter);
  app.use('/api', attachUser, apiRouter);

  app.use((err, _req, res, _next) => {
    if (err && err.status && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('[Server Error]', err);
    return res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم.' });
  });

  return app;
}

function printServerBanner(port, dbName, dbReady, dbError) {
  console.log('\n========================================================');
  console.log('  Layali Party Booking System (Node.js + PostgreSQL)');
  console.log('========================================================');
  console.log(`  Home Page (Events & Booking):  http://localhost:${port}/`);
  console.log(`  Staff Portal (QR & PDF):       http://localhost:${port}/staff`);
  console.log(`  Manager Portal (Approvals):    http://localhost:${port}/manager`);
  console.log(`  PostgreSQL Database:           "${dbName}"`);
  if (dbReady) {
    console.log('  Database Status:               CONNECTED & READY');
  } else {
    console.log('  Database Status:               NOT CONNECTED');
    console.log(`  DB Error:                      ${dbError}`);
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
  const dbName = process.env.PGDATABASE || 'ليالي';
  let dbReady = false;
  let dbError = '';

  try {
    await initializeDatabase();
    dbReady = true;
  } catch (err) {
    dbError = err.message;
  }

  const app = createApp();
  const { server, port } = await listenWithFallback(app, requestedPort);
  printServerBanner(port, dbName, dbReady, dbError);
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createApp,
  startServer
};
