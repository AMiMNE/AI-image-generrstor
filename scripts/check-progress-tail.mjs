// 观察进度弹窗收尾：是否补到 100% 再淡出
import path from 'node:path';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9260';
const APP = process.env.APP || 'http://127.0.0.1:8792/';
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
    await new Promise((r) => setTimeout(r, 100));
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
await waitFor("document.querySelector('#state-1').textContent === '已完成'");

async function record(label, trigger, stopExpr, timeout = 120000) {
  const samples = [];
  const t0 = Date.now();
  await ev(trigger);
  while (Date.now() - t0 < timeout) {
    const s = await ev(`JSON.stringify({
      hidden: document.querySelector('#progress-modal').hidden,
      leaving: document.querySelector('#progress-modal').classList.contains('is-leaving'),
      pct: document.querySelector('#progress-pct').textContent,
      step: document.querySelector('#progress-step').textContent
    })`);
    samples.push({ t: Date.now() - t0, ...JSON.parse(s) });
    if (await ev(stopExpr)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  // 只打印尾部 12 条
  console.log(`\n=== ${label}（共 ${samples.length} 个采样）===`);
  for (const x of samples.slice(-14)) {
    console.log(`  t=${String(x.t).padStart(5)}ms hidden=${x.hidden ? 'Y' : 'N'} leaving=${x.leaving ? 'Y' : 'N'} ${x.pct} ${x.step}`);
  }
}

await ev("document.querySelector('#demand').value='苹果，放到餐厅桌上'");
await ev("document.querySelector('#demand').dispatchEvent(new Event('input'))");
await record(
  'brief 收尾',
  "document.querySelector('#btn-brief').click()",
  "document.querySelector('#progress-modal').hidden === true && Boolean(window.__studio.brief)",
);

await record(
  '生图收尾（mock）',
  "document.querySelector('#btn-generate').click()",
  "document.querySelector('#progress-modal').hidden === true && Boolean(window.__studio.job)",
  180000,
);
ws.close();
