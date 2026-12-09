'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../server/src/config');

fs.mkdirSync(config.BACKUP_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.join(config.BACKUP_DIR, `workbench-${stamp}.db`);
if (fs.existsSync(target)) { console.error('BACKUP_EXISTS=' + target); process.exit(1); }

const src = new DatabaseSync(config.DB_PATH);
src.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
src.close();

const bak = new DatabaseSync(target, { readOnly: true });
const srcRO = new DatabaseSync(config.DB_PATH, { readOnly: true });
const stat = (d) => ({
  tables: d.prepare("SELECT count(*) c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().c,
  views: d.prepare("SELECT count(*) c FROM sqlite_master WHERE type='view'").get().c,
  journal: d.prepare('PRAGMA journal_mode').get().journal_mode,
  names: d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name)
});
const a = stat(srcRO);
const b = stat(bak);
// VACUUM INTO 产出的备份文件 journal_mode=delete 属 SQLite 正常行为，不作为失败判据。
// 以「表名集合 + 逐表行数」一致作为可恢复性校验依据。
let rowsChecked = 0;
let mismatch = [];
for (const name of a.names) {
  const ca = srcRO.prepare(`SELECT count(*) c FROM "${name}"`).get().c;
  const cb = bak.prepare(`SELECT count(*) c FROM "${name}"`).get().c;
  rowsChecked++;
  if (ca !== cb) mismatch.push(`${name}:${ca}/${cb}`);
}
bak.close(); srcRO.close();
const ok = a.tables === 75 && b.tables === a.tables && b.views === a.views &&
  a.names.join(',') === b.names.join(',') && mismatch.length === 0;
console.log(`BACKUP=${target}`);
console.log(`SIZE=${fs.statSync(target).size}`);
console.log(`SOURCE tables=${a.tables} views=${a.views} journal=${a.journal}`);
console.log(`BACKUP tables=${b.tables} views=${b.views} journal=${b.journal}`);
console.log(`ROW_CHECK tables=${rowsChecked} mismatch=${mismatch.length ? mismatch.join(',') : 'none'}`);
console.log(ok ? 'RESTORE_CHECK=PASS' : 'RESTORE_CHECK=FAIL');
process.exit(ok ? 0 : 1);
