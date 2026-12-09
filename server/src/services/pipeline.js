'use strict';
const db = require('../db');
const filestore = require('./filestore');
const ocr = require('./ocr');
const validation = require('./validation');

// 7 步识别流水线（V2 §5.2）
// 1 上传登记 2 分类 3 预处理 4 识别 5 字段映射 6 规则校验 7 入暂存区
const STEPS = ['UPLOAD', 'CLASSIFY', 'PREPROCESS', 'RECOGNIZE', 'MAP', 'VALIDATE', 'STAGE'];

// B2-P2-2 修复：doc_type → 物理表名映射（避免把 doc_type 当 target_table 写入暂存区）
const TARGET_TABLE = {
  measure_bill: 'measure_bill', contract: 'contract', labor_payroll: 'labor_payroll',
  labor_attendance: 'labor_attendance', settlement: 'settlement',
  material_purchase: 'material_purchase', employee_id: 'employee_id_scan',
  UNCLASSIFIED: 'staging_record'
};
function targetTableOf(docType) { return TARGET_TABLE[docType] || docType; }

const log = [];
function trace(jobId, step, status, detail) { log.push({ jobId, step, status, detail, ts: new Date().toISOString() }); }

function classify(name, hint) {
  const n = (name || '').toLowerCase();
  if (hint) return hint;
  if (/报量|工程量|measure/.test(n)) return 'measure_bill';
  if (/合同|contract/.test(n)) return 'contract';
  if (/工资|薪资|payroll/.test(n)) return 'labor_payroll';
  if (/考勤|attendance/.test(n)) return 'labor_attendance';
  if (/结算|settle/.test(n)) return 'settlement';
  if (/采购|入库|purchase/.test(n)) return 'material_purchase';
  if (/身份证|证件|id[-_]?card|\bid\b/.test(n)) return 'employee_id';
  return 'UNCLASSIFIED'; // 判不准进待人工分类
}

// 字段映射：按 ocr items 映射到候选单据（骨架实现；模板细化在 B3）
function mapFields(items, docType) {
  const fields = items.map(it => ({ name: it.field || it.text, value: it.text, bbox: it.bbox, confidence: it.confidence, page: it.page, line: it.line, header: it.header }));
  const out = { doc_type: docType, fields, items: [], total_cents: null };
  if (docType === 'measure_bill') {
    const isTotal = (i) => /合计|总计|小计/.test(i.text || '');
    out.total_cents = items.find(isTotal)?.amount_cents ?? null;
    out.items = items.filter(i => i.amount_cents != null && !isTotal(i))
      .map(i => ({ wbs_code: i.wbs_code || null, qty: i.qty || null, unit_price_cents: i.unit_price_cents || null, amount_cents: i.amount_cents }));
    if (out.total_cents == null && out.items.length) out.total_cents = out.items.reduce((a,i)=>a+(i.amount_cents||0),0);
  }
  return out;
}

