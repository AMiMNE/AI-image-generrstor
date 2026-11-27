// 验证两页的「这一层的字」面板：选中、填充、边框、背景、字体
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9312';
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

/* ---------- 1. lab ---------- */
await send('Page.navigate', { url: 'http://127.0.0.1:8790/web/decor-lab.html' });
for (let i = 0; i < 50; i += 1) {
  await wait(200);
  if (await ev("document.querySelector('#canvas')?.classList.contains('has-preview')")) break;
}
console.log('[lab] 预置样式按钮已移除:', await ev("!document.querySelector('#text-styles')"));
await ev(`(() => {
  document.querySelector('#text-input').value = '当季鲜果';
  document.querySelector('#btn-add-text').click();
})()`);
await wait(1200);
console.log('[lab] 面板出现:', await ev("!document.querySelector('#layer-style').hidden"));
console.log('[lab] 字体下拉:', await ev("[...document.querySelectorAll('#layer-style .ls-font option')].map(o=>o.textContent).join('/')"));

await ev("document.querySelector('#layer-style .ls-swatch').click()");
await wait(500);
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-bw');
  el.value = '4';
  el.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(500);
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-bg');
  el.value = 'dark';
  el.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await wait(600);
console.log('[lab] 层字段:', await ev("JSON.stringify((({color,border,bg})=>({color,border,bg}))(window.__lab.draft.overlay.textLayers[0]))"));
const shot1 = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/lab-layer-final.png', Buffer.from(shot1.result.data, 'base64'));

/* ---------- 2. 主页面 ---------- */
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
await wait(1500);
await ev(`(() => {
  document.querySelector('#text-input').value = '今日特价';
  document.querySelector('#btn-add-text').click();
  return true;
})()`);
await wait(1500);
console.log('[主页面] 面板出现:', await ev("!document.querySelector('#layer-style').hidden"));
console.log('[主页面] 新层自动选中:', await ev('Boolean(window.__studio.selLayerId)'));
await ev("document.querySelectorAll('#layer-style .ls-swatch')[2].click()");
await wait(800);
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-size');
  el.value = '48';
  el.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(900);
console.log('[主页面] 层字段:', await ev("JSON.stringify((({color,size})=>({color,size}))(window.__studio.draft.overlay.textLayers[0]))"));
console.log('[主页面] 预览渲染:', await ev("document.querySelector('#render-meta').textContent"));
const shot2 = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/main-layer-final.png', Buffer.from(shot2.result.data, 'base64'));

console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
