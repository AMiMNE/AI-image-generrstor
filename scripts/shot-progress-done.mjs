// 截「完成瞬间」的弹窗状态：100% + 画好了
import fs from 'node:fs';

const DEBUG = 'http://127.0.0.1:9261';
const APP = process.env.APP || 'http://127.0.0.1:8790/';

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

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: APP });
for (let i = 0; i < 40; i += 1) {
  await new Promise((r) => setTimeout(r, 200));
  if (await ev('Boolean(window.__studio)')) break;
}

await ev(`(() => {
  const modal = document.querySelector('#progress-modal');
  modal.hidden = false;
  modal.classList.add('is-done');
  document.querySelector('#progress-title').textContent = '正在画图，请稍等';
  document.querySelector('#progress-step').textContent = '画好了';
  document.querySelector('#progress-pct').textContent = '100%';
  document.querySelector('#progress-bar').style.width = '100%';
  document.querySelector('#progress-hint').textContent = '可以先去忙别的，别关这个页面';
})()`);
await new Promise((r) => setTimeout(r, 600));
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
fs.writeFileSync('out/progress-done.png', Buffer.from(shot.result.data, 'base64'));
console.log('screenshot: out/progress-done.png');
ws.close();
