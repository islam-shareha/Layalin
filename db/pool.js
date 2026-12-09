'use strict';

const { Pool } = require('pg');

function getPgConfig(databaseOverride) {
  return {
    host: process.env.PGHOST || '127.0.0.1',
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || '',
    database: databaseOverride || process.env.PGDATABASE || 'ليالي',
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    query_timeout: 15000
  };
}

let sharedPool = null;

function getPool() {
  if (!sharedPool) {
    sharedPool = new Pool(getPgConfig());
  }
  return sharedPool;
}

async function closePool() {
  if (sharedPool) {
    await sharedPool.end();
    sharedPool = null;
  }
}

module.exports = {
  getPgConfig,
  getPool,
  closePool
};
