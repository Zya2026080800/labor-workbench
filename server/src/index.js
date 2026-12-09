'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const db = require('./db');
const { auth } = require('./middleware/auth');
const { health, demo } = require('./routes/health');
const ocrRoutes = require('./routes/ocr');

const CLIENT_DIR = path.join(config.ROOT, 'client');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function serveClient(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(CLIENT_DIR, rel);
  if (!file.startsWith(CLIENT_DIR + path.sep) && file !== path.join(CLIENT_DIR, 'index.html')) {
    res.writeHead(403); return res.end('FORBIDDEN');
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); return res.end('NOT_FOUND');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const result = db.migrate();
console.log(`[db] ${config.DB_PATH} -> ${result.reason}`);
if (result.acceptanceLog && result.acceptanceLog.length) {
  console.log(`[db] acceptance_fix: ${result.acceptanceLog.join('; ')}`);
}
console.log(`[db] tables=${db.count('table')} views=${db.count('view')}`);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if ((url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/app.js') && req.method === 'GET') {
    return serveClient(req, res, url.pathname);
  }
  if (url.pathname === '/health' && req.method === 'GET') return health(req, res);

  // B2 识别底座（需鉴权）
  if (url.pathname === '/api/ocr/status' && req.method === 'GET') {
    return auth(req, res, () => ocrRoutes.engineStatus(req, res));
  }
  if (url.pathname === '/api/ocr/upload' && req.method === 'POST') {
    return auth(req, res, () => ocrRoutes.upload(req, res));
  }
  const cand = /^\/api\/ocr\/candidate\/(\d+)$/.exec(url.pathname);
  if (cand && req.method === 'GET') {
    return auth(req, res, () => ocrRoutes.candidate(req, res, cand[1]));
  }
  if (url.pathname === '/api/ocr/correct' && req.method === 'POST') {
    return auth(req, res, () => ocrRoutes.correct(req, res));
  }

  if (url.pathname === '/api/demo') {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: 'METHOD_NOT_ALLOWED', code: 405 }));
    }
    return auth(req, res, () => demo(req, res));
  }
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'NOT_FOUND', code: 404 }));
});

server.listen(config.PORT, () => {
  console.log(`[server] listening on http://127.0.0.1:${config.PORT}`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
