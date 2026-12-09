'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../server/src/config');

const db = new DatabaseSync(config.DB_PATH, { readOnly: true });
const rows = [];
function check(name, actual, expected, ok) {
  rows.push({ name, actual: String(actual), expected: String(expected), pass: ok });
}
const q = (sql, ...args) => db.prepare(sql).get(...args);
const master = (type) => q(`SELECT count(*) c FROM sqlite_master WHERE type=? AND name NOT LIKE 'sqlite_%'`, type).c;
const tableNames = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
const viewNames = db.prepare("SELECT name FROM sqlite_master WHERE type='view' ORDER BY name").all().map(r => r.name);
const viewsSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='view'").all().map(r => r.sql).join('\n');

check('表数量', master('table'), 75, master('table') === 75);
check('视图数量', master('view'), 4, master('view') === 4);
['v_project_pnl', 'v_target_vs_actual', 'v_cashflow_month', 'v_ar_aging'].forEach(v =>
  check(`视图 ${v} 存在`, viewNames.includes(v), true, viewNames.includes(v))
);
// 验收整改复核新增：视图不仅要存在，还必须能实际执行（旧 v_target_vs_actual 引用不存在的 settlement.period）。
viewNames.forEach(v => {
  let ok = true;
  let evidence = 'SELECT 1 LIMIT 0 OK';
  try { db.prepare(`SELECT 1 FROM "${v}" LIMIT 0`).all(); }
  catch (e) { ok = false; evidence = e.message; }
  check(`视图 ${v} 可执行`, evidence, 'OK', ok);
});

const fkTables = db.prepare("SELECT count(*) c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql LIKE '%REFERENCES%'").get().c;
check('含外键的表数', fkTables, '>=60', fkTables >= 60);
const idxCount = db.prepare("SELECT count(*) c FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'").get().c;
check('显式索引数', idxCount, '>=50', idxCount >= 50);
const fkViolation = q('PRAGMA foreign_key_check');
check('外键完整性', fkViolation ? JSON.stringify(fkViolation) : 'OK', 'OK', !fkViolation);

function columns(t) { return db.prepare(`PRAGMA table_info(${t})`).all().map(r => r.name); }
const rt = columns('review_task');
const rr = columns('review_rule');
check('review_task 双人复核字段', ['entered_by','entered_value','reviewer','reject_reason','review_sla_due_at'].filter(c => rt.includes(c)).length, 5,
  ['entered_by','entered_value','reviewer','reject_reason','review_sla_due_at'].every(c => rt.includes(c)));
check('review_rule 并集字段', ['mask_policy','approve_mode','reviewer_role','sla_hours'].filter(c => rr.includes(c)).length, 4,
  ['mask_policy','approve_mode','reviewer_role','sla_hours'].every(c => rr.includes(c)));
const dl = columns('data_link');
check('data_link 三值对照', ['ocr_value','final_value','corrected'].every(c => dl.includes(c)), true,
  ['ocr_value','final_value','corrected'].every(c => dl.includes(c)));

const costTables = ['labor_attendance','labor_payroll','subcontract_settle','material_purchase','material_issue','machine_cost','expense'];
const missingWbs = costTables.filter(t => !columns(t).includes('wbs_id'));
check('成本表 wbs_id 覆盖', missingWbs.length ? missingWbs.join(',') : '全部具备', 0, missingWbs.length === 0);

const forbidden = ['data_link','review_task','wage_special_account'];
const leaked = forbidden.filter(t => viewsSql.includes(t));
check('核算视图不引用附加表', leaked.length ? leaked.join(',') : '无', '无', leaked.length === 0);

check('data_source_dict 行数', q('SELECT count(*) c FROM data_source_dict').c, 3, q('SELECT count(*) c FROM data_source_dict').c === 3);

const sqlText = fs.readFileSync(config.MIGRATION_PATH, 'utf8');
const docForbidden = ['CREATE TABLE alert_log', 'CREATE TABLE worker'];
const dup = docForbidden.filter(s => sqlText.includes(s));
check('合并表未重复建表', dup.length ? dup.join(',') : '无', '无', dup.length === 0);

const width = [18, 34, 16, 8];
const pad = (s, n) => String(s).padEnd(n).slice(0, n);
console.log(pad('验收项', width[0]) + '| ' + pad('实际', width[1]) + '| ' + pad('期望', width[2]) + '| 结果');
console.log('-'.repeat(82));
for (const r of rows) console.log(pad(r.name, width[0]) + '| ' + pad(r.actual, width[1]) + '| ' + pad(r.expected, width[2]) + '| ' + (r.pass ? 'PASS' : 'FAIL'));
const failed = rows.filter(r => !r.pass).length;
console.log('-'.repeat(82));
console.log(`TOTAL=${rows.length} PASS=${rows.length - failed} FAIL=${failed}`);
console.log('TABLE_NAMES=' + tableNames.join(','));
db.close();
process.exit(failed ? 1 : 0);
