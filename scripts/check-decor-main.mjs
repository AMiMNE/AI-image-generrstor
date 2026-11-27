// 主页面装饰弹窗回归：不生成图，直接注入一张已有底图，验证预览能出
import fs from 'node:fs';

const DEBUG = 'http://127.0.0.1:9282';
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
await send('Page.navigate', { url: 'http://127.0.0.1:8790/' });
for (let i = 0; i < 40; i += 1) {
  await wait(200);
  if (await ev('Boolean(window.__studio?.config)')) break;
}

// 借一张已生成的作业图当底图（不触发生成）
const samples = await (await fetch('http://127.0.0.1:8790/api/ai/samples')).json();
const job = samples.data.find((s) => s.kind === 'job') || samples.data[0];
await ev(`(() => {
  const st = window.__studio;
  st.draft.aiImage = { path: '${job.path}', provider: 'mock', model: 'mock-scene-v1', seed: 1 };
  st.draft.aiImages = { '1:1': '${job.path}' };
  st.draft.sizes = ['1:1'];
  st.sourceUrl = '/${job.path}';
  st.draft.copy = { title: '富硒西瓜', originLabel: '宁夏 · 中卫', price: '¥ 39.9', subtitle: '沙地直发', points: ['脆甜多汁'], badge: '现摘现发' };
  return true;
})()`);

await ev("document.querySelector('#btn-open-decor').click()");
await wait(2500);
console.log('模态预览出图:', await ev("document.querySelector('#canvas').classList.contains('has-preview')"));
console.log('渲染耗时:', await ev("document.querySelector('#render-meta').textContent"));
console.log('热区/图层:', await ev("document.querySelectorAll('#overlay-layer .text-proxy').length"));

// 在弹窗里切换模板 + 关价格，看是否重排
const before = await ev("document.querySelector('#preview').src");
await ev(`(() => {
  const sel = document.querySelector('#template-select');
  sel.value = 'overlay-clean-01';
  sel.dispatchEvent(new Event('change'));
})()`);
await wait(1200);
const after = await ev("document.querySelector('#preview').src");
console.log('弹窗内换模板后图变了:', before !== after);

const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/decor-main-modal.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
