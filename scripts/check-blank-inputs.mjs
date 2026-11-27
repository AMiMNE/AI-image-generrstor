// 验证第2步/海报输入框默认留空 + placeholder 只是示例
const DEBUG = process.env.CDP || 'http://127.0.0.1:9229';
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
  if (await ev("Boolean(window.__studio)")) break;
}

for (const sel of ['#f-title', '#f-origin', '#f-price']) {
  console.log(`${sel} value=${JSON.stringify(await ev(`document.querySelector('${sel}').value`))} placeholder=${await ev(`document.querySelector('${sel}').placeholder`)}`);
}
console.log('draft.copy =', await ev('JSON.stringify(window.__studio.draft.copy)'));

await ev("document.querySelector('#poster-toggle').click()");
await new Promise((r) => setTimeout(r, 300));
console.log('海报面板可见 =', await ev("!document.querySelector('#poster-panel').hidden"));
for (const sel of ['#p-name', '#p-origin', '#p-spec', '#p-price']) {
  console.log(`${sel} value=${JSON.stringify(await ev(`document.querySelector('${sel}').value`))}`);
}
console.log('posterCopy =', await ev('JSON.stringify(window.__studio.posterCopy)'));

// 输入后是否写入
await ev("(() => { const el = document.querySelector('#p-price'); el.value = '¥ 59'; el.dispatchEvent(new Event('input')); })()");
console.log('输入海报价格后 posterCopy =', await ev('JSON.stringify(window.__studio.posterCopy)'));
ws.close();
