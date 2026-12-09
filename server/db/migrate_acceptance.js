'use strict';
// B0/B1/B2 验收整改增量迁移（幂等、可重复执行）。
// 目标：让既有 workbench.db 达到与 001_init.sql 冷启动完全一致的整改后基线，
// 同时保留已有 doc_file / ocr_job / staging_record / correction_log 等数据。
// 受 CHECK / UNIQUE 约束变化影响的表通过「新建-复制-删除-改名」重建；
// 纯新增字段通过 ALTER TABLE ADD COLUMN 补齐；规则种子按业务键补齐。

const DDL = {
  staging_record: `CREATE TABLE staging_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES ocr_job(id),
  target_table TEXT NOT NULL,
  candidate_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','BLOCKED','CONFIRMED','REJECTED')),
  confirmer INTEGER REFERENCES sys_user(id), confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`,
  correction_log: `CREATE TABLE correction_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staging_id INTEGER NOT NULL REFERENCES staging_record(id) ON DELETE CASCADE,
  field_name TEXT NOT NULL,
  ocr_value TEXT, before_value TEXT, after_value TEXT,
  reason TEXT,
  confirmer TEXT, confirmer_id INTEGER REFERENCES sys_user(id),
  ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`,
  validation_rule: `CREATE TABLE validation_rule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL,
  field_name TEXT NOT NULL DEFAULT '',
  rule_type TEXT NOT NULL CHECK(rule_type IN ('SUM_EQUAL','NOT_EXCEED_CONTRACT','REQUIRED','RANGE','CUSTOM','POSITIVE_AMOUNT','LOW_CONFIDENCE','MISSING_FIELD','PAYROLL_EQUAL','WBS_REQUIRED')),
  severity TEXT NOT NULL CHECK(severity IN ('BLOCK','WARN','INFO')),
  expression TEXT, message TEXT,
  conf_threshold REAL,
  project_id INTEGER REFERENCES project(id),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`,
  doc_anchor: `CREATE TABLE doc_anchor (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL REFERENCES doc_page(id) ON DELETE CASCADE,
  anchor_type TEXT NOT NULL CHECK(anchor_type IN ('BBOX','CELL','TABLE_REGION','SIGNATURE','SIGN','ROW','COL')),
  x1 REAL, y1 REAL, x2 REAL, y2 REAL,
  sheet_name TEXT, row_no INTEGER, col_no INTEGER,
  confidence REAL NOT NULL DEFAULT 0,
  raw_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`,
  data_link: `CREATE TABLE data_link (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_level TEXT NOT NULL CHECK(link_level IN ('L0','L1','L2','L3')),
  file_id INTEGER NOT NULL REFERENCES doc_file(id),
  page_id INTEGER REFERENCES doc_page(id),
  anchor_id INTEGER REFERENCES doc_anchor(id),
  target_table TEXT NOT NULL, target_pk INTEGER NOT NULL, target_field TEXT NOT NULL,
  link_source TEXT NOT NULL DEFAULT 'AUTO_OCR' CHECK(link_source IN ('AUTO_OCR','IMPORT_MAPPER','USER_MANUAL')),
  ocr_value TEXT, final_value TEXT, corrected INTEGER NOT NULL DEFAULT 0 CHECK(corrected IN (0,1)),
  confidence REAL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','BROKEN','RESTORED','REPLACED')),
  confirmed_by INTEGER REFERENCES sys_user(id), confirmed_at TEXT,
  created_by INTEGER REFERENCES sys_user(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`,
  data_link_event: `CREATE TABLE data_link_event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id INTEGER REFERENCES data_link(id),
  action TEXT NOT NULL CHECK(action IN ('CREATE','CONFIRM','EDIT','OPEN','BREAK','RESTORE','REPLACE','EXPORT')),
  actor INTEGER REFERENCES sys_user(id), role TEXT,
  ts TEXT NOT NULL DEFAULT (datetime('now')), client_ip TEXT, detail TEXT
)`,
  import_batch: `CREATE TABLE import_batch (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_no TEXT UNIQUE,
  file_hash TEXT NOT NULL,
  source_path TEXT NOT NULL DEFAULT '',
  data_source TEXT NOT NULL CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  ocr_model TEXT, confidence REAL,
  confirmed_by INTEGER REFERENCES sys_user(id),
  root_file_id INTEGER REFERENCES doc_file(id),
  link_strategy TEXT NOT NULL DEFAULT 'AUTO' CHECK(link_strategy IN ('AUTO','RECORD_ONLY','NONE')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`,
  audit_log: `CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, user TEXT,
  action TEXT NOT NULL, entity TEXT, entity_id TEXT,
  before_json TEXT, after_json TEXT,
  permission_check TEXT, denied_type TEXT,
  status TEXT NOT NULL DEFAULT 'OK' CHECK(status IN ('OK','DENIED','ERROR')),
  ts TEXT NOT NULL DEFAULT (datetime('now')), ip TEXT,
  reason TEXT
)`
};

