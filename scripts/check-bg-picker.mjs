// 验证背景：透明选项 + 自由选色
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9322';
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
await wait(1200);
console.log('背景选项:', await ev("[...document.querySelectorAll('#layer-style .ls-bg option')].map(o=>o.value+':'+o.textContent).join(' | ')"));
console.log('背景色板数量:', await ev("document.querySelectorAll('#layer-style .ls-bg-swatches .ls-swatch').length"));

// 选「透明」
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-bg');
  el.value = 'transparent';
  el.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await wait(800);
console.log('选透明后 bg =', await ev("window.__lab.draft.overlay.textLayers[0].bg"), '| 自定义区隐藏:', await ev("document.querySelector('#layer-style .ls-bg-custom').hidden"));

// 点背景色板（黄）
await ev("document.querySelectorAll('#layer-style .ls-bg-swatches .ls-swatch')[4].click()");
await wait(800);
console.log('点色板后 bg =', await ev("window.__lab.draft.overlay.textLayers[0].bg"), '| 模式 =', await ev("document.querySelector('#layer-style .ls-bg').value"));

// 不透明度拉到 0.2
await ev(`(() => {
  const el = document.querySelector('#layer-style .ls-bg-alpha');
  el.value = '0.2';
  el.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(800);
console.log('调不透明度后 bg =', await ev("window.__lab.draft.overlay.textLayers[0].bg"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/lab-bg-final.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
