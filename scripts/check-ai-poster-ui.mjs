// 在 mock 实例上走一遍：上传 → 需求 → 简报 → 勾海报 → 生成 → 看海报预览
import path from 'node:path';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9240';
const APP = process.env.APP || 'http://127.0.0.1:8791/';
const IMG = path.resolve('data/products/apple.jpg');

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
async function waitFor(expr, timeout = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await ev(expr)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Page.navigate', { url: APP });
await waitFor('Boolean(window.__studio)');

const doc = await send('DOM.getDocument');
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [IMG] });
console.log('上传完成:', await waitFor("document.querySelector('#state-1').textContent === '已完成'"));

await ev("document.querySelector('#demand').value = '苹果，放到餐厅桌上，高端一点，把「现摘现发」写上'");
await ev("document.querySelector('#demand').dispatchEvent(new Event('input'))");
await ev("document.querySelector('#btn-brief').click()");
console.log('简报完成:', await waitFor("Boolean(window.__studio.brief)"));

await ev("document.querySelector('#poster-toggle').click()");
await new Promise((r) => setTimeout(r, 500));
console.log('海报面板是否隐藏:', await ev("document.querySelector('#poster-panel').hidden"));
console.log('posterEnabled:', await ev('window.__studio.posterEnabled'));

await ev("document.querySelector('#btn-generate').click()");
const done = await waitFor("!document.querySelector('#poster-block').hidden", 120000);
console.log('海报预览出现:', done);
console.log('海报图 src:', await ev("document.querySelector('#poster-preview')?.getAttribute('src')"));
console.log('候选图数量（应不含海报）:', await ev('window.__studio.candidates.length'));
console.log('draft.poster:', await ev('JSON.stringify(window.__studio.draft.poster)'));
ws.close();
