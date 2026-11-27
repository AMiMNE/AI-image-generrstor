// 验证「推荐组合」：按钮在需求这一行右侧；点一次填一组、再点换一组
const DEBUG = process.env.CDP || 'http://127.0.0.1:9270';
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
  if (await ev('Boolean(window.__studio && window.__studio.config)')) break;
}

console.log('按钮存在:', await ev("Boolean(document.querySelector('#btn-recombo'))"));
console.log('按钮文字:', await ev("document.querySelector('#btn-recombo')?.textContent"));
console.log('按钮是否隐藏:', await ev("document.querySelector('#btn-recombo')?.hidden"));
console.log('和「你的需求」同一行:', await ev(`(() => {
  const label = document.querySelector('[data-t="field.demand"]').getBoundingClientRect();
  const btn = document.querySelector('#btn-recombo').getBoundingClientRect();
  return 'label.y=' + Math.round(label.y) + ' btn.y=' + Math.round(btn.y) + ' 同一行=' + (Math.abs(label.y - btn.y) < 12) + ' 按钮在右侧=' + (btn.x > label.x);
})()`));

for (let i = 1; i <= 3; i += 1) {
  await ev("document.querySelector('#btn-recombo').click()");
  await new Promise((r) => setTimeout(r, 350));
  const state = await ev(`JSON.stringify({
    demand: document.querySelector('#demand').value,
    toast: document.querySelector('#toast')?.textContent || '',
    onChips: document.querySelectorAll('#chips .chip.on').length,
    mode: document.querySelector('#modes .mode.active')?.dataset.mode || ''
  })`);
  console.log(`第 ${i} 次点击 →`, state);
}
ws.close();
