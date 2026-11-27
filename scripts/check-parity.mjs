// 核对 lab 与主页面功能一致性，并验证主页面新加的排版大小滑杆
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9342';
const list = await (await fetch(`${DEBUG}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
    return;
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params?.exceptionDetails?.exception?.description || 'err');
};
const send = (method, params = {}) =>
  new Promise((r) => {
    const mid = ++id;
    pending.set(mid, r);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');

/* ---------- 主页面 ---------- */
await send('Page.navigate', { url: 'http://127.0.0.1:8790/' });
for (let i = 0; i < 40; i += 1) {
  await wait(200);
  if (await ev('Boolean(window.__studio?.config)')) break;
}
const samples = await (await fetch('http://127.0.0.1:8790/api/ai/samples')).json();
const job = samples.data.find((s) => s.kind === 'job') || samples.data[0];
await ev(`(() => {
  const st = window.__studio;
  st.draft.aiImage = { path: '${job.path}', provider: 'mock', model: 'mock', seed: 1 };
  st.draft.aiImages = { '1:1': '${job.path}' };
  st.draft.copy = { title: '富硒西瓜', originLabel: '宁夏 · 中卫', price: '¥ 39.9', subtitle: '沙地直发', points: ['脆甜多汁'], badge: '现摘现发' };
  return true;
})()`);
await ev("document.querySelector('#btn-open-decor').click()");
await wait(1800);

const checks = {
  文字排布下拉: "document.querySelector('#template-select').options.length",
  整图外框下拉: "document.querySelector('#frame-select').options.length",
  尺寸tab: "document.querySelectorAll('#size-tabs .tab').length",
  三个显隐开关: "['#show-badge','#show-points','#show-price'].every(s => document.querySelector(s))",
  AI标识开关: "Boolean(document.querySelector('#show-ai-label'))",
  加字输入与按钮: "Boolean(document.querySelector('#text-input') && document.querySelector('#btn-add-text'))",
  图层列表: "Boolean(document.querySelector('#text-layers'))",
  单层样式面板: "Boolean(document.querySelector('#layer-style'))",
  排版大小两个滑杆: "Boolean(document.querySelector('#layout-panel') && document.querySelector('#layout-text'))",
  对比原图按钮: "Boolean(document.querySelector('#btn-compare'))",
};
for (const [name, expr] of Object.entries(checks)) {
  console.log(`${name}: ${await ev(expr)}`);
}

// 拖滑杆 → draft.layout + 重排
await ev(`(() => {
  const p = document.querySelector('#layout-panel');
  p.value = '0.8';
  p.dispatchEvent(new Event('input', { bubbles: true }));
  const t = document.querySelector('#layout-text');
  t.value = '1.2';
  t.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(1200);
console.log('draft.layout =', await ev('JSON.stringify(window.__studio.draft.layout)'));
console.log('标签显示 =', await ev("document.querySelector('#layout-panel-val').textContent + ' / ' + document.querySelector('#layout-text-val').textContent"));
console.log('预览 =', await ev("document.querySelector('#render-meta').textContent"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/main-layout-slider.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
