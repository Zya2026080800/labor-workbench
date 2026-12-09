'use strict';
const db = require('../db');
const config = require('../config');

// 三级校验引擎（V2 §5.3）：硬拦截 BLOCK / 软告警 WARN / 提示 INFO
// B2-P1-2 修复：规则完全以 validation_rule 表驱动；阈值来自表 confid_threshold 列，
// 不在代码里写死 0.85。BUILTIN 仅作为「该 doc_type 未配置任何规则」时的最小兜底，
// 且阈值同样从 review_rule 表 / config 默认读取。

// 成本类单据 doc_type（V3.2 §3.2「成本必须挂 WBS」）——用于 WBS_REQUIRED 规则可达性
const COST_DOC_TYPES = new Set([
  'labor_payroll', 'labor_attendance', 'material_purchase', 'material_issue',
  'machine_cost', 'expense', 'subcontract_settle'
]);

const BUILTIN = {
  measure_bill: [
    { rule_type: 'SUM_EQUAL', severity: 'BLOCK', message: '合计≠分项之和（分）' },
    { rule_type: 'NOT_EXCEED_CONTRACT', severity: 'BLOCK', message: '累计报量超合同量' },
    { rule_type: 'POSITIVE_AMOUNT', severity: 'BLOCK', message: '金额为负' },
    { rule_type: 'LOW_CONFIDENCE', severity: 'WARN', message: '字段置信度低于阈值' },
    { rule_type: 'MISSING_FIELD', severity: 'WARN', message: '必填字段缺失' }
  ],
  labor_payroll: [
    { rule_type: 'PAYROLL_EQUAL', severity: 'BLOCK', message: '应发-代扣≠实发' },
    { rule_type: 'WBS_REQUIRED', severity: 'BLOCK', message: '成本单据 wbs_id 为空' },
    { rule_type: 'LOW_CONFIDENCE', severity: 'WARN', message: '字段置信度低于阈值' }
  ]
};

function rulesFor(docType) {
  const configured = db.db.prepare(
    'SELECT rule_type,severity,expression,message,conf_threshold FROM validation_rule WHERE doc_type=? AND enabled=1'
  ).all(docType);
  // 全局规则（doc_type='*'）也纳入，便于统一阈值配置
  const global = db.db.prepare(
    "SELECT rule_type,severity,expression,message,conf_threshold FROM validation_rule WHERE doc_type='*' AND enabled=1"
  ).all();
  const merged = [...configured, ...global];
  if (merged.length) return merged;
  return BUILTIN[docType] || [];
}

// 阈值优先级：规则行 conf_threshold → review_rule(doc_type) → config 默认（唯一常量出处）
function thresholdFor(docType, rule) {
  if (rule && rule.conf_threshold != null) return Number(rule.conf_threshold);
  const rr = db.db.prepare(
    'SELECT conf_threshold FROM review_rule WHERE doc_type IN (?, \'*\') AND enabled=1 ORDER BY doc_type DESC LIMIT 1'
  ).get(docType);
  if (rr && rr.conf_threshold != null) return Number(rr.conf_threshold);
  return config.DEFAULT_CONF_THRESHOLD;
}

function validate(docType, candidate, ctx = {}) {
  const issues = [];
  const rules = rulesFor(docType);
  const has = (t) => rules.some(r => r.rule_type === t);
  const ruleOf = (t) => rules.find(r => r.rule_type === t);
  const sev = (t) => (ruleOf(t) || {}).severity || 'INFO';
  const push = (type, name, detail) => issues.push({ severity: sev(type), rule_type: type, field: name, detail });

  // 合计≠分项之和
  if (has('SUM_EQUAL') && candidate.items && candidate.total_cents != null) {
    const sum = candidate.items.reduce((a, i) => a + Math.round(i.amount_cents || 0), 0);
    if (sum !== candidate.total_cents) push('SUM_EQUAL', 'total_cents', `分项合计 ${sum} ≠ 单据合计 ${candidate.total_cents}`);
  }
  // 累计报量超合同量
  if (has('NOT_EXCEED_CONTRACT') && ctx.contract_qty != null) {
    const cum = (ctx.prior_qty || 0) + (candidate.items || []).reduce((a, i) => a + Number(i.qty || 0), 0);
    if (cum > Number(ctx.contract_qty) + 1e-6) push('NOT_EXCEED_CONTRACT', 'qty', `累计 ${cum} > 合同 ${ctx.contract_qty}`);
  }
  // 金额为负
  if (has('POSITIVE_AMOUNT')) {
    for (const it of candidate.items || []) if ((it.amount_cents || 0) < 0) push('POSITIVE_AMOUNT', 'amount_cents', `明细金额 ${it.amount_cents} < 0`);
  }
  // 工资应发-代扣=实发
  if (has('PAYROLL_EQUAL') && candidate.gross_cents != null) {
    if (candidate.gross_cents - (candidate.deduction_cents || 0) !== candidate.net_cents) {
      push('PAYROLL_EQUAL', 'net_cents', `应发 ${candidate.gross_cents} - 代扣 ${candidate.deduction_cents} ≠ 实发 ${candidate.net_cents}`);
    }
  }
  // 成本必须挂 WBS（B2-P1-2 修复：按 doc_type 判定成本类，不再依赖从未设置的 candidate.is_cost）
  if (has('WBS_REQUIRED')) {
    const isCost = candidate.is_cost === true || COST_DOC_TYPES.has(docType) || COST_DOC_TYPES.has(candidate.doc_type);
    const wbs = candidate.wbs_id ?? candidate.wbs_code ?? (candidate.fields || []).find(f => /wbs/i.test(f.name || ''))?.value;
    if (isCost && (wbs == null || wbs === '')) push('WBS_REQUIRED', 'wbs_id', '成本类单据 wbs_id 为空');
  }
  // 低置信 / 缺失字段（阈值来自表，不写死）
  const lowRule = ruleOf('LOW_CONFIDENCE');
  if (lowRule) {
    const th = ctx.conf_threshold != null ? Number(ctx.conf_threshold) : thresholdFor(docType, lowRule);
    for (const f of candidate.fields || []) if (f.confidence != null && f.confidence < th) {
      push('LOW_CONFIDENCE', f.name, `置信度 ${f.confidence} < ${th}`);
    }
  }
  if (has('MISSING_FIELD')) {
    for (const name of ctx.required_fields || []) {
      const f = (candidate.fields || []).find(x => x.name === name);
      if (!f || f.value == null || f.value === '') push('MISSING_FIELD', name, '必填字段缺失');
    }
  }

  const blocked = issues.some(i => i.severity === 'BLOCK');
  return { blocked, issues, summary: { BLOCK: issues.filter(i=>i.severity==='BLOCK').length, WARN: issues.filter(i=>i.severity==='WARN').length, INFO: issues.filter(i=>i.severity==='INFO').length } };
}

module.exports = { validate, rulesFor, thresholdFor, BUILTIN, COST_DOC_TYPES };
