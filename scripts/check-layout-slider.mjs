// 验证 lab 页的两个滑杆：存在、能改 draft.layout、能触发重排
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9292';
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
for (let i = 0; i < 40; i += 1) {
  await wait(200);
  if (await ev("document.querySelector('#canvas')?.classList.contains('has-preview')")) break;
}

console.log('滑杆存在:', await ev("Boolean(document.querySelector('#panel-scale')) && Boolean(document.querySelector('#text-scale'))"));
console.log('初值:', await ev("document.querySelector('#panel-val').textContent + ' / ' + document.querySelector('#text-val').textContent"));
const before = await ev("document.querySelector('#preview').src");

const setRange = async (sel, value) =>
  ev(`(() => {
    const el = document.querySelector('${sel}');
    el.value = '${value}';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);

await setRange('#panel-scale', 0.7);
await wait(900);
console.log('改信息区 0.7 后 draft:', await ev('JSON.stringify(window.__lab.draft.layout)'), '| 标签:', await ev("document.querySelector('#panel-val').textContent"));
const mid = await ev("document.querySelector('#preview').src");
console.log('画面变了:', before !== mid);

await setRange('#text-scale', 1.3);
await wait(900);
const after = await ev("document.querySelector('#preview').src");
console.log('改文字 1.3 后 draft:', await ev('JSON.stringify(window.__lab.draft.layout)'), '| 画面变了:', mid !== after);

// 切到左侧版式，确认滑杆同样生效
await ev(`(() => {
  const sel = document.querySelector('#template-select');
  sel.value = 'overlay-left-01';
  sel.dispatchEvent(new Event('change'));
})()`);
await wait(900);
await setRange('#panel-scale', 1.25);
await wait(900);
console.log('左侧版式 panel=1.25 渲染:', await ev("document.querySelector('#canvas').classList.contains('has-preview')"), '| meta:', await ev("document.querySelector('#render-meta').textContent"), '| warn:', await ev("document.querySelector('#warn').textContent || '（无）'"));

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/decor-lab-scale.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
