'use strict';
const TOKEN = 'b1-dev-token';

async function loadHealth() {
  const raw = document.getElementById('raw');
  const kpis = document.getElementById('kpis');
  try {
    const res = await fetch('/health');
    const data = await res.json();
    raw.textContent = JSON.stringify(data, null, 2);
    kpis.innerHTML = [
      ['服务状态', data.status, data.status === 'ok'],
      ['表数量', data.tables, data.tables === 75],
      ['视图数', data.views, data.views === 4],
      ['WAL 模式', data.journal_mode, data.journal_mode === 'wal'],
      ['外键开关', data.foreign_keys, data.foreign_keys === 1]
    ].map(([k, v, ok]) => `<div class="kpi">${k}<b class="${ok ? 'ok' : 'bad'}">${v}</b></div>`).join('');
  } catch (e) {
    raw.textContent = '连接失败：' + e.message;
  }
}

async function loadAuth() {
  const box = document.getElementById('auth');
  const denied = await fetch('/api/demo');
  const allowed = await fetch('/api/demo', { headers: { Authorization: `Bearer ${TOKEN}` } });
  box.textContent = `无令牌 -> HTTP ${denied.status}（应为 403）\n带令牌 -> HTTP ${allowed.status}（应为 200）`;
}

document.getElementById('refresh').addEventListener('click', () => { loadHealth(); loadAuth(); });
loadHealth();
loadAuth();
