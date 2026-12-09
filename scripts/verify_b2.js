'use strict';
// B2 自检：SHA-256 去重 / 带坐标 JSON / 候选明细 / 硬拦截 / 纠错留痕
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../server/src/config');
const filestore = require('../server/src/services/filestore');
const pipeline = require('../server/src/services/pipeline');
const validation = require('../server/src/services/validation');
const db = require('../server/src/db');

const rows = [];
function check(name, pass, evidence) { rows.push({ name, pass: !!pass, evidence }); }

(async () => {
  db.open();
  // 1 SHA-256 内容寻址去重
  const buf = Buffer.from('B2-SELFTEST-CONTENT-' + Date.now());
  const a = filestore.put(buf, 'selftest.png');
  const b = filestore.put(Buffer.from(buf), 'renamed-copy.png');
  check('同哈希二次上传去重', a.dedup === false && b.dedup === true && a.file.id === b.file.id,
    `first.dedup=${a.dedup} second.dedup=${b.dedup} id=${a.file.id}/${b.file.id}`);
  check('同哈希落盘唯一副本', fs.existsSync(path.join(config.ROOT, a.file.stored_path)),
    a.file.stored_path);

  // 2 带坐标 JSON（骨架自测样例，明确标 MOCK）
  const items = [
    { text: 'WBS-01', bbox: [0.1,0.2,0.3,0.25], confidence: 0.97, qty: 2, unit_price_cents: 10000, amount_cents: 20000 },
    { text: 'WBS-02', bbox: [0.1,0.3,0.3,0.35], confidence: 0.95, qty: 1, unit_price_cents: 30000, amount_cents: 30000 },
    { text: '合计', bbox: [0.1,0.9,0.3,0.95], confidence: 0.99, amount_cents: 50000 }
  ];
  const r = await pipeline.run(buf, 'selftest-bill.png', { mockItems: items, dataSource: 'SIMULATED', docType: 'measure_bill' });
  const hasBbox = r.candidate && r.candidate.fields.every(f => Array.isArray(f.bbox) && f.bbox.length === 4);
  check('上传测试图返回带坐标 JSON', hasBbox && r.status === 'STAGED',
    `status=${r.status} fields=${r.candidate?.fields.length}`);

  // 3 一份报量单导出候选明细 JSON
  const cand = pipeline.candidateJSON(r.staging_id);
  check('报量单候选明细 JSON', cand && cand.candidate.items.length === 2 && cand.candidate.total_cents === 50000,
    `items=${cand?.candidate.items.length} total=${cand?.candidate.total_cents}`);

  // 4 合计不平硬拦截
  const badItems = JSON.parse(JSON.stringify(items)); badItems[2].amount_cents = 99999;
  const rb = await pipeline.run(buf, 'bad-bill.png', { mockItems: badItems, dataSource: 'SIMULATED', docType: 'measure_bill' });
  check('合计不平硬拦截', rb.status === 'BLOCKED' && rb.validation.issues.some(i => i.rule_type === 'SUM_EQUAL' && i.severity === 'BLOCK'),
    `status=${rb.status} issues=${JSON.stringify(rb.validation.summary)}`);

  // 5 超合同量硬拦截
  const rv = validation.validate('measure_bill', { items: [{ qty: 30, amount_cents: 1 }], total_cents: 1 }, { contract_qty: 20 });
  check('超合同量硬拦截', rv.blocked && rv.issues.some(i => i.rule_type === 'NOT_EXCEED_CONTRACT'),
    `blocked=${rv.blocked}`);

  // 6 纠错留痕前后值与确认人（B2-P1-3：传已鉴权 user 对象，确认人不得为 null）
  const corr = pipeline.correct(r.staging_id, 'qty', '2', '3', { id: null, name: 'dev-operator' }, 'selftest');
  const c0 = corr[0];
  check('纠错留痕前后值与确认人', c0 && c0.before_value === '2' && c0.after_value === '3' && c0.confirmer === 'dev-operator',
    `before=${c0?.before_value} after=${c0?.after_value} confirmer=${c0?.confirmer}`);
  const aud = db.db.prepare("SELECT * FROM audit_log WHERE action='FIELD_CORRECT' ORDER BY id DESC LIMIT 1").get();
  check('纠错写审计', !!aud && aud.user === 'dev-operator', aud ? `audit_id=${aud.id} user=${aud.user}` : 'none');

  // 7 7 步流水线完整
  check('7 步流水线齐全', r.steps && new Set(r.steps.map(s=>s.step)).size === 7,
    r.steps?.map(s=>s.step).join('>'));

  // 8 N1（P1）：OCR 失败必须清孤儿并写 OCR_FAIL 审计（原 status='ERROR' 被 CHECK 吞掉）
  const broken = await pipeline.run(Buffer.from('NOT_AN_IMAGE_FOR_OCR_FAIL_TEST'), 'broken.png', { dataSource: 'REAL_SCAN' });
  const failAudit = db.db.prepare("SELECT * FROM audit_log WHERE action='OCR_FAIL' ORDER BY id DESC LIMIT 1").get();
  check('OCR 失败清理孤儿并写审计', broken.status === 'ERROR' && broken.orphan_cleaned === true &&
    !!failAudit && failAudit.status === 'ERROR',
    `status=${broken.status} orphan_cleaned=${broken.orphan_cleaned} audit=${failAudit?.status ?? 'none'}`);

  const w = [24, 8, 70];
  const pad = (s,n)=>String(s).padEnd(n).slice(0,n);
  console.log(pad('验收项',w[0])+'| '+pad('结果',w[1])+'| 证据');
  console.log('-'.repeat(110));
  for (const x of rows) console.log(pad(x.name,w[0])+'| '+pad(x.pass?'PASS':'FAIL',w[1])+'| '+x.evidence);
  const fail = rows.filter(x=>!x.pass).length;
  console.log('-'.repeat(110));
  console.log(`TOTAL=${rows.length} PASS=${rows.length-fail} FAIL=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SELFTEST_ERR', e); process.exit(1); });
