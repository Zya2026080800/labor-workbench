'use strict';
const config = require('../config');

// OCR 引擎适配层：真实引擎为本地 RapidOCR HTTP 服务（T04，16:47 裁决替换 PaddleOCR）。
// 未就绪时不伪造识别结果，明确抛出 ENGINE_UNAVAILABLE；流水线骨架仍可用 mock ONLY 模式自测。

const ENGINE_URL = process.env.OCR_ENGINE_URL || 'http://127.0.0.1:8899';

async function healthy() {
  try {
    const res = await fetch(`${ENGINE_URL}/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch { return false; }
}

async function recognize(imagePath, docType) {
  const ok = await healthy();
  if (!ok) {
    const err = new Error('OCR engine unavailable at ' + ENGINE_URL);
    err.code = 'ENGINE_UNAVAILABLE';
    throw err;
  }
  const res = await fetch(`${ENGINE_URL}/ocr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image_path: imagePath, doc_type: docType || null })
  });
  if (!res.ok) {
    const err = new Error('OCR engine HTTP ' + res.status);
    err.code = 'OCR_ENGINE_HTTP_' + res.status;
    throw err;
  }
  return res.json(); // { engine, model, items:[{text,bbox,confidence,page,line,header}], tables:[...] }
}

module.exports = { healthy, recognize, ENGINE_URL };
