'use strict';
const config = require('../config');
const db = require('../db');

function deny(res, reason, detail) {
  db.audit({
    user: 'ANONYMOUS',
    action: 'API_ACCESS',
    entity: 'API',
    permission_check: 'AUTH_TOKEN',
    denied_type: reason,
    status: 'DENIED',
    reason: detail || null
  });
  // 不泄露缺少哪个权限点（B1 鉴权骨架口径）
  res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'FORBIDDEN', code: 403 }));
}

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return deny(res, 'NO_TOKEN', 'missing Authorization bearer token');
  const token = match[1].trim();
  if (!config.DEV_TOKENS.includes(token)) return deny(res, 'INVALID_TOKEN', 'token not recognized');
  // B2-P1-3 修复：dev token 绑定确认人身份，使 correction_log.confirmer / audit_log.user 可追溯
  // B5 接入真实 sys_user 后替换为数据库用户，接口侧无需改动
  req.user = { id: config.DEV_TOKEN_USER.id, name: config.DEV_TOKEN_USER.name, token };
  return next();
}

module.exports = { auth, deny };
