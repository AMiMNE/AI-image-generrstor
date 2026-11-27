// 端到端验证「识别并填入」：上传 → 勾海报 → 看是否只识别不填 → 点按钮看是否填上
import path from 'node:path';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9233';
const APP = process.env.APP || 'http://127.0.0.1:8790/';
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

async function waitFor(expr, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await ev(expr)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

const readFields = `JSON.stringify({
  name: document.querySelector('#p-name').value,
  origin: document.querySelector('#p-origin').value,
  spec: document.querySelector('#p-spec').value,
  price: document.querySelector('#p-price').value,
  points: document.querySelector('#p-points').value,
  status: document.querySelector('#recognize-status').textContent
})`;

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Page.navigate', { url: APP });
await waitFor("Boolean(window.__studio)");

// 1) 上传
const doc = await send('DOM.getDocument');
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [IMG] });
const uploaded = await waitFor("document.querySelector('#state-1').textContent === '已完成'", 60000);
console.log('上传成功:', uploaded);

// 2) 勾海报（会自动识别，但不该填值）
await ev("document.querySelector('#poster-toggle').click()");
await waitFor("!document.querySelector('#poster-panel').hidden");
await waitFor("document.querySelector('#recognize-status').textContent.includes('识别')", 40000);
await new Promise((r) => setTimeout(r, 600));
console.log('勾选后（应全空）:', await ev(readFields));

// 3) 点「识别并填入」
await ev("document.querySelector('#btn-recognize').click()");
await new Promise((r) => setTimeout(r, 2500));
console.log('点按钮后（应有值）:', await ev(readFields));
ws.close();
