// 验证假进度弹窗：brief 阶段出现→自动消失；generate 阶段出现→完成消失
import path from 'node:path';
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9250';
const APP = process.env.APP || 'http://127.0.0.1:8792/';
const IMG = path.resolve('data/products/apple.jpg');

const list = await (await fetch(`${DEBUG}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
};
const send = (method, params = {}) =>
  new Promise((r) => {
    const mid = ++id;
    pending.set(mid, r);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
async function waitFor(expr, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await ev(expr)) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
const state = `JSON.stringify({
  hidden: document.querySelector('#progress-modal').hidden,
  title: document.querySelector('#progress-title').textContent,
  step: document.querySelector('#progress-step').textContent,
  pct: document.querySelector('#progress-pct').textContent,
  width: document.querySelector('#progress-bar').style.width,
  hint: document.querySelector('#progress-hint').textContent
})`;

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Page.navigate', { url: APP });
await waitFor('Boolean(window.__studio)');
await send('Runtime.evaluate', { expression: 'window.__studio && (window.__studio.config = window.__studio.config)' });

const doc = await send('DOM.getDocument');
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [IMG] });
await waitFor("document.querySelector('#state-1').textContent === '已完成'", 60000);
console.log('上传完成');

// --- 阶段 A：brief ---
await ev("document.querySelector('#demand').value='苹果，放到餐厅桌上'");
await ev("document.querySelector('#demand').dispatchEvent(new Event('input'))");
await ev("document.querySelector('#btn-brief').click()");
await new Promise((r) => setTimeout(r, 400));
console.log('brief 进行中:', await ev(state));
console.log('  → 加载中快照:', await ev(state));
await waitFor("document.querySelector('#progress-modal').hidden === true", 30000);
console.log('brief 结束 → 弹窗已隐藏:', await ev("document.querySelector('#progress-modal').hidden"));

// --- 阶段 B：生图（mock 实例） ---
await ev("document.querySelector('#btn-generate').click()");
await new Promise((r) => setTimeout(r, 500));
console.log('生图进行中:', await ev(state));
await new Promise((r) => setTimeout(r, 800));
console.log('  → 800ms 后:', await ev(state));
await waitFor("document.querySelector('#progress-modal').hidden === true", 120000);
console.log('生图结束 → 弹窗已隐藏:', await ev("document.querySelector('#progress-modal').hidden"));
ws.close();
