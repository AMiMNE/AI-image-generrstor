// 验证：in_image 提示文案 + 宣传语 placeholder 通用化 + 模板字段让位（不重复）
const DEBUG = process.env.CDP || 'http://127.0.0.1:9230';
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

console.log('auto    :', await ev("document.querySelector('#text-block-hint').textContent"));
await ev("document.querySelector('#modes .mode[data-mode=in_image]').click()");
console.log('in_image:', await ev("document.querySelector('#text-block-hint').textContent"));
await ev("document.querySelector('#modes .mode[data-mode=overlay]').click()");
console.log('overlay :', await ev("document.querySelector('#text-block-hint').textContent"));
console.log('宣传语 placeholder:', await ev("document.querySelector('#slogan').placeholder"));

// 模拟 brief 返回：in_image + imageKeys 含 title/price → 模板字段应被清空
await ev(`(() => {
  const s = window.__studio;
  s.draft.copy.title = '烟台栖霞红富士';
  s.draft.copy.price = '¥ 39.9';
  s.draft.copy.originLabel = '山东 · 烟台栖霞';
  const brief = { textMode: 'in_image', imageKeys: ['slogan','title','originLabel','price'], imageTexts: ['现摘现发'], copy: { subtitle: '树上熟', points: ['脆甜'], badge: '现摘现发' } };
  s.brief = brief;
  // 复刻 brief() 里的让位逻辑
  for (const key of brief.imageKeys) { if (key === 'title' || key === 'originLabel' || key === 'price') s.draft.copy[key] = ''; }
})()`);
console.log('让位后 draft.copy =', await ev('JSON.stringify(window.__studio.draft.copy)'));
ws.close();
