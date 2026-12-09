'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');
const migrateAcceptance = require('../../db/migrate_acceptance');

let db = null;

function open() {
  if (db) return db;
  fs.mkdirSync(path.dirname(config.DB_PATH), { recursive: true });
  db = new DatabaseSync(config.DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

function initialized() {
  const row = db.prepare(
    "SELECT count(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
  ).get();
  return row.c > 0;
}

function migrate(force = false) {
  open();
  let base = 'already_initialized';
  if (!initialized() || force) {
    const sql = fs.readFileSync(config.MIGRATION_PATH, 'utf8');
    db.exec(sql);
    base = 'applied_001_init';
  }
  // 既有库不会重新执行 001；这里始终做一次幂等验收整改增量迁移。
  const acceptanceLog = migrateAcceptance.apply(db);
  const acceptance = acceptanceLog.length ? 'applied_acceptance_fix' : 'already_current';
  return {
    applied: base === 'applied_001_init' || acceptanceLog.length > 0,
    base,
    acceptance,
    acceptanceLog,
    reason: base === 'applied_001_init' ? 'applied_001_init' : acceptance
  };
}

function count(kind) {
  const clause = kind === 'table'
    ? "type='table' AND name NOT LIKE 'sqlite_%'"
    : "type='view'";
  return db.prepare(`SELECT count(*) AS c FROM sqlite_master WHERE ${clause}`).get().c;
}

function audit(entry) {
  db.prepare(`INSERT INTO audit_log
    (user_id, user, action, entity, entity_id, permission_check, denied_type, status, ts, ip, reason)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(
      entry.user_id ?? null,
      entry.user ?? 'ANONYMOUS',
      entry.action ?? 'UNKNOWN',
      entry.entity ?? null,
      entry.entity_id ?? null,
      entry.permission_check ?? null,
      entry.denied_type ?? null,
      entry.status ?? 'OK',
      entry.ts ?? new Date().toISOString(),
      entry.ip ?? null,
      entry.reason ?? null
    );
}

function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function close() { if (db) { db.close(); db = null; } }

module.exports = { open, migrate, initialized, count, audit, transaction, close, get db() { return db; } };
