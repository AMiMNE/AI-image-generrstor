// 验证「图上要写的字」四个输入框默认为空、placeholder 显示默认值
const DEBUG = process.env.CDP || 'http://127.0.0.1:9228';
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
  await new Promise((r) => setTimeout(r, 250));
  if (await ev("Boolean(document.querySelector('#f-price'))")) break;
}

for (const sel of ['#slogan', '#f-title', '#f-origin', '#f-price']) {
  const value = await ev(`document.querySelector('${sel}').value`);
  const ph = await ev(`document.querySelector('${sel}').placeholder`);
  console.log(`${sel} | value=${JSON.stringify(value)} | placeholder=${ph}`);
}

const dump = "JSON.stringify(window.__studio?.draft?.copy ?? null)";
console.log('初始 draft.copy =', await ev(dump));

await ev("(() => { const s = document.querySelector('#f-price'); s.value='¥ 99'; s.dispatchEvent(new Event('input')); })()");
console.log('输入价格后 draft.copy =', await ev(dump));

await ev("(() => { const s = document.querySelector('#f-price'); s.value=''; s.dispatchEvent(new Event('input')); })()");
console.log('清空价格后 draft.copy =', await ev(dump));
ws.close();
