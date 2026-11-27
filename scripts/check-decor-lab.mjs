// 检查装饰 lab 页 + 主页面回归：控制台错误、预览、模板切换、加字、开关
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9282';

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
  if (m.method === 'Runtime.exceptionThrown') {
    errors.push(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || 'unknown');
  }
  if (m.method === 'Log.entryAdded' && m.params?.entry?.level === 'error') {
    errors.push(m.params.entry.text);
  }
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
await send('Log.enable');

/* ---------- 1. lab 页 ---------- */
await send('Page.navigate', { url: 'http://127.0.0.1:8790/web/decor-lab.html' });
for (let i = 0; i < 50; i += 1) {
  await wait(200);
  if (await ev("document.querySelector('#canvas')?.classList.contains('has-preview')")) break;
}
console.log('lab 预览已出图:', await ev("document.querySelector('#canvas').classList.contains('has-preview')"));
console.log('lab meta:', await ev("document.querySelector('#render-meta').textContent"));
console.log('图源数量:', await ev("document.querySelector('#sample-select').options.length"));
console.log('模板数量:', await ev("document.querySelector('#template-select').options.length"));
console.log('样式按钮:', await ev("document.querySelectorAll('#text-styles .style-btn').length"));
const firstSrc = await ev("document.querySelector('#preview').src");

// 换模板
await ev(`(() => {
  const sel = document.querySelector('#template-select');
  sel.value = 'overlay-left-01';
  sel.dispatchEvent(new Event('change'));
})()`);
await wait(900);
const afterTpl = await ev("document.querySelector('#preview').src");
console.log('换模板后图变了:', firstSrc !== afterTpl, '| warn:', await ev("document.querySelector('#warn').textContent || '（无）'"));

// 关掉价格
await ev(`(() => {
  const el = document.querySelector('#t-price');
  el.checked = false;
  el.dispatchEvent(new Event('change'));
})()`);
await wait(700);
console.log('价格开关落到 draft:', await ev('window.__lab.draft.toggles.price'));

// 加一层字
await ev(`(() => {
  document.querySelector('#text-input').value = '当季鲜果';
  document.querySelector('#btn-add-text').click();
})()`);
await wait(900);
console.log('文字层数:', await ev('window.__lab.draft.overlay.textLayers.length'), '| 热区数:', await ev("document.querySelectorAll('#overlay-layer .text-proxy').length"));

// 清空商品名：看装饰块是否跟着消失（hideWhenEmpty 生效则 warn 会多一条 empty text，且画面变化）
await ev(`(() => {
  const el = document.querySelector('#c-title');
  el.value = '';
  el.dispatchEvent(new Event('input'));
})()`);
await wait(700);
console.log('清空商品名后 warn:', await ev("document.querySelector('#warn').textContent || '（无）'"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/decor-lab.png', Buffer.from(shot.result.data, 'base64'));

/* ---------- 2. 主页面回归 ---------- */
await send('Page.navigate', { url: 'http://127.0.0.1:8790/' });
for (let i = 0; i < 40; i += 1) {
  await wait(200);
  if (await ev('Boolean(window.__studio && window.__studio.config)')) break;
}
console.log('\n主页面 config 载入:', await ev('Boolean(window.__studio?.config)'));
console.log('主页面 decor-core 生效（模板下拉有项）:', await ev("document.querySelector('#template-select').options.length"));
console.log('AI 标识勾选状态 与 draft 一致:', await ev("document.querySelector('#show-ai-label').checked === window.__studio.draft.aiLabel"));
await ev("document.querySelector('#btn-open-decor').click()");
await wait(600);
console.log('装饰弹窗打开:', await ev("document.querySelector('#decor-modal').open === true"));

console.log('\n控制台错误:', errors.length ? errors : '无 ✅');
ws.close();