const INDEXES = {
  staging_record: ['CREATE INDEX IF NOT EXISTS idx_staging_job ON staging_record(job_id)'],
  correction_log: ['CREATE INDEX IF NOT EXISTS idx_correction_staging ON correction_log(staging_id)'],
  validation_rule: ['CREATE INDEX IF NOT EXISTS idx_validation_doc ON validation_rule(doc_type)'],
  doc_anchor: ['CREATE INDEX IF NOT EXISTS idx_anchor_page ON doc_anchor(page_id)'],
  data_link: [
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_link_active_field ON data_link(target_table, target_pk, target_field) WHERE status='ACTIVE'`,
    'CREATE INDEX IF NOT EXISTS idx_link_target ON data_link(target_table, target_pk)',
    'CREATE INDEX IF NOT EXISTS idx_link_file ON data_link(file_id)'
  ],
  data_link_event: ['CREATE INDEX IF NOT EXISTS idx_link_event_link ON data_link_event(link_id)'],
  import_batch: ['CREATE INDEX IF NOT EXISTS idx_import_batch_source ON import_batch(data_source)'],
  audit_log: [
    'CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts)',
    'CREATE INDEX IF NOT EXISTS idx_audit_status ON audit_log(status)'
  ]
};

// 004 复验新增发现：旧库 v_target_vs_actual 引用 settlement.period（该列不存在），
// 导致视图不可执行、且 DROP TABLE 时 SQLite 重解析视图会报错。
// 这里统一按 001_init.sql 的可执行定义重建 4 个视图；actual_cost=0 仍是 B12 前占位口径。
const VIEW_DDL = {
  v_project_pnl: `CREATE VIEW v_project_pnl AS
SELECT p.id AS project_id, p.name AS project_name,
       COALESCE(s.net_amount,0) AS income,
       COALESCE(cost.cost_total,0) AS cost_total,
       COALESCE(s.net_amount,0) - COALESCE(cost.cost_total,0) AS gross_profit,
       COALESCE(cost.cost_total,0) AS cost_subtotal,
       COALESCE(ps.net_profit,0) AS net_profit
FROM project p
LEFT JOIN (SELECT project_id, SUM(net_amount) AS net_amount FROM settlement GROUP BY project_id) s ON s.project_id=p.id
LEFT JOIN (SELECT project_id, SUM(amount) AS cost_total FROM (
    SELECT project_id, amount FROM material_issue UNION ALL
    SELECT project_id, amount FROM machine_cost UNION ALL
    SELECT project_id, amount FROM expense UNION ALL
    SELECT project_id, payable AS amount FROM subcontract_settle UNION ALL
    SELECT project_id, net AS amount FROM labor_payroll
  ) GROUP BY project_id) cost ON cost.project_id=p.id
LEFT JOIN (SELECT project_id, net_profit FROM profit_snapshot) ps ON ps.project_id=p.id
WHERE p.deleted_at IS NULL`,
  v_target_vs_actual: `CREATE VIEW v_target_vs_actual AS
SELECT t.project_id, t.period,
       t.target_income, t.target_cost,
       COALESCE(a.actual_income,0) AS actual_income,
       COALESCE(a.actual_cost,0) AS actual_cost,
       CASE WHEN t.target_cost=0 THEN 0 ELSE ROUND((COALESCE(a.actual_cost,0)-t.target_cost)*1.0/t.target_cost,6) END AS cost_deviation_rate
FROM project_target t
LEFT JOIN (
  SELECT project_id, strftime('%Y-%m', settle_date) AS period, SUM(net_amount) AS actual_income, 0 AS actual_cost
  FROM settlement WHERE settle_date IS NOT NULL GROUP BY project_id, strftime('%Y-%m', settle_date)
) a ON a.project_id=t.project_id AND a.period=t.period
WHERE t.status='生效'`,
  v_cashflow_month: `CREATE VIEW v_cashflow_month AS
SELECT project_id, period,
       SUM(inflow) AS inflow, SUM(outflow) AS outflow, SUM(net) AS net
FROM (
  SELECT project_id, period, inflow, outflow, net FROM cashflow_plan
  UNION ALL
  SELECT project_id, period, inflow, outflow, net FROM cashflow_actual
)
GROUP BY project_id, period`,
  v_ar_aging: `CREATE VIEW v_ar_aging AS
SELECT i.project_id, i.id AS invoice_id, i.no AS invoice_no,
       i.amount - COALESCE(r.received,0) AS outstanding,
       CASE
         WHEN julianday('now') - julianday(i.invoice_date) <= 30 THEN '0-30'
         WHEN julianday('now') - julianday(i.invoice_date) <= 60 THEN '31-60'
         WHEN julianday('now') - julianday(i.invoice_date) <= 90 THEN '61-90'
         ELSE '90+'
       END AS aging_bucket
FROM invoice i
LEFT JOIN (SELECT invoice_id, SUM(amount) AS received FROM receipt WHERE invoice_id IS NOT NULL GROUP BY invoice_id) r ON r.invoice_id=i.id
WHERE i.invoice_date IS NOT NULL`
};

const COPY = {
  staging_record: ['id','job_id','target_table','candidate_json','status','confirmer','confirmed_at','created_at'],
  correction_log: ['id','staging_id','field_name','ocr_value','before_value','after_value','reason','confirmer','ts'],
  validation_rule: ['id','doc_type','field_name','rule_type','severity','expression','message','project_id','enabled','created_at'],
  doc_anchor: ['id','page_id','anchor_type','x1','y1','x2','y2','sheet_name','row_no','col_no','confidence','created_at'],
  data_link: ['id','link_level','file_id','page_id','anchor_id','target_table','target_pk','target_field','ocr_value','final_value','corrected','status','created_by','created_at'],
  data_link_event: ['id','link_id','action','actor','role','ts','detail'],
  import_batch: ['id','batch_no','file_hash','source_path','data_source','ocr_model','confidence','confirmed_by','root_file_id','created_at'],
  audit_log: ['id','user_id','user','action','entity','entity_id','before_json','after_json','permission_check','denied_type','status','ts','ip','reason']
};

function sqlOf(db, table) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table);
  return row ? row.sql || '' : '';
}

function normalizeSql(sql) {
  return String(sql || '').replace(/\s+/g, ' ').replace(/;\s*$/, '').trim();
}

function viewsNeedFix(db) {
  return Object.entries(VIEW_DDL).some(([name, expected]) => {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name=?").get(name);
    return !row || normalizeSql(row.sql) !== normalizeSql(expected);
  });
}

function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map(r => r.name);
}

function addColumnIfMissing(db, table, column, definition, log) {
  if (columnsOf(db, table).includes(column)) return;
  db.exec(`ALTER TABLE "${table}" ADD COLUMN ${column} ${definition}`);
  log.push(`${table}.${column} 已补齐`);
}

function rebuild(db, table, log, selectOverride) {
  const tmp = `${table}__accept_fix`;
  db.exec(`DROP TABLE IF EXISTS "${tmp}"`);
  db.exec(DDL[table].replace(`CREATE TABLE ${table}`, `CREATE TABLE ${tmp}`));
  const cols = COPY[table];
  const list = cols.map(c => `"${c}"`).join(', ');
  const select = selectOverride ? selectOverride() : list;
  db.exec(`INSERT INTO "${tmp}" (${list}) SELECT ${select} FROM "${table}"`);
  db.exec(`DROP TABLE "${table}"`);
  db.exec(`ALTER TABLE "${tmp}" RENAME TO "${table}"`);
  for (const idx of INDEXES[table] || []) db.exec(idx);
  log.push(`${table} 已按整改后 DDL 重建（保留 ${db.prepare(`SELECT count(*) c FROM "${table}"`).get().c} 行）`);
}

const VALIDATION_SEEDS = [
  ['measure_bill','total_cents','SUM_EQUAL','BLOCK',null,'合计≠分项之和（分）'],
  ['measure_bill','qty','NOT_EXCEED_CONTRACT','BLOCK',null,'累计报量超合同量'],
  ['measure_bill','amount_cents','POSITIVE_AMOUNT','BLOCK',null,'金额为负'],
  ['measure_bill','*','LOW_CONFIDENCE','WARN',0.85,'字段置信度低于阈值'],
  ['measure_bill','*','MISSING_FIELD','WARN',null,'必填字段缺失'],
  ['labor_payroll','net_cents','PAYROLL_EQUAL','BLOCK',null,'应发-代扣≠实发'],
  ['labor_payroll','wbs_id','WBS_REQUIRED','BLOCK',null,'成本单据 wbs_id 为空'],
  ['labor_payroll','*','LOW_CONFIDENCE','WARN',0.85,'字段置信度低于阈值']
];

const REVIEW_SEEDS = [
  ['*','*',0.85,'SINGLE',4],
  ['labor_payroll','*',0.85,'DUAL',4]
];

function seedRules(db, log) {
  const vr = db.prepare('SELECT 1 FROM validation_rule WHERE doc_type=? AND field_name=? AND rule_type=?');
  const vrIns = db.prepare(`INSERT INTO validation_rule
    (doc_type, field_name, rule_type, severity, conf_threshold, message)
    VALUES (?,?,?,?,?,?)`);
  let n = 0;
  for (const row of VALIDATION_SEEDS) {
    if (!vr.get(row[0], row[1], row[2])) { vrIns.run(...row); n++; }
  }
  const rr = db.prepare('SELECT 1 FROM review_rule WHERE doc_type=? AND target_field=?');
  const rrIns = db.prepare(`INSERT INTO review_rule
    (doc_type, target_field, conf_threshold, approve_mode, sla_hours)
    VALUES (?,?,?,?,?)`);
  let m = 0;
  for (const row of REVIEW_SEEDS) {
    if (!rr.get(row[0], row[1])) { rrIns.run(...row); m++; }
  }
  if (n || m) log.push(`规则种子补齐 validation_rule=${n} review_rule=${m}`);
}

function apply(db) {
  const log = [];
  const fkBefore = Number(db.prepare('PRAGMA foreign_keys').get().foreign_keys || 0);
  db.exec('PRAGMA foreign_keys = OFF;');
  let committed = false;
  try {
    const fixViews = viewsNeedFix(db);
    db.exec('BEGIN IMMEDIATE');

    // 先摘掉视图，避免重建表时 SQLite 重解析失效视图（旧 v_target_vs_actual）而中断。
    if (fixViews) {
      for (const name of Object.keys(VIEW_DDL)) db.exec(`DROP VIEW IF EXISTS "${name}"`);
    }

    let sql = sqlOf(db, 'staging_record');
    if (!/BLOCKED/.test(sql)) rebuild(db, 'staging_record', log);

    sql = sqlOf(db, 'correction_log');
    if (/confirmer INTEGER/.test(sql) || !/confirmer_id/.test(sql) || !/T%H:%M:%fZ/.test(sql)) {
      const base = ['id','staging_id','field_name','ocr_value','before_value','after_value','reason'];
      rebuild(db, 'correction_log', log, () =>
        `${base.join(', ')}, CASE WHEN confirmer IS NULL THEN NULL ELSE CAST(confirmer AS TEXT) END AS confirmer, ` +
        `CASE WHEN ts LIKE '%T%' THEN ts ELSE strftime('%Y-%m-%dT%H:%M:%fZ', ts) END AS ts`);
    } else {
      db.exec(`UPDATE correction_log SET ts = strftime('%Y-%m-%dT%H:%M:%fZ', ts) WHERE ts NOT LIKE '%T%'`);
    }

    sql = sqlOf(db, 'validation_rule');
    if (!/conf_threshold/.test(sql) || !/WBS_REQUIRED/.test(sql)) rebuild(db, 'validation_rule', log);

    sql = sqlOf(db, 'doc_anchor');
    if (!/TABLE_REGION/.test(sql) || !/raw_text/.test(sql)) rebuild(db, 'doc_anchor', log);

    sql = sqlOf(db, 'data_link');
    if (!/link_source/.test(sql) || !/DRAFT/.test(sql) || !/REPLACED/.test(sql) ||
        /UNIQUE\s*\(\s*target_table\s*,\s*target_pk\s*,\s*target_field\s*\)/.test(sql)) {
      // 旧库若已有重复 ACTIVE 链接，保留最早一条为 ACTIVE，其余降级 REPLACED，避免部分唯一索引创建失败。
      db.exec(`UPDATE data_link SET status='REPLACED'
        WHERE status='ACTIVE' AND id NOT IN (
          SELECT MIN(id) FROM data_link WHERE status='ACTIVE'
          GROUP BY target_table, target_pk, target_field)`);
      rebuild(db, 'data_link', log);
    } else {
      // 确保部分唯一索引存在（历史库可能 DDL 改过但索引漏建）。
      for (const idx of INDEXES.data_link) db.exec(idx);
    }

    sql = sqlOf(db, 'data_link_event');
    if (!/CONFIRM/.test(sql) || !/client_ip/.test(sql)) rebuild(db, 'data_link_event', log);

    sql = sqlOf(db, 'import_batch');
    if (!/link_strategy/.test(sql) || !/root_file_id\s+INTEGER\s+REFERENCES\s+doc_file\s*\(id\)/.test(sql)) {
      rebuild(db, 'import_batch', log);
    }

    // N1（P1）：OCR 失败写 status='ERROR'，旧 CHECK 只允许 OK/DENIED，导致审计被吞。
    sql = sqlOf(db, 'audit_log');
    if (!/'ERROR'/.test(sql)) rebuild(db, 'audit_log', log);

    addColumnIfMissing(db, 'sys_sensitive_field', 'link_policy',
      `TEXT NOT NULL DEFAULT 'MASK' CHECK(link_policy IN ('SHOW','HINT','MASK','BLOCK'))`, log);
    addColumnIfMissing(db, 'doc_page', 'thumb_path', 'TEXT', log);
    addColumnIfMissing(db, 'doc_page', 'width_px', 'INTEGER', log);
    addColumnIfMissing(db, 'doc_page', 'height_px', 'INTEGER', log);
    addColumnIfMissing(db, 'link_rule', 'anchor_priority', `TEXT NOT NULL DEFAULT '[]'`, log);

    if (fixViews) {
      for (const [name, sqlText] of Object.entries(VIEW_DDL)) db.exec(sqlText);
      log.push('4 个视图已按可执行定义重建');
    }

    seedRules(db, log);
    db.exec('COMMIT');
    committed = true;
  } catch (err) {
    if (!committed) db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec(`PRAGMA foreign_keys = ${fkBefore ? 'ON' : 'OFF'};`);
  }

  const bad = db.prepare('PRAGMA foreign_key_check').all();
  if (bad.length) throw new Error('ACCEPTANCE_FIX_FK_CHECK_FAIL: ' + JSON.stringify(bad));
  return log;
}

module.exports = { apply };
