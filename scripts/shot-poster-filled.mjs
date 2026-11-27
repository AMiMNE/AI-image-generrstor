// 走一遍「识别并填入」，把海报面板填好后的样子截图
import path from 'node:path';
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9235';
const APP = process.env.APP || 'http://127.0.0.1:8790/';
const IMG = path.resolve('data/products/apple.jpg');
const OUT = path.resolve('out/poster-filled.png');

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
    await new Promise((r) => setTimeout(r, 300));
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
await waitFor("document.querySelector('#state-1').textContent === '已完成'");

await ev("document.querySelector('#poster-toggle').click()");
await waitFor("document.querySelector('#recognize-status').textContent.includes('识别')");
await new Promise((r) => setTimeout(r, 500));
await ev("document.querySelector('#btn-recognize').click()");
await new Promise((r) => setTimeout(r, 2000));

// 滚到海报面板
await ev("document.querySelector('#poster-panel').scrollIntoView({ block: 'center' })");
await new Promise((r) => setTimeout(r, 400));

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
fs.writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));
console.log('screenshot:', OUT);
ws.close();
