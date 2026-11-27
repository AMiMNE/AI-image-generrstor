// 验证边框：无边框 ↔ 有边框 + 宽度可调
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9332';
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
await send('Page.navigate', { url: 'http://127.0.0.1:8790/web/decor-lab.html' });
for (let i = 0; i < 50; i += 1) {
  await wait(200);
  if (await ev("document.querySelector('#canvas')?.classList.contains('has-preview')")) break;
}

await ev(`(() => {
  document.querySelector('#text-input').value = '当季鲜果';
  document.querySelector('#btn-add-text').click();
})()`);
await wait(1000);
console.log('初始边框模式:', await ev("document.querySelector('#layer-style .ls-border-mode').value"),
  '| 初始 border:', await ev('JSON.stringify(window.__lab.draft.overlay.textLayers[0].border || null)'));

// 选「有边框」
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-border-mode');
  el.value = 'on';
  el.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await wait(700);
console.log('选有边框后:', await ev('JSON.stringify(window.__lab.draft.overlay.textLayers[0].border)'),
  '| 宽度区显示:', await ev("!document.querySelector('#layer-style .ls-border-custom').hidden"));

// 宽度拉到 12
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-bw');
  el.value = '12';
  el.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(700);
console.log('宽度 12 后:', await ev('JSON.stringify(window.__lab.draft.overlay.textLayers[0].border)'));

// 再选回「无边框」
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-border-mode');
  el.value = 'none';
  el.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await wait(900);
console.log('选无边框后 border =', await ev('JSON.stringify(window.__lab.draft.overlay.textLayers[0].border || null)'),
  '| 宽度区隐藏:', await ev("document.querySelector('#layer-style .ls-border-custom').hidden"),
  '| 预览:', await ev("document.querySelector('#render-meta').textContent"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/border-ui.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