async function run(buffer, originalName, opts = {}) {
  const jobId = 'JOB-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  const result = { job_id: jobId, steps: [], status: 'RUNNING' };
  try {
    // 1 上传登记
    const stored = filestore.put(buffer, originalName, { doc_type: opts.docType || null, data_source: opts.dataSource || 'REAL_SCAN' });
    trace(jobId, 'UPLOAD', 'OK', `hash=${stored.file.file_hash_sha256} dedup=${stored.dedup}`);
    result.file = stored.file; result.dedup = stored.dedup;

    // 2 分类
    const docType = classify(originalName, opts.docType);
    trace(jobId, 'CLASSIFY', 'OK', docType);
    result.doc_type = docType;

    // 3 预处理（骨架：登记页数与尺寸，图像增强交由 OCR 服务内部处理）
    trace(jobId, 'PREPROCESS', 'OK', `bytes=${buffer.length}`);
    result.preprocess = { bytes: buffer.length, pages: stored.file.page_count };

    // 4 识别
    let ocrResult;
    if (opts.mockItems) {
      ocrResult = { engine: 'PIPELINE_SKELETON', model: 'MOCK_FOR_SELFTEST', items: opts.mockItems };
      trace(jobId, 'RECOGNIZE', 'MOCK', '使用骨架自测样例，非真实 OCR');
    } else {
      ocrResult = await ocr.recognize(pathInRepo(stored.file.stored_path), docType);
      trace(jobId, 'RECOGNIZE', 'OK', ocrResult.engine);
    }
    result.ocr = { engine: ocrResult.engine, model: ocrResult.model, item_count: (ocrResult.items || []).length };

    // B2-P2-1 修复：同一文件（内容哈希）重复上传时复用已有 OCR 任务与暂存候选，
    // 不重复建 job / staging（V3.1 §8 复用 doc_file，链接不重复创建）
    const existing = db.db.prepare(
      `SELECT j.id AS job_id, s.id AS staging_id, s.status AS staging_status FROM ocr_job j
       JOIN staging_record s ON s.job_id=j.id
       WHERE j.file_id=? AND j.doc_type=? AND j.status='SUCCEEDED' AND s.status IN ('PENDING','BLOCKED')
       ORDER BY j.id LIMIT 1`
    ).get(stored.file.id, docType);
    // mock 自测每次传不同候选样例，即使同 buffer 也应重跑校验，故不复用
    if (existing && opts.forceNew !== true && !opts.mockItems) {
      result.ocr.job_db_id = existing.job_id;
      result.staging_id = existing.staging_id;
      result.reused = true;
      trace(jobId, 'RECOGNIZE', 'REUSE', `job=${existing.job_id} staging=${existing.staging_id}`);
      result.candidate = JSON.parse(db.db.prepare('SELECT candidate_json FROM staging_record WHERE id=?').get(existing.staging_id).candidate_json);
      result.staging_status = existing.staging_status;
      // N3：BLOCKED 单据重复上传必须复用同一待裁定候选，不能伪装成正常 STAGED。
      result.status = existing.staging_status === 'BLOCKED' ? 'BLOCKED' : 'STAGED';
      result.steps = log.filter(x => x.jobId === jobId);
      return result;
    }

    // 识别任务登记（staging_record.job_id 外键指向 ocr_job.id）
    const jobIns = db.db.prepare(`INSERT INTO ocr_job (file_id, doc_type, engine, model_version, status, started_at, finished_at)
      VALUES (?,?,?,?,?,?,?)`)
      .run(stored.file.id, docType, ocrResult.engine, ocrResult.model, 'SUCCEEDED', new Date().toISOString(), new Date().toISOString());
    const jobDbId = Number(jobIns.lastInsertRowid);
    result.ocr.job_db_id = jobDbId;

    // 5 字段映射
    const candidate = mapFields(ocrResult.items || [], docType);
    trace(jobId, 'MAP', 'OK', `fields=${candidate.fields.length}`);

    // 6 规则校验
    const v = validation.validate(docType, candidate, opts.validationCtx || {});
    trace(jobId, 'VALIDATE', v.blocked ? 'BLOCKED' : 'OK', JSON.stringify(v.summary));
    result.validation = v;

    // 7 入暂存区（仅候选，不写业务库）
    // B2-P1-1 修复：硬拦截落库为 BLOCKED（待人工裁定），禁止被当作 PENDING 正常候选确认入账
    const ins = db.db.prepare(`INSERT INTO staging_record (job_id,target_table,candidate_json,status) VALUES (?,?,?,?)`)
      .run(jobDbId, targetTableOf(docType), JSON.stringify(candidate), v.blocked ? 'BLOCKED' : 'PENDING');
    result.staging_id = Number(ins.lastInsertRowid);
    trace(jobId, 'STAGE', 'OK', `staging_id=${result.staging_id}`);
    result.candidate = candidate;
    result.status = v.blocked ? 'BLOCKED' : 'STAGED';
  } catch (e) {
    result.status = 'ERROR'; result.error = { code: e.code || e.name, message: e.message };
    trace(jobId, 'ERROR', 'FAIL', e.message);
    // B2-P2-4 修复：OCR 失败清理「有文件、无任务」的孤儿 doc_file，并写审计
    try {
      if (result.file && result.file.id && !result.ocr?.job_db_id) {
        const used = db.db.prepare('SELECT count(*) c FROM ocr_job WHERE file_id=?').get(result.file.id).c;
        if (!used) {
          // 物理副本保留在仓库（SHA 内容寻址，可供重传复用），仅删元数据孤儿行
          db.db.prepare('DELETE FROM doc_file WHERE id=?').run(result.file.id);
          result.orphan_cleaned = true;
        }
      }
      db.audit({ user: 'SYSTEM', action: 'OCR_FAIL', entity: 'ocr_job', entity_id: jobId, status: 'ERROR', reason: e.message });
    } catch (_) { /* 清理/审计失败不掩盖主错误 */ }
  }
  result.steps = log.filter(x => x.jobId === jobId);
  return result;
}

function pathInRepo(rel) { return require('node:path').join(configRoot(), rel); }
function configRoot() { return require('../config').ROOT; }

function candidateJSON(stagingId) {
  const row = db.db.prepare('SELECT * FROM staging_record WHERE id=?').get(stagingId);
  if (!row) return null;
  return { id: row.id, job_id: row.job_id, target_table: row.target_table, status: row.status,
    candidate: JSON.parse(row.candidate_json), confirmer: row.confirmer, confirmed_at: row.confirmed_at };
}

// T11 纠错留痕：记录前后值与确认人，同时写审计
// B2-P1-3 修复：confirmer 接收已鉴权的 user 对象（不再允许客户端自报确认人）
function correct(stagingId, fieldName, beforeValue, afterValue, user, reason) {
  const u = user && typeof user === 'object' ? user : { id: user ?? null, name: 'ANONYMOUS' };
  return db.transaction(() => {
    db.db.prepare(`INSERT INTO correction_log (staging_id,field_name,ocr_value,before_value,after_value,reason,confirmer,confirmer_id) VALUES (?,?,?,?,?,?,?,?)`)
      .run(stagingId, fieldName, beforeValue, beforeValue, afterValue, reason || null, u.name || 'ANONYMOUS', u.id ?? null);
    db.audit({ user_id: u.id ?? null, user: u.name || 'ANONYMOUS', action: 'FIELD_CORRECT', entity: 'staging_record', entity_id: String(stagingId), reason: `${fieldName}: ${beforeValue} -> ${afterValue}` });
    return db.db.prepare('SELECT * FROM correction_log WHERE staging_id=? ORDER BY id DESC').all(stagingId);
  });
}

module.exports = { run, candidateJSON, correct, classify, targetTableOf, STEPS };
