'use strict';
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT || 3000),
  DB_PATH: process.env.DB_PATH || path.join(ROOT, 'data', 'workbench.db'),
  MIGRATION_PATH: path.join(ROOT, 'server', 'db', 'migrations', '001_init.sql'),
  BACKUP_DIR: process.env.BACKUP_DIR || path.join(ROOT, 'data', 'backup'),
  // B1 骨架令牌：B5 接入 sys_user / sys_role 真实鉴权后替换
  DEV_TOKENS: (process.env.DEV_TOKENS || 'b1-dev-token').split(',').filter(Boolean),
  // B2-P1-3 修复：开发令牌绑定的确认人（B5 前给纠错留痕一个可追溯身份）
  // id 为 null：B1 空库无 sys_user 行，避免写入不存在的用户外键；名称仍可追溯。B5 接真实用户后由会话提供 id。
  DEV_TOKEN_USER: { id: null, name: process.env.DEV_TOKEN_USER || 'dev-operator' },
  // B2-P1-2 修复：置信度阈值唯一常量出处；运行时优先从 validation_rule/review_rule 表读取
  DEFAULT_CONF_THRESHOLD: Number(process.env.DEFAULT_CONF_THRESHOLD || 0.85),
  MODULES: {
    wage_special_account: { enabled: process.env.WAGE_MODULE !== 'false' }
  }
};
