// 截一张「推荐组合」填入后的第 2 步
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9270';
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
await send('Page.navigate', { url: 'http://127.0.0.1:8790/' });
await new Promise((r) => setTimeout(r, 2500));
await ev("document.querySelector('#btn-recombo').click()");
await new Promise((r) => setTimeout(r, 500));
await ev("document.querySelector('#step-2').scrollIntoView({ block: 'start' })");
await new Promise((r) => setTimeout(r, 400));
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/recombo.png', Buffer.from(shot.result.data, 'base64'));
console.log('截图完成 out/recombo.png');
ws.close();
