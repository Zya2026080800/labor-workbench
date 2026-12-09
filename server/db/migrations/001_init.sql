-- ============================================================
-- 建筑劳务施工经营管理工作台 · 001_init.sql
-- 批次 B1（T02 / T03 / T05）  生成：2026-12-08
-- 依据：V3.2 冻结版 §2 模块边界、§3.1 新增表、§3.2 全表扩展字段
-- 裁决：CR-02 按 V3.2 冻结版（75 表 + 4 视图）；CR-05 review 字段取并集
-- 约定：金额一律 INTEGER（单位：分），禁止浮点相加
--       data_source ∈ REAL_SCAN / REAL_MANUAL / SIMULATED
--       所有删除为逻辑删除（deleted_at）；红冲另留 reverse_of
-- ============================================================

PRAGMA foreign_keys = ON;

-- ---------- 组 A：V1 主数据（6 张，worker 并入 employee_pool） ----------

CREATE TABLE org (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES org(id),
  type TEXT NOT NULL CHECK(type IN ('COMPANY','BRANCH','PROJECT','DEPT')),
  path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_org_path ON org(path);
CREATE INDEX idx_org_parent ON org(parent_id);

CREATE TABLE project (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE,
  name TEXT NOT NULL,
  org_id INTEGER NOT NULL REFERENCES org(id),
  client_id INTEGER REFERENCES party(id),
  contract_amount INTEGER NOT NULL DEFAULT 0,
  tax_mode TEXT NOT NULL DEFAULT 'GENERAL_9' CHECK(tax_mode IN ('GENERAL_9','SIMPLE_3')),
  start_date TEXT, end_date TEXT,
  status TEXT NOT NULL DEFAULT '立项' CHECK(status IN ('立项','投标','在建','竣工未结算','已结算','已退场')),
  target_margin INTEGER NOT NULL DEFAULT 0,
  wage_account_visible INTEGER NOT NULL DEFAULT 1,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER,
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_project_org ON project(org_id);
CREATE INDEX idx_project_status ON project(status);

CREATE TABLE party (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('甲方','总包','分包','供应商','其他')),
  tax_no TEXT, contact TEXT, bank TEXT,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER,
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_party_type ON party(type);

CREATE TABLE team (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  leader TEXT, leader_phone TEXT,
  contract_id INTEGER REFERENCES contract(id),
  work_type TEXT,
  project_id INTEGER REFERENCES project(id),
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER,
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_team_project ON team(project_id);

CREATE TABLE cost_subject (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES cost_subject(id),
  level INTEGER NOT NULL DEFAULT 1,
  is_direct INTEGER NOT NULL DEFAULT 1 CHECK(is_direct IN (0,1))
);
CREATE INDEX idx_cost_subject_parent ON cost_subject(parent_id);

CREATE TABLE wbs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT, quantity REAL, unit_price INTEGER NOT NULL DEFAULT 0,
  budget_cost INTEGER NOT NULL DEFAULT 0,
  parent_id INTEGER REFERENCES wbs(id),
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER,
  deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id, code)
);
CREATE INDEX idx_wbs_project ON wbs(project_id);
CREATE INDEX idx_wbs_parent ON wbs(parent_id);

-- ---------- 组 B：V1 业务单据（21 张） ----------

CREATE TABLE bid (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES project(id),
  client_id INTEGER REFERENCES party(id),
  quote_amount INTEGER NOT NULL DEFAULT 0,
  competitor TEXT, result TEXT, win_amount INTEGER NOT NULL DEFAULT 0,
  bid_date TEXT, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE contract (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  type TEXT NOT NULL CHECK(type IN ('总包','劳务分包','专业分包','采购','租赁')),
  party_id INTEGER REFERENCES party(id),
  no TEXT, name TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  tax_rate INTEGER NOT NULL DEFAULT 9,
  payment_terms TEXT,
  source_file_id INTEGER,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_contract_project ON contract(project_id);

CREATE TABLE contract_clause (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contract(id),
  clause_type TEXT NOT NULL CHECK(clause_type IN ('PREPAY','PROGRESS','RETENTION','OTHER')),
  ratio_bp INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  trigger_condition TEXT, due_date TEXT,
  evidence TEXT, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_clause_contract ON contract_clause(contract_id);

CREATE TABLE deposit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES project(id),
  type TEXT NOT NULL CHECK(type IN ('投标','履约','农民工工资','质量')),
  amount INTEGER NOT NULL DEFAULT 0,
  paid_date TEXT, return_date TEXT, status TEXT NOT NULL DEFAULT '在押',
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE project_target (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL,
  target_income INTEGER NOT NULL DEFAULT 0,
  target_cost INTEGER NOT NULL DEFAULT 0,
  target_profit INTEGER NOT NULL DEFAULT 0,
  assigner TEXT, assign_date TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT '生效',
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id, period, version)
);
CREATE INDEX idx_target_project_period ON project_target(project_id, period);

CREATE TABLE target_breakdown (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id INTEGER NOT NULL REFERENCES project_target(id),
  period TEXT NOT NULL,
  wbs_id INTEGER REFERENCES wbs(id),
  owner TEXT, target_cost INTEGER NOT NULL DEFAULT 0,
  s_curve_weight REAL NOT NULL DEFAULT 0,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_breakdown_target ON target_breakdown(target_id);

CREATE TABLE target_version_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id INTEGER NOT NULL REFERENCES project_target(id),
  from_version INTEGER, to_version INTEGER,
  reason TEXT, approver TEXT, approved_at TEXT,
  before_json TEXT, after_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE measure_bill (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL,
  bill_no TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'DRAFT',
  source_file_id INTEGER, root_file_id INTEGER,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_measure_project_period ON measure_bill(project_id, period);

CREATE TABLE measure_bill_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES measure_bill(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  done_qty REAL NOT NULL DEFAULT 0,
  unit_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_measure_item_bill ON measure_bill_item(bill_id);
CREATE INDEX idx_measure_item_wbs ON measure_bill_item(wbs_id);

CREATE TABLE settlement (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  no TEXT, type TEXT NOT NULL DEFAULT '过程' CHECK(type IN ('过程','竣工')),
  amount INTEGER NOT NULL DEFAULT 0, deduction INTEGER NOT NULL DEFAULT 0, net_amount INTEGER NOT NULL DEFAULT 0,
  settle_date TEXT, approval_status TEXT NOT NULL DEFAULT 'DRAFT',
  source_file_id INTEGER, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, deleted_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_settle_project ON settlement(project_id);

CREATE TABLE change_order (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  no TEXT, reason TEXT, amount INTEGER NOT NULL DEFAULT 0,
  approved INTEGER NOT NULL DEFAULT 0 CHECK(approved IN (0,1)),
  source_file_id INTEGER, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE receipt (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  receipt_date TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0,
  method TEXT, settlement_id INTEGER REFERENCES settlement(id), invoice_id INTEGER REFERENCES invoice(id),
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_receipt_project_date ON receipt(project_id, receipt_date);

CREATE TABLE labor_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  employee_id INTEGER,
  team_id INTEGER REFERENCES team(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  work_date TEXT NOT NULL,
  days REAL NOT NULL DEFAULT 0, overtime_hours REAL NOT NULL DEFAULT 0,
  source_file_id INTEGER, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_attendance_project_date ON labor_attendance(project_id, work_date);
CREATE INDEX idx_attendance_wbs ON labor_attendance(wbs_id);

CREATE TABLE labor_payroll (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL,
  employee_id INTEGER,
  team_id INTEGER REFERENCES team(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  gross INTEGER NOT NULL DEFAULT 0,
  deduction INTEGER NOT NULL DEFAULT 0,
  net INTEGER NOT NULL DEFAULT 0,
  pay_date TEXT,
  source_file_id INTEGER, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_payroll_project_period ON labor_payroll(project_id, period);
CREATE INDEX idx_payroll_wbs ON labor_payroll(wbs_id);

CREATE TABLE subcontract_settle (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  party_id INTEGER REFERENCES party(id),
  period TEXT, wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  output_value INTEGER NOT NULL DEFAULT 0, deduction INTEGER NOT NULL DEFAULT 0,
  retention INTEGER NOT NULL DEFAULT 0, payable INTEGER NOT NULL DEFAULT 0,
  source_file_id INTEGER, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sub_settle_wbs ON subcontract_settle(wbs_id);

CREATE TABLE material_purchase (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  material TEXT, supplier_id INTEGER REFERENCES party(id),
  qty REAL NOT NULL DEFAULT 0, unit_price INTEGER NOT NULL DEFAULT 0, amount INTEGER NOT NULL DEFAULT 0,
  bill_no TEXT, purchase_date TEXT,
  source_file_id INTEGER, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_material_purchase_wbs ON material_purchase(wbs_id);

CREATE TABLE material_issue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  material TEXT, qty REAL NOT NULL DEFAULT 0, amount INTEGER NOT NULL DEFAULT 0,
  issue_date TEXT, data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_material_issue_wbs ON material_issue(wbs_id);

CREATE TABLE machine_cost (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  kind TEXT NOT NULL CHECK(kind IN ('自有','租赁')),
  machine TEXT, shift_qty REAL NOT NULL DEFAULT 0, unit_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0, cost_date TEXT,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_machine_wbs ON machine_cost(wbs_id);

CREATE TABLE expense (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  wbs_id INTEGER NOT NULL REFERENCES wbs(id),
  category TEXT NOT NULL CHECK(category IN ('临建','水电','办公','安全文明','差旅','检测','其他')),
  amount INTEGER NOT NULL DEFAULT 0, expense_date TEXT, summary TEXT,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_expense_wbs ON expense(wbs_id);

CREATE TABLE payment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  payee_id INTEGER REFERENCES party(id),
  pay_date TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL CHECK(type IN ('工资','材料','分包','费用','税费','保证金')),
  voucher_no TEXT, wbs_id INTEGER REFERENCES wbs(id),
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_payment_project_date ON payment(project_id, pay_date);

CREATE TABLE invoice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  no TEXT, invoice_date TEXT, amount INTEGER NOT NULL DEFAULT 0,
  tax_amount INTEGER NOT NULL DEFAULT 0, tax_rate INTEGER NOT NULL DEFAULT 9,
  settlement_id INTEGER REFERENCES settlement(id),
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_invoice_project ON invoice(project_id);

-- ---------- 组 C：V1 核算结果（4 张，alert_log 并入 exception_ticket） ----------

CREATE TABLE profit_snapshot (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL,
  income INTEGER NOT NULL DEFAULT 0,
  cost_direct INTEGER NOT NULL DEFAULT 0,
  gross_profit INTEGER NOT NULL DEFAULT 0,
  tax INTEGER NOT NULL DEFAULT 0,
  period_expense INTEGER NOT NULL DEFAULT 0,
  net_profit INTEGER NOT NULL DEFAULT 0,
  snapshot_hash TEXT NOT NULL,
  frozen INTEGER NOT NULL DEFAULT 1 CHECK(frozen IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id, period)
);

CREATE TABLE cashflow_plan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL, inflow INTEGER NOT NULL DEFAULT 0, outflow INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_cf_plan_project ON cashflow_plan(project_id, period);

CREATE TABLE cashflow_actual (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL, inflow INTEGER NOT NULL DEFAULT 0, outflow INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id, period)
);

CREATE TABLE cashflow_forecast (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL, inflow INTEGER NOT NULL DEFAULT 0, outflow INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0,
  scenario TEXT NOT NULL DEFAULT 'BASE', version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_cf_forecast_project ON cashflow_forecast(project_id, scenario);

-- ---------- 组 D：权限与组织（14 张，CR-02 取 13 权限表 + audit_log） ----------

CREATE TABLE sys_user (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  dept_id INTEGER REFERENCES org(id),
  position_ids TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  password_hash TEXT NOT NULL DEFAULT '',
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_user_dept ON sys_user(dept_id);

CREATE TABLE sys_role (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  parent_id INTEGER REFERENCES sys_role(id),
  scope_type TEXT NOT NULL DEFAULT 'PROJECT' CHECK(scope_type IN ('GLOBAL','COMPANY','PROJECT','SELF')),
  scope_config TEXT NOT NULL DEFAULT '{}',
  field_whitelist TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sys_permission (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('menu','page','button','field','api')),
  module TEXT NOT NULL, action TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_perm_module ON sys_permission(module);

CREATE TABLE sys_role_permission (
  role_id INTEGER NOT NULL REFERENCES sys_role(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES sys_permission(id) ON DELETE CASCADE,
  access_level TEXT NOT NULL DEFAULT 'none' CHECK(access_level IN ('edit','read','view','none')),
  PRIMARY KEY(role_id, permission_id)
);

CREATE TABLE sys_user_project (
  user_id INTEGER NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  role_in_project TEXT,
  valid_from TEXT, valid_until TEXT,
  PRIMARY KEY(user_id, project_id)
);
CREATE INDEX idx_user_project_project ON sys_user_project(project_id);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, user TEXT,
  action TEXT NOT NULL, entity TEXT, entity_id TEXT,
  before_json TEXT, after_json TEXT,
  permission_check TEXT, denied_type TEXT,
  status TEXT NOT NULL DEFAULT 'OK' CHECK(status IN ('OK','DENIED','ERROR')),
  ts TEXT NOT NULL DEFAULT (datetime('now')), ip TEXT,
  reason TEXT
);
CREATE INDEX idx_audit_ts ON audit_log(ts);
CREATE INDEX idx_audit_status ON audit_log(status);

CREATE TABLE sys_position (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  default_role_ids TEXT NOT NULL DEFAULT '[]',
  dept_type TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sys_user_role (
  user_id INTEGER NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES sys_role(id) ON DELETE CASCADE,
  granted_by INTEGER, valid_until TEXT,
  PRIMARY KEY(user_id, role_id)
);

CREATE TABLE sys_user_position (
  user_id INTEGER NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
  position_id INTEGER NOT NULL REFERENCES sys_position(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id, position_id)
);

CREATE TABLE sys_position_role (
  position_id INTEGER NOT NULL REFERENCES sys_position(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES sys_role(id) ON DELETE CASCADE,
  PRIMARY KEY(position_id, role_id)
);

CREATE TABLE sys_data_scope (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  scope_type TEXT NOT NULL CHECK(scope_type IN ('ALL','COMPANY','PROJECT','SELF')),
  scope_config TEXT NOT NULL DEFAULT '{}',
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sys_role_data_scope (
  role_id INTEGER NOT NULL REFERENCES sys_role(id) ON DELETE CASCADE,
  scope_id INTEGER NOT NULL REFERENCES sys_data_scope(id) ON DELETE CASCADE,
  PRIMARY KEY(role_id, scope_id)
);

CREATE TABLE sys_user_data_scope (
  user_id INTEGER NOT NULL REFERENCES sys_user(id) ON DELETE CASCADE,
  scope_id INTEGER NOT NULL REFERENCES sys_data_scope(id) ON DELETE CASCADE,
  override TEXT NOT NULL DEFAULT 'APPEND' CHECK(override IN ('OVERRIDE','APPEND')),
  valid_until TEXT,
  PRIMARY KEY(user_id, scope_id)
);

CREATE TABLE sys_sensitive_field (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  field_code TEXT UNIQUE NOT NULL,
  table_name TEXT NOT NULL,
  column_name TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('S1','S2','S3','S4')),
  mask_rule TEXT NOT NULL DEFAULT 'MASK',
  export_policy TEXT NOT NULL DEFAULT 'EXCLUDE',
  visible_roles TEXT NOT NULL DEFAULT '[]',
  retention_policy TEXT NOT NULL DEFAULT 'permanent',
  min_retention_years INTEGER NOT NULL DEFAULT 0,
  anchor_rule TEXT NOT NULL DEFAULT '',
  -- B1-P1-2 修复：V3.1 §3 / V3.2 §3.2 link_policy（SHOW/HINT/MASK/BLOCK，S4 默认 MASK）
  link_policy TEXT NOT NULL DEFAULT 'MASK' CHECK(link_policy IN ('SHOW','HINT','MASK','BLOCK')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------- 组 E：审批引擎（5 张） ----------

CREATE TABLE wf_definition (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  biz_type TEXT NOT NULL,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(biz_type, version)
);

CREATE TABLE wf_node (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL REFERENCES wf_definition(id) ON DELETE CASCADE,
  node_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  role_id INTEGER REFERENCES sys_role(id),
  condition TEXT NOT NULL DEFAULT '{}',
  mode TEXT NOT NULL DEFAULT 'OR' CHECK(mode IN ('AND','OR')),
  sla_hours INTEGER NOT NULL DEFAULT 48,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wf_node_flow ON wf_node(flow_id, node_order);

CREATE TABLE wf_instance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL REFERENCES wf_definition(id),
  biz_type TEXT NOT NULL, biz_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'RUNNING' CHECK(status IN ('RUNNING','APPROVED','REJECTED','CANCELED')),
  amount INTEGER NOT NULL DEFAULT 0,
  current_node INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT
);
CREATE INDEX idx_wf_instance_biz ON wf_instance(biz_type, biz_id);

CREATE TABLE wf_task (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL REFERENCES wf_instance(id) ON DELETE CASCADE,
  node_id INTEGER NOT NULL REFERENCES wf_node(id),
  assignee INTEGER REFERENCES sys_user(id),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','SKIPPED')),
  opinion TEXT, due_at TEXT, handled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wf_task_instance ON wf_task(instance_id);
CREATE INDEX idx_wf_task_assignee ON wf_task(assignee, status);

CREATE TABLE wf_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL REFERENCES wf_instance(id) ON DELETE CASCADE,
  node INTEGER, action TEXT NOT NULL CHECK(action IN ('通过','驳回','撤回','提交','超时升级')),
  actor INTEGER REFERENCES sys_user(id), opinion TEXT,
  ts TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wf_record_instance ON wf_record(instance_id);

-- ---------- 组 F：OCR 与文件（6 张） ----------

CREATE TABLE doc_file (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_hash_sha256 TEXT UNIQUE NOT NULL,
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  doc_type TEXT, size_bytes INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  uploader INTEGER REFERENCES sys_user(id),
  root_file_id INTEGER,
  data_source TEXT NOT NULL DEFAULT 'REAL_SCAN' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_doc_file_type ON doc_file(doc_type);

CREATE TABLE ocr_job (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL REFERENCES doc_file(id),
  doc_type TEXT,
  engine TEXT NOT NULL DEFAULT 'PaddleOCR-3.7',
  model_version TEXT NOT NULL DEFAULT 'PP-OCRv6/PP-StructureV3',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RUNNING','SUCCEEDED','FAILED')),
  started_at TEXT, finished_at TEXT, error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_ocr_job_file ON ocr_job(file_id);

CREATE TABLE ocr_result (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES ocr_job(id) ON DELETE CASCADE,
  raw_json TEXT NOT NULL DEFAULT '{}',
  markdown TEXT NOT NULL DEFAULT '',
  engine_version TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE ocr_field (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  result_id INTEGER NOT NULL REFERENCES ocr_result(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL DEFAULT 1,
  bbox TEXT NOT NULL DEFAULT '[]',
  confidence REAL NOT NULL DEFAULT 0,
  raw_value TEXT NOT NULL DEFAULT '',
  mapped_table TEXT, mapped_field TEXT,
  line_no INTEGER, header TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_ocr_field_result ON ocr_field(result_id);

CREATE TABLE staging_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES ocr_job(id),
  target_table TEXT NOT NULL,
  candidate_json TEXT NOT NULL DEFAULT '{}',
  -- B2-P1-1 修复：硬拦截单据落库为 BLOCKED（待人工裁定），禁止被当作 PENDING 正常候选确认入账
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','BLOCKED','CONFIRMED','REJECTED')),
  confirmer INTEGER REFERENCES sys_user(id), confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_staging_job ON staging_record(job_id);

CREATE TABLE correction_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staging_id INTEGER NOT NULL REFERENCES staging_record(id) ON DELETE CASCADE,
  field_name TEXT NOT NULL,
  ocr_value TEXT, before_value TEXT, after_value TEXT,
  reason TEXT,
  -- B2-P1-3 修复：confirmer 存确认人名称（可读、可追溯）；confirmer_id 为可选外键（B5 真实用户后启用）
  confirmer TEXT, confirmer_id INTEGER REFERENCES sys_user(id),
  -- B1-P2-3 修复：时间戳统一为 ISO-8601 UTC（与 audit_log.ts 同格式）
  ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_correction_staging ON correction_log(staging_id);

-- ---------- 组 G：识别模板与校验（2 张） ----------

CREATE TABLE field_mapping_template (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL,
  template_name TEXT NOT NULL,
  field_mappings TEXT NOT NULL DEFAULT '{}',
  project_id INTEGER REFERENCES project(id),
  version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(doc_type, template_name, version)
);

CREATE TABLE validation_rule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL,
  field_name TEXT NOT NULL DEFAULT '',
  -- B2-P1-2 修复：rule_type 补齐内置规则全集，使 WBS/置信度/金额等规则可表驱动配置
  rule_type TEXT NOT NULL CHECK(rule_type IN ('SUM_EQUAL','NOT_EXCEED_CONTRACT','REQUIRED','RANGE','CUSTOM','POSITIVE_AMOUNT','LOW_CONFIDENCE','MISSING_FIELD','PAYROLL_EQUAL','WBS_REQUIRED')),
  severity TEXT NOT NULL CHECK(severity IN ('BLOCK','WARN','INFO')),
  expression TEXT, message TEXT,
  -- B2-P1-2 修复：阈值落表（conf_threshold），消除代码层 0.85 魔法数
  conf_threshold REAL,
  project_id INTEGER REFERENCES project(id),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_validation_doc ON validation_rule(doc_type);

-- ---------- 组 H：报表与异常（2 张） ----------

CREATE TABLE report_def (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  module TEXT NOT NULL,
  caliber_doc TEXT NOT NULL DEFAULT '',
  data_source_sql TEXT NOT NULL DEFAULT '',
  filter_dims TEXT NOT NULL DEFAULT '[]',
  export_formats TEXT NOT NULL DEFAULT 'xlsx,pdf,print',
  permission_code TEXT,
  need_s4_check INTEGER NOT NULL DEFAULT 1 CHECK(need_s4_check IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE exception_ticket (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT UNIQUE,
  type TEXT NOT NULL CHECK(type IN ('数据不平','超合同量','OCR失败','SLA超时','断链')),
  source TEXT, description TEXT, target_table TEXT, target_pk INTEGER,
  assignee INTEGER REFERENCES sys_user(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','PROCESSING','CLOSED')),
  handling TEXT, closed_at TEXT,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_ticket_status ON exception_ticket(status);

-- ---------- 组 I：V3.0 员工与初始化（6 张） ----------

CREATE TABLE employee_pool (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  id_card_enc TEXT NOT NULL DEFAULT '',
  id_card_mask TEXT NOT NULL DEFAULT '',
  phone TEXT, birth_place TEXT, address TEXT,
  skill_level TEXT, first_entry_date TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_employee_name ON employee_pool(name);

CREATE TABLE employee_project (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employee_pool(id),
  project_id INTEGER NOT NULL REFERENCES project(id),
  team_id INTEGER REFERENCES team(id),
  role_in_project TEXT, entry_date TEXT, exit_date TEXT,
  labor_contract_no TEXT,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(employee_id, project_id)
);
CREATE INDEX idx_emp_project_project ON employee_project(project_id);

CREATE TABLE employee_id_scan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employee_pool(id) ON DELETE CASCADE,
  file_hash TEXT NOT NULL,
  page INTEGER NOT NULL DEFAULT 1,
  ocr_text TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 0,
  confirmed_by INTEGER REFERENCES sys_user(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE wage_special_account (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES project(id),
  period TEXT NOT NULL,
  opening_balance INTEGER NOT NULL DEFAULT 0,
  deposit_in INTEGER NOT NULL DEFAULT 0,
  payment_out INTEGER NOT NULL DEFAULT 0,
  closing_balance INTEGER NOT NULL DEFAULT 0,
  guarantee_balance INTEGER NOT NULL DEFAULT 0,
  source_file TEXT,
  data_source TEXT NOT NULL DEFAULT 'REAL_MANUAL' CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  import_batch_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id, period)
);

CREATE TABLE import_batch (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_no TEXT UNIQUE,
  file_hash TEXT NOT NULL,
  source_path TEXT NOT NULL DEFAULT '',
  data_source TEXT NOT NULL CHECK(data_source IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  ocr_model TEXT, confidence REAL,
  confirmed_by INTEGER REFERENCES sys_user(id),
  -- B1-P1-2 修复：V3.1 §3 root_file_id 外键 + link_strategy（AUTO/RECORD_ONLY/NONE）
  root_file_id INTEGER REFERENCES doc_file(id),
  link_strategy TEXT NOT NULL DEFAULT 'AUTO' CHECK(link_strategy IN ('AUTO','RECORD_ONLY','NONE')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_import_batch_source ON import_batch(data_source);

CREATE TABLE data_source_dict (
  code TEXT PRIMARY KEY CHECK(code IN ('REAL_SCAN','REAL_MANUAL','SIMULATED')),
  label TEXT NOT NULL,
  can_export INTEGER NOT NULL DEFAULT 1 CHECK(can_export IN (0,1)),
  purge_policy TEXT NOT NULL DEFAULT 'KEEP',
  badge TEXT NOT NULL DEFAULT ''
);

-- ---------- 组 J：V3.1 内容寻址与建链（5 张，doc_file 已在组 F） ----------

CREATE TABLE doc_page (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL REFERENCES doc_file(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL,
  image_path TEXT NOT NULL,
  -- B1-P1-2 修复：V3.1 §3 页级索引字段（缩略图 + 像素尺寸，加速高亮定位）
  thumb_path TEXT,
  width_px INTEGER,
  height_px INTEGER,
  rotation INTEGER NOT NULL DEFAULT 0,
  ocr_model TEXT, ocr_version TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(file_id, page_no)
);

CREATE TABLE doc_anchor (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL REFERENCES doc_page(id) ON DELETE CASCADE,
  -- B1-P1-2 修复：V3.1 §3 anchor_type 增加 TABLE_REGION/SIGNATURE（SIGN 保留兼容）
  anchor_type TEXT NOT NULL CHECK(anchor_type IN ('BBOX','CELL','TABLE_REGION','SIGNATURE','SIGN','ROW','COL')),
  x1 REAL, y1 REAL, x2 REAL, y2 REAL,
  sheet_name TEXT, row_no INTEGER, col_no INTEGER,
  confidence REAL NOT NULL DEFAULT 0,
  -- B1-P1-2 修复：V3.1 §3 raw_text（锚点原文）
  raw_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_anchor_page ON doc_anchor(page_id);

CREATE TABLE data_link (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_level TEXT NOT NULL CHECK(link_level IN ('L0','L1','L2','L3')),
  file_id INTEGER NOT NULL REFERENCES doc_file(id),
  page_id INTEGER REFERENCES doc_page(id),
  anchor_id INTEGER REFERENCES doc_anchor(id),
  target_table TEXT NOT NULL, target_pk INTEGER NOT NULL, target_field TEXT NOT NULL,
  -- B1-P1-1 修复：V3.1 §3 link_source(AUTO_OCR/IMPORT_MAPPER/USER_MANUAL)
  link_source TEXT NOT NULL DEFAULT 'AUTO_OCR' CHECK(link_source IN ('AUTO_OCR','IMPORT_MAPPER','USER_MANUAL')),
  ocr_value TEXT, final_value TEXT, corrected INTEGER NOT NULL DEFAULT 0 CHECK(corrected IN (0,1)),
  -- B1-P1-1 修复：V3.1 §3/§4 状态机 ACTIVE/DRAFT/BROKEN/RESTORED/REPLACED，确认后才激活
  -- confidence/confirmed_by/confirmed_at 亦为 V3.1 §3 声明字段
  confidence REAL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','BROKEN','RESTORED','REPLACED')),
  confirmed_by INTEGER REFERENCES sys_user(id), confirmed_at TEXT,
  created_by INTEGER REFERENCES sys_user(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- B1-P1-1 修复：一条记录可对应多份来源文件（多来源），故去除 (target_table,target_pk,target_field) 三列唯一约束；
-- 仅对 ACTIVE 链接保持字段级唯一，DRAFT/BROKEN/REPLACED 允许并存，避免重复建链但支持来源替换历史。
CREATE UNIQUE INDEX uq_link_active_field ON data_link(target_table, target_pk, target_field) WHERE status='ACTIVE';
CREATE INDEX idx_link_target ON data_link(target_table, target_pk);
CREATE INDEX idx_link_file ON data_link(file_id);

CREATE TABLE data_link_event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id INTEGER REFERENCES data_link(id),
  -- B1-P1-2 修复：V3.1 §3 完整动作集 + client_ip
  action TEXT NOT NULL CHECK(action IN ('CREATE','CONFIRM','EDIT','OPEN','BREAK','RESTORE','REPLACE','EXPORT')),
  actor INTEGER REFERENCES sys_user(id), role TEXT,
  ts TEXT NOT NULL DEFAULT (datetime('now')), client_ip TEXT, detail TEXT
);
CREATE INDEX idx_link_event_link ON data_link_event(link_id);

CREATE TABLE link_rule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL,
  target_table TEXT NOT NULL,
  field_mappings TEXT NOT NULL DEFAULT '{}',
  -- B1-P1-2 修复：V3.1 §3 anchor_priority（锚点优先级）
  anchor_priority TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  project_id INTEGER REFERENCES project(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_link_rule_doc ON link_rule(doc_type);

-- ---------- 组 K：V3.2 手写体截图审核（4 张，CR-05 取并集） ----------

CREATE TABLE review_task (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER REFERENCES import_batch(id),
  file_id INTEGER REFERENCES doc_file(id),
  page_id INTEGER REFERENCES doc_page(id),
  anchor_id INTEGER REFERENCES doc_anchor(id),
  target_table TEXT, target_field TEXT, target_pk INTEGER,
  trigger_reason TEXT NOT NULL CHECK(trigger_reason IN ('VALIDATION_FAIL','MISSING','HANDWRITING','LOW_CONF')),
  trigger_detail TEXT,
  ocr_value TEXT, ocr_confidence REAL,
  locate_level TEXT CHECK(locate_level IN ('C3','C2','C1','C0')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CLAIMED','ENTERED','REJECTED','CONFIRMED','SKIPPED')),
  assigned_to INTEGER REFERENCES sys_user(id),
  entered_by INTEGER REFERENCES sys_user(id),
  entered_value TEXT, entered_at TEXT,
  reviewer INTEGER REFERENCES sys_user(id),
  reject_reason TEXT,
  final_value TEXT,
  unable_to_read INTEGER NOT NULL DEFAULT 0 CHECK(unable_to_read IN (0,1)),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  claimed_at TEXT, confirmed_at TEXT, confirmed_by INTEGER REFERENCES sys_user(id),
  sla_due_at TEXT, review_sla_due_at TEXT
);
CREATE INDEX idx_review_status ON review_task(status);
CREATE INDEX idx_review_assignee ON review_task(assigned_to, status);
CREATE INDEX idx_review_sla ON review_task(sla_due_at);

CREATE TABLE review_crop (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES review_task(id) ON DELETE CASCADE,
  crop_version INTEGER NOT NULL,
  image_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bbox_norm TEXT NOT NULL DEFAULT '[]',
  padding REAL NOT NULL DEFAULT 0,
  dpi INTEGER NOT NULL DEFAULT 200,
  mask_policy TEXT NOT NULL DEFAULT 'MASK' CHECK(mask_policy IN ('NONE','MASK','BLUR')),
  regenerate_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(task_id, crop_version)
);

CREATE TABLE review_event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES review_task(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK(action IN ('CREATE','CLAIM','ENTER','REJECT','CONFIRM','SKIP','RECROP','SLA_ESCALATE')),
  actor INTEGER REFERENCES sys_user(id), role TEXT,
  ts TEXT NOT NULL DEFAULT (datetime('now')), detail TEXT
);
CREATE INDEX idx_review_event_task ON review_event(task_id);

CREATE TABLE review_rule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL,
  target_field TEXT NOT NULL,
  conf_threshold REAL NOT NULL DEFAULT 0.85,
  trigger_enabled INTEGER NOT NULL DEFAULT 1 CHECK(trigger_enabled IN (0,1)),
  padding_strategy TEXT NOT NULL DEFAULT 'C3_CELL_10PCT',
  position_hint TEXT NOT NULL DEFAULT '',
  mask_policy TEXT NOT NULL DEFAULT 'MASK' CHECK(mask_policy IN ('NONE','MASK','BLUR')),
  approve_mode TEXT NOT NULL DEFAULT 'SINGLE' CHECK(approve_mode IN ('SINGLE','DUAL')),
  reviewer_role TEXT NOT NULL DEFAULT '',
  sla_hours INTEGER NOT NULL DEFAULT 4,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  project_id INTEGER REFERENCES project(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_review_rule_lookup ON review_rule(doc_type, target_field, project_id);

-- ============================================================
-- 4 个视图（V1 §2.3 名称，V2/V3.2 沿用；金额单位：分）
-- 注：视图只读取业务表，绝不引用 data_link / review_task / wage_special_account
-- ============================================================

CREATE VIEW v_project_pnl AS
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
WHERE p.deleted_at IS NULL;

CREATE VIEW v_target_vs_actual AS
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
WHERE t.status='生效';

CREATE VIEW v_cashflow_month AS
SELECT project_id, period,
       SUM(inflow) AS inflow, SUM(outflow) AS outflow, SUM(net) AS net
FROM (
  SELECT project_id, period, inflow, outflow, net FROM cashflow_plan
  UNION ALL
  SELECT project_id, period, inflow, outflow, net FROM cashflow_actual
)
GROUP BY project_id, period;

CREATE VIEW v_ar_aging AS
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
WHERE i.invoice_date IS NOT NULL;

-- ============================================================
-- 字典初始化
-- ============================================================
INSERT INTO data_source_dict(code,label,can_export,purge_policy,badge) VALUES
 ('REAL_SCAN','真实扫描件',1,'KEEP',''),
 ('REAL_MANUAL','真实人工录入',1,'KEEP',''),
 ('SIMULATED','模拟数据',0,'PURGE_BY_BATCH','模拟');

-- ============================================================
-- B1-P2-2 / B2-P1-2 修复：校验规则与审核阈值落表（消除代码层 0.85 魔法数）
-- 这些是配置/规则种子，不是业务假数据；业务表仍保持 0 行（验收官 B1-9 口径）
-- ============================================================
INSERT INTO validation_rule (doc_type, field_name, rule_type, severity, conf_threshold, message) VALUES
 ('measure_bill','total_cents','SUM_EQUAL','BLOCK',NULL,'合计≠分项之和（分）'),
 ('measure_bill','qty','NOT_EXCEED_CONTRACT','BLOCK',NULL,'累计报量超合同量'),
 ('measure_bill','amount_cents','POSITIVE_AMOUNT','BLOCK',NULL,'金额为负'),
 ('measure_bill','*','LOW_CONFIDENCE','WARN',0.85,'字段置信度低于阈值'),
 ('measure_bill','*','MISSING_FIELD','WARN',NULL,'必填字段缺失'),
 ('labor_payroll','net_cents','PAYROLL_EQUAL','BLOCK',NULL,'应发-代扣≠实发'),
 ('labor_payroll','wbs_id','WBS_REQUIRED','BLOCK',NULL,'成本单据 wbs_id 为空'),
 ('labor_payroll','*','LOW_CONFIDENCE','WARN',0.85,'字段置信度低于阈值');

INSERT INTO review_rule (doc_type, target_field, conf_threshold, approve_mode, sla_hours) VALUES
 ('*','*',0.85,'SINGLE',4),
 ('labor_payroll','*',0.85,'DUAL',4);

