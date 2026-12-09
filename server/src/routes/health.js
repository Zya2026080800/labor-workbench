'use strict';
const db = require('../db');
const config = require('../config');

function health(req, res) {
  const body = {
    status: 'ok',
    service: 'labor-workbench',
    batch: 'B1',
    tables: db.count('table'),
    views: db.count('view'),
    journal_mode: db.db.prepare('PRAGMA journal_mode').get().journal_mode,
    foreign_keys: db.db.prepare('PRAGMA foreign_keys').get().foreign_keys,
    wage_module_enabled: config.MODULES.wage_special_account.enabled,
    time: new Date().toISOString()
  };
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function demo(req, res) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: true, user: req.user.name }));
}

module.exports = { health, demo };
