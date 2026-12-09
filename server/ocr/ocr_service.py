# -*- coding: utf-8 -*-
"""
T04 本地 OCR HTTP 服务：RapidOCR 3.x (ONNXRuntime, CPU)
启动：python server/ocr/ocr_service.py
接口：GET /health       -> {"ok":true,"engine":"RapidOCR","model":...,"python":...}
      POST /ocr         -> {"engine":...,"model":...,"items":[{"text","bbox","confidence","page","line","header"}]}
说明：
- 坐标归一化到 0~1（v_project 链接锚点口径）；原图像素尺寸随响应返回，便于偏差核对。
- 识别只产候选，不写业务库；confidence 供 B3 低置信必填 / B9 触发四类判定使用。
"""
import json, os, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ENGINE = "RapidOCR"
MODEL = "PP-OCRv6-ONNX"   # 实测 RapidOCR 3.10.0 默认 det/rec 均为 PP-OCRv6_small + cls_mobile
_engine = None
_error = None

def load_engine():
    global _engine, _error
    try:
        from rapidocr import RapidOCR
        _engine = RapidOCR()
        _error = None
    except Exception as e:  # 不吞错误，明确记录
        _error = f"{type(e).__name__}: {e}"
        _engine = None

def _extract(raw):
    """把 RapidOCR 多种返回形态统一成 [{box,text,score}]；box 为 4 角点。"""
    if raw is None:
        return []
    # 新版 3.x: engine(img) 返回 RapidOCRResult 对象，含 .boxes / .txts / .scores
    if hasattr(raw, 'boxes') and hasattr(raw, 'txts'):
        boxes = raw.boxes
        txts = raw.txts
        scores = getattr(raw, 'scores', [1.0] * len(txts))
        return list(zip(boxes, txts, scores))
    # 旧版 / tuple: (result, elapse)，result = [[box,text,score], ...]
    if isinstance(raw, tuple):
        raw = raw[0]
    try:
        return [x for x in raw if isinstance(x, (list, tuple)) and len(x) >= 3]
    except TypeError:
        return []

def _bbox(box, w, h):
    """4 角点 -> 归一化 [x1,y1,x2,y2]；非 4 角点按数值对解析。"""
    try:
        pts = [tuple(map(float, p)) for p in box]
    except (TypeError, ValueError):
        return [0.0, 0.0, 0.0, 0.0]
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    x1, x2 = min(xs), max(xs); y1, y2 = min(ys), max(ys)
    if w > 0 and h > 0 and (x2 > 1 or y2 > 1):  # 像素坐标才归一化
        return [round(x1 / w, 5), round(y1 / h, 5), round(x2 / w, 5), round(y2 / h, 5)]
    return [round(x1, 5), round(y1, 5), round(x2, 5), round(y2, 5)]

class H(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("[ocr] " + (fmt % args) + "\n")

    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"ok": _engine is not None, "engine": ENGINE, "model": MODEL,
                             "error": _error, "python": sys.version.split()[0]})
        else:
            self._send(404, {"error": "NOT_FOUND"})

    def do_POST(self):
        if self.path != "/ocr":
            return self._send(404, {"error": "NOT_FOUND"})
        if _engine is None:
            return self._send(503, {"error": "ENGINE_UNAVAILABLE", "detail": _error})
        n = int(self.headers.get("Content-Length", 0))
        payload = json.loads(self.rfile.read(n) or b"{}")
        image = payload.get("image_path")
        if not image or not os.path.exists(image):
            return self._send(400, {"error": "IMAGE_NOT_FOUND", "path": image})
        try:
            from PIL import Image
            with Image.open(image) as im:
                w, h = im.size
            raw = _engine(image)
            rows = _extract(raw)
            items = []
            for idx, (box, text, score) in enumerate(rows, 1):
                items.append({
                    "text": str(text), "confidence": float(score),
                    "bbox": _bbox(box, w, h),
                    "page": 1, "line": idx, "header": ""
                })
            self._send(200, {"engine": ENGINE, "model": MODEL,
                             "image_size": [w, h], "items": items, "tables": []})
        except Exception as e:
            self._send(500, {"error": "OCR_FAILED", "detail": f"{type(e).__name__}: {e}"})

if __name__ == "__main__":
    load_engine()
    if _engine is None:
        print("[ocr] WARNING: engine not loaded ->", _error, file=sys.stderr)
    port = int(os.environ.get("OCR_PORT", 8899))
    print(f"[ocr] listening on 127.0.0.1:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
