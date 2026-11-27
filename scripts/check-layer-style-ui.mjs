// 验证 lab 的「单层样式」：选中、填充、背景、边框、字号
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9302';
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

// 加一层字
await ev(`(() => {
  document.querySelector('#text-input').value = '当季鲜果';
  document.querySelector('#btn-add-text').click();
})()`);
await wait(1200);
console.log('图层数:', await ev('window.__lab.draft.overlay.textLayers.length'));
console.log('样式卡出现:', await ev("!document.querySelector('#layer-style-card').hidden"));
console.log('选中层:', await ev('window.__lab.selId ? "是" : "否"'));
console.log('字体下拉:', await ev("[...document.querySelectorAll('#ls-font option')].map(o => o.value).join(',')"));

// 点第一个色板（红）
await ev("document.querySelectorAll('#ls-color-swatches .swatch')[2].click()");
await wait(700);
console.log('填充色:', await ev('window.__lab.draft.overlay.textLayers[0].color'));

// 边框 4px
await ev(`(() => {
  const el = document.querySelector('#ls-bw');
  el.value = '4';
  el.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(600);
console.log('边框:', await ev('JSON.stringify(window.__lab.draft.overlay.textLayers[0].border)'));

// 背景：深色半透明
await ev(`(() => {
  const el = document.querySelector('#ls-bg');
  el.value = 'dark';
  el.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await wait(700);
console.log('背景:', await ev('window.__lab.draft.overlay.textLayers[0].bg'));

// 字号
await ev(`(() => {
  const el = document.querySelector('#ls-size');
  el.value = '52';
  el.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await wait(700);
console.log('字号:', await ev('window.__lab.draft.overlay.textLayers[0].size'));
console.log('预览图:', await ev("document.querySelector('#render-meta').textContent"), '| warn:', await ev("document.querySelector('#warn').textContent || '（无）'"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/lab-layer-style.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
