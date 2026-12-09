'use strict';
const db = require('../db');
const filestore = require('../services/filestore');
const ocrEngine = require('../services/ocr');
const pipeline = require('../services/pipeline');

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('BODY_TOO_LARGE')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function upload(req, res) {
  try {
    const buf = await readBody(req);
    if (!buf.length) return json(res, 400, { error: 'EMPTY_BODY' });
    const url = new URL(req.url, 'http://x');
    const name = url.searchParams.get('name') || 'upload.bin';
    const docType = url.searchParams.get('doc_type') || null;
    const mock = url.searchParams.get('mock') === '1';
    const opts = { docType };
    if (mock) {
      // 骨架自测：明确标注 MOCK，非真实 OCR 结果
      opts.mockItems = JSON.parse(decodeURIComponent(url.searchParams.get('items') || '[]'));
      opts.dataSource = 'SIMULATED';
    }
    const result = await pipeline.run(buf, name, opts);
    json(res, result.status === 'ERROR' ? 503 : 200, result);
  } catch (e) { json(res, 500, { error: e.code || e.message, message: e.message }); }
}

function candidate(req, res, id) {
  const c = pipeline.candidateJSON(Number(id));
  if (!c) return json(res, 404, { error: 'NOT_FOUND' });
  json(res, 200, c);
}

function correct(req, res) {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    try {
      const p = JSON.parse(body || '{}');
      if (!p.staging_id || !p.field || p.after_value == null) return json(res, 400, { error: 'MISSING_PARAMS' });
      // B2-P1-3 修复：确认人取自已鉴权会话，不接受客户端自报（防伪造留痕）
      const user = req.user || { id: null, name: 'ANONYMOUS' };
      const rows = pipeline.correct(Number(p.staging_id), p.field, p.before_value ?? '', p.after_value, user, p.reason);
      json(res, 200, { ok: true, corrections: rows });
    } catch (e) { json(res, 500, { error: e.message }); }
  });
}

function status(req, res) {
  json(res, 200, { engine_url: ocrEngine.ENGINE_URL, healthy: ocrEngine._healthy === true });
}

async function engineStatus(req, res) {
  json(res, 200, { engine_url: ocrEngine.ENGINE_URL, healthy: await ocrEngine.healthy() });
}

module.exports = { upload, candidate, correct, engineStatus };
