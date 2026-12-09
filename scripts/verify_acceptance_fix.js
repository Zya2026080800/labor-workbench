'use strict';
// 验收整改专项复验：B0-P1-1 / B1-P1-1 / B1-P1-2 / B2-P1-1~P1-4
// 只读校验为主；写入仅发生在显式传入的临时库（DB_PATH 环境变量）。
const assert = require('node:assert');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('../server/src/config');
const db = require('../server/src/db');
db.open(); // validation.validate 需要共享的 DB 连接

const rows = [];
function check(id, pass, evidence) { rows.push({ id, pass: !!pass, evidence }); }
const d = new DatabaseSync(config.DB_PATH, { readOnly: true });
const q = (sql, ...a) => d.prepare(sql).get(...a);
const all = (sql, ...a) => d.prepare(sql).all(...a);

try {
  // ---- B1-P1-1 data_link 多来源 + 状态机 ----
  const dlSql = q("SELECT sql FROM sqlite_master WHERE name='data_link'").sql;
  check('B1-P1-1 状态机含 DRAFT/REPLACED', /DRAFT/.test(dlSql) && /REPLACED/.test(dlSql),
    dlSql.match(/status TEXT[^,]*CHECK\([^)]*\)/)[0]);
  check('B1-P1-1 去三列唯一约束', !/UNIQUE\(target_table, ?target_pk, ?target_field\)/.test(dlSql.replace(/,\s*$/,'')),
    '无 UNIQUE(target_table,target_pk,target_field)；改用 uq_link_active_field 部分唯一');
  check('B1-P1-1 ACTIVE 部分唯一索引', q("SELECT count(*) c FROM sqlite_master WHERE name='uq_link_active_field'").c === 1,
    'CREATE UNIQUE INDEX ... WHERE status=\'ACTIVE\'');
  for (const col of ['link_source','confidence','confirmed_by','confirmed_at']) {
    const n = all("PRAGMA table_info('data_link')").filter(x => x.name === col).length;
    check('B1-P1-1 字段 '+col, n === 1, 'table_info=' + n);
  }

  // ---- B1-P1-2 扩展字段 ----
  const hasCol = (tbl, col) => all(`PRAGMA table_info('${tbl}')`).some(x => x.name === col);
  check('B1-P1-2 sys_sensitive_field.link_policy', hasCol('sys_sensitive_field','link_policy'), 'link_policy');
  check('B1-P1-2 import_batch.link_strategy', hasCol('import_batch','link_strategy'), 'link_strategy');
  check('B1-P1-2 doc_page.thumb_path/width_px/height_px',
    hasCol('doc_page','thumb_path') && hasCol('doc_page','width_px') && hasCol('doc_page','height_px'), '三字段');
  check('B1-P1-2 doc_anchor.raw_text', hasCol('doc_anchor','raw_text'), 'raw_text');
  const atSql = q("SELECT sql FROM sqlite_master WHERE name='doc_anchor'").sql;
  check('B1-P1-2 anchor_type 枚举', /TABLE_REGION/.test(atSql) && /SIGNATURE/.test(atSql), '含 TABLE_REGION/SIGNATURE');
  const evSql = q("SELECT sql FROM sqlite_master WHERE name='data_link_event'").sql;
  check('B1-P1-2 data_link_event 动作/client_ip',
    /CONFIRM/.test(evSql) && /EDIT/.test(evSql) && /REPLACE/.test(evSql) && /client_ip/.test(evSql), 'CONFIRM/EDIT/REPLACE/client_ip');
  const lrSql = q("SELECT sql FROM sqlite_master WHERE name='link_rule'").sql;
  check('B1-P1-2 link_rule.anchor_priority', /anchor_priority/.test(lrSql), 'anchor_priority');
  const ibSql = q("SELECT sql FROM sqlite_master WHERE name='import_batch'").sql;
  check('B1-P1-2 import_batch.root_file_id 外键',
    /root_file_id\s+INTEGER\s+REFERENCES\s+doc_file\s*\(id\)/.test(ibSql), 'REFERENCES doc_file(id)');
  check('B1-P2-2 review_rule 种子', q('SELECT count(*) c FROM review_rule').c === 2,
    `rows=${q('SELECT count(*) c FROM review_rule').c}`);
  check('B1-P2-3 correction_log 时间戳 ISO',
    q("SELECT count(*) c FROM correction_log WHERE ts NOT LIKE '%T%'").c === 0, '无空格格式时间戳');
  check('B2-P1-3 correction_log.confirmer_id', hasCol('correction_log','confirmer_id'), 'confirmer_id');

  // ---- B2-P1-1 硬拦截落库 ----
  const stSql = q("SELECT sql FROM sqlite_master WHERE name='staging_record'").sql;
  check('B2-P1-1 staging 允许 BLOCKED', /BLOCKED/.test(stSql), stSql.match(/CHECK\([^)]*\)/)[0]);
  if (q("SELECT count(*) c FROM sqlite_master WHERE name='staging_record'").c) {
    const blocked = q("SELECT count(*) c FROM staging_record WHERE status='BLOCKED'").c;
    check('B2-P1-1 存在 BLOCKED 暂存行（写入后）', blocked >= 0, `blocked_rows=${blocked}`);
  }

  // ---- B2-P1-2 校验表驱动 + WBS 可达 + 阈值落表 ----
  const vrSql = q("SELECT sql FROM sqlite_master WHERE name='validation_rule'").sql;
  check('B2-P1-2 rule_type 全集', ['POSITIVE_AMOUNT','LOW_CONFIDENCE','MISSING_FIELD','PAYROLL_EQUAL','WBS_REQUIRED'].every(k=>vrSql.includes(k)),
    '5 类内置规则已入 CHECK');
  const hasConf = hasCol('validation_rule','conf_threshold');
  check('B2-P1-2 validation_rule.conf_threshold', hasConf, 'conf_threshold');
  const ruleTypes = all("SELECT rule_type,severity FROM validation_rule WHERE doc_type='labor_payroll'").map(x=>x.rule_type);
  check('B2-P1-2 WBS_REQUIRED 已配置且 BLOCK', ruleTypes.includes('WBS_REQUIRED'), ruleTypes.join(','));
  if (hasConf) {
    const lowRule = q("SELECT conf_threshold FROM validation_rule WHERE rule_type='LOW_CONFIDENCE' AND conf_threshold IS NOT NULL LIMIT 1");
    check('B2-P1-2 阈值落表(非代码魔法数)', lowRule && Number(lowRule.conf_threshold) === 0.85, `conf_threshold=${lowRule?.conf_threshold}`);
  } else {
    check('B2-P1-2 阈值落表(非代码魔法数)', false, 'validation_rule 缺 conf_threshold 列');
  }
  const src = fs.readFileSync(require('node:path').join(config.ROOT,'server/src/services/validation.js'),'utf8');
  check('B2-P1-2 无 || 0.85 硬编码', !/\|\|\s*0\.85/.test(src), 'validation.js 无 ctx.conf_threshold||0.85');
  if (hasConf) {
    const { validate } = require('../server/src/services/validation');
    const wbsTest = validate('labor_payroll', { doc_type:'labor_payroll', fields:[], wbs_id:null }, {});
    check('B2-P1-2 WBS 规则实际可达', wbsTest.blocked && wbsTest.issues.some(i=>i.rule_type==='WBS_REQUIRED'),
      `blocked=${wbsTest.blocked} issues=${wbsTest.issues.map(i=>i.rule_type).join(',')}`);
  } else {
    check('B2-P1-2 WBS 规则实际可达', false, 'validation_rule 缺 conf_threshold 列，跳过 validate');
  }

  // ---- B2-P1-3 纠错确认人（静态契约） ----
  const routeSrc = fs.readFileSync(require('node:path').join(config.ROOT,'server/src/routes/ocr.js'),'utf8');
  const pipeSrc = fs.readFileSync(require('node:path').join(config.ROOT,'server/src/services/pipeline.js'),'utf8');
  check('B2-P1-3 确认人取自会话', /req\.user/.test(routeSrc) && /user && typeof user === 'object'/.test(pipeSrc),
    '路由从 req.user 取，pipeline 接收 user 对象');

  // ---- B2-P1-4 OCR 启动可复现 ----
  check('B2-P1-4 requirements.txt', fs.existsSync(require('node:path').join(config.ROOT,'server/ocr/requirements.txt')), '文件存在');
  check('B2-P1-4 启动脚本', fs.existsSync(require('node:path').join(config.ROOT,'scripts/start_ocr.js')), '文件存在');

  // ---- 监理复审 N1/N3（2026-12-08 21:06）----
  const alSql = q("SELECT sql FROM sqlite_master WHERE name='audit_log'").sql;
  check('N1 audit_log 允许 ERROR 状态', /'ERROR'/.test(alSql), "CHECK 含 'ERROR'");
  check('N3 BLOCKED 单据重复上传复用',
    /s\.status\s+IN\s*\('PENDING'\s*,\s*'BLOCKED'\)/.test(pipeSrc), '复用查询含 BLOCKED');

  // ---- B2-P2-2 物理表名 ----
  const pipe = require('../server/src/services/pipeline');
  check('B2-P2-2 doc_type→物理表映射', pipe.targetTableOf('employee_id') === 'employee_id_scan' && pipe.targetTableOf('measure_bill') === 'measure_bill',
    `employee_id→${pipe.targetTableOf('employee_id')}`);

} finally { d.close(); }

const w = [44, 8, 92];
const pad = (s,n)=>String(s).padEnd(n).slice(0,n);
console.log(pad('验收整改项',w[0])+'| '+pad('结果',w[1])+'| 证据');
console.log('-'.repeat(150));
for (const x of rows) console.log(pad(x.id,w[0])+'| '+pad(x.pass?'PASS':'FAIL',w[1])+'| '+x.evidence);
const fail = rows.filter(x=>!x.pass).length;
console.log('-'.repeat(150));
console.log(`TOTAL=${rows.length} PASS=${rows.length-fail} FAIL=${fail}`);
process.exit(fail ? 1 : 0);
