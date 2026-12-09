'use strict';
// B2-P1-4 修复：统一 OCR 服务启动入口，自动探测「已安装 rapidocr 的解释器」，
// 消除「默认 python 装不上、只有隐藏 3.13 能跑」的不可复现问题。
// 用法：node scripts/start_ocr.js   （可选环境变量 OCR_PYTHON 指定解释器）
const { spawnSync, spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'server', 'ocr', 'ocr_service.py');
const PROBE = 'import rapidocr, onnxruntime';

function candidates() {
  const list = [];
  if (process.env.OCR_PYTHON) list.push(process.env.OCR_PYTHON);
  list.push('python', 'python3', 'py');
  // 本机 WorkBuddy 托管 Python（仅作为发现线索，不作为唯一依赖）
  const base = path.join(process.env.USERPROFILE || process.env.HOME || '', '.workbuddy', 'binaries', 'python', 'versions');
  if (fs.existsSync(base)) {
    for (const v of fs.readdirSync(base)) {
      const exe = path.join(base, v, 'python.exe');
      if (fs.existsSync(exe)) list.push(exe);
    }
  }
  // py -3.13 形式
  list.push(null); // 占位：py -3.x 探测在下方单独处理
  return list;
}

function probe(py) {
  if (py === null) {
    for (const v of ['3.13', '3.12', '3.11', '3.10']) {
      const r = spawnSync('py', [`-${v}`, '-c', PROBE], { encoding: 'utf8', timeout: 20000 });
      if (r.status === 0) return { cmd: 'py', argsPrefix: [`-${v}`] };
    }
    return null;
  }
  const r = spawnSync(py, ['-c', PROBE], { encoding: 'utf8', timeout: 20000 });
  if (r.status === 0) return { cmd: py, argsPrefix: [] };
  return null;
}

function findInterpreter() {
  for (const py of candidates()) {
    const found = probe(py);
    if (found) return found;
  }
  return null;
}

const chosen = findInterpreter();
if (!chosen) {
  console.error('[start_ocr] 未找到已安装 rapidocr 的 Python 解释器。');
  console.error('            请先执行：py -3.13 -m pip install -r server/ocr/requirements.txt -i https://mirrors.aliyun.com/pypi/simple/');
  console.error('            或以 OCR_PYTHON=<python路径> node scripts/start_ocr.js 指定。');
  process.exit(2);
}
console.log(`[start_ocr] interpreter=${chosen.cmd} ${chosen.argsPrefix.join(' ')} script=${SCRIPT}`);
const child = spawn(chosen.cmd, [...chosen.argsPrefix, SCRIPT], { stdio: 'inherit', cwd: ROOT });
child.on('exit', (code) => process.exit(code ?? 0));
