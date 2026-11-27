// 截一张「生图进度弹窗」的图，给人看设计效果
import path from 'node:path';
import fs from 'node:fs';

const DEBUG = 'http://127.0.0.1:9250';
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

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Page.navigate', { url: APP });
await waitFor('Boolean(window.__studio)');

const doc = await send('DOM.getDocument');
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [IMG] });
await waitFor("document.querySelector('#state-1').textContent === '已完成'", 60000);

// 直接手动把弹窗打开成「生图阶段、进度 60% 附近」，方便截图
await ev(`(() => {
  const modal = document.querySelector('#progress-modal');
  modal.hidden = false;
  document.querySelector('#progress-title').textContent = '正在画图，请稍等';
  document.querySelector('#progress-step').textContent = '把商品画进去';
  document.querySelector('#progress-pct').textContent = '58%';
  document.querySelector('#progress-bar').style.width = '58%';
  document.querySelector('#progress-hint').textContent = '可以先去忙别的，别关这个页面';
})()`);
await new Promise((r) => setTimeout(r, 700));

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
fs.writeFileSync('out/progress-modal.png', Buffer.from(shot.result.data, 'base64'));
console.log('screenshot: out/progress-modal.png');
ws.close();
