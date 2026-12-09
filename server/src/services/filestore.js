'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const db = require('../db');

const STORE = path.join(config.ROOT, 'data', 'filestore');
fs.mkdirSync(STORE, { recursive: true });

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function storedPath(hash, ext) {
  return path.join(STORE, hash.slice(0, 2), `${hash}${ext || ''}`);
}

// 内容寻址上传：同哈希命中直接去重返回既有记录（doc_file 表唯一键 = file_hash_sha256）
function put(buffer, originalName, meta = {}) {
  const hash = sha256(buffer);
  const ext = path.extname(originalName || '');
  const target = storedPath(hash, ext);
  const existing = db.db.prepare('SELECT * FROM doc_file WHERE file_hash_sha256=?').get(hash);
  if (existing) {
    if (!fs.existsSync(target)) fs.writeFileSync(target, buffer);
    return { dedup: true, file: existing };
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (!fs.existsSync(target)) fs.writeFileSync(target, buffer);
  const info = db.db.prepare(`INSERT INTO doc_file
    (file_hash_sha256, original_name, stored_path, page_count, doc_type, size_bytes, mime_type, status, data_source, import_batch_id)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(hash, originalName || hash, path.relative(config.ROOT, target), meta.page_count || 1,
      meta.doc_type || null, buffer.length, meta.mime_type || null, 'ACTIVE',
      meta.data_source || 'REAL_SCAN', meta.import_batch_id || null);
  return { dedup: false, file: db.db.prepare('SELECT * FROM doc_file WHERE id=?').get(Number(info.lastInsertRowid)) };
}

function getByHash(hash) { return db.db.prepare('SELECT * FROM doc_file WHERE file_hash_sha256=?').get(hash); }
function read(file) {
  const p = path.isAbsolute(file.stored_path) ? file.stored_path : path.join(config.ROOT, file.stored_path);
  return fs.readFileSync(p);
}
function exists(hash) { return !!getByHash(hash); }

module.exports = { put, getByHash, read, exists, sha256, STORE };
