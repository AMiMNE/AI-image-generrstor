// 验证 HTML 文案是否都由 ui.json 驱动：改一个 key → 刷新后页面跟着变；data-t 覆盖情况
const DEBUG = process.env.CDP || 'http://127.0.0.1:9231';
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
  if (await ev('Boolean(window.__studio)')) break;
}

const total = await ev("document.querySelectorAll('[data-t]').length");
const missing = await ev(`(() => {
  const dict = window.__studio.config?.ui?.text || {};
  return Array.from(document.querySelectorAll('[data-t]'))
    .map((el) => el.dataset.t)
    .filter((k) => !(k in dict));
})()`);
console.log('data-t 元素数:', total);
console.log('JSON 里缺的 key:', JSON.stringify(missing));
console.log('页面标题:', await ev('document.title'));
console.log('第2步按钮:', await ev("document.querySelector('#btn-brief').textContent"));
console.log('模式按钮:', await ev("Array.from(document.querySelectorAll('#modes .mode')).map(b=>b.textContent).join(' | ')"));
console.log('装饰面板标题:', await ev("document.querySelector('#decor-modal h2').textContent"));
console.log('换一批 title:', await ev("document.querySelector('#btn-more-chips').title"));
ws.close();
