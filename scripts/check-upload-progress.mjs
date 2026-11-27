// 验证上传也走进度弹窗：用 MutationObserver 记录弹窗是否出现过
import fs from 'node:fs';

const DEBUG = process.env.CDP || 'http://127.0.0.1:9352';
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
await send('DOM.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:8790/' });
for (let i = 0; i < 40; i += 1) {
  await wait(200);
  if (await ev('Boolean(window.__studio?.config)')) break;
}

// 看看 config 里有没有 upload 段
console.log('config.progress.upload =', await ev('JSON.stringify(window.__studio.config.ui?.progress?.upload || null)'));

// 装观察器：记录弹窗显示期间的时间线与文案
await ev(`(() => {
  window.__log = [];
  const modal = document.querySelector('#progress-modal');
  const t0 = Date.now();
  new MutationObserver(() => {
    window.__log.push({
      t: Date.now() - t0,
      hidden: modal.hidden,
      cls: modal.className,
      title: document.querySelector('#progress-title').textContent,
      step: document.querySelector('#progress-step').textContent,
      pct: document.querySelector('#progress-pct').textContent,
    });
  }).observe(modal, { attributes: true, attributeFilter: ['hidden', 'class'] });
  const stepEl = document.querySelector('#progress-step');
  new MutationObserver(() => {
    window.__log.push({ t: Date.now() - t0, step: stepEl.textContent, pct: document.querySelector('#progress-pct').textContent, text: true });
  }).observe(stepEl, { childList: true, characterData: true, subtree: true });
  return true;
})()`);

// 用真实文件输入上传
const doc = await send('DOM.getDocument');
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#file' });
const filePath = 'D:\\FarmSmartPlugin\\ai-studio\\data\\uploads\\' + fs.readdirSync('data/uploads').filter((f) => /^orig-.*\.(jpg|jpeg|png)$/i.test(f)).sort().pop();
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [filePath] });
console.log('上传文件:', filePath.split('\\').pop());

// 等上传完成（第 1 步状态变「已完成」或 sourceState 出现）
for (let i = 0; i < 80; i += 1) {
  await wait(250);
  if (await ev("Boolean(window.__studio.source)")) break;
}
await wait(2600); // 等进度补满 → 切换完成文案 → 停留 → 淡出

const log = await ev('JSON.stringify(window.__log.slice(-8))');
console.log('收尾片段:', log);
console.log('事件总数:', await ev('window.__log.length'));
console.log('最终 hidden:', await ev("document.querySelector('#progress-modal').hidden"));
console.log('上传结果 source:', await ev('window.__studio.source'));
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('out/upload-progress.png', Buffer.from(shot.result.data, 'base64'));
console.log('异常:', errors.length ? errors : '无 ✅');
ws.close();
