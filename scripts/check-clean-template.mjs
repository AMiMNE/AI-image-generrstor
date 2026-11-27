// 检查装饰面板「文字排布」下拉里是否有「无文案框」选项
const DEBUG = process.env.CDP || 'http://127.0.0.1:9236';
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
  if (await ev("document.querySelectorAll('#template-select option').length > 0")) break;
}
console.log('文字排布选项:', await ev("Array.from(document.querySelectorAll('#template-select option')).map(o=>o.value+'='+o.textContent).join(' | ')"));
console.log('默认选中:', await ev("document.querySelector('#template-select').value"));
// 切到无文案框，确认前端接受并触发预览请求（没底图时会提示）
await ev("(() => { const s=document.querySelector('#template-select'); s.value='overlay-clean-01'; s.dispatchEvent(new Event('change')); })()");
console.log('切换后 state.templateId =', await ev('window.__studio.templateId'));
ws.close();
