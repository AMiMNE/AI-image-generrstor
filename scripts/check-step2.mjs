// 验证海报面板：未勾选时隐藏，勾选后出现且文案说明「只用于海报」
const DEBUG = process.env.CDP || 'http://127.0.0.1:9224';
const APP = process.env.APP || 'http://127.0.0.1:8790/';

const list = await (await fetch(`${DEBUG}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
};

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: APP });
for (let i = 0; i < 40; i += 1) {
  await new Promise((r) => setTimeout(r, 250));
  if (await evaluate(`Boolean(document.querySelector('#poster-toggle'))`)) break;
}

const before = await evaluate(`document.querySelector('#poster-panel').hidden`);
await evaluate(`document.querySelector('#poster-toggle').click()`);
await new Promise((r) => setTimeout(r, 400));
const after = await evaluate(`document.querySelector('#poster-panel').hidden`);
const head = await evaluate(`document.querySelector('.poster-panel-head').innerText.replace(/\\n/g,' / ')`);
const labels = await evaluate(`Array.from(document.querySelectorAll('.poster-fields .field')).map(l=>l.textContent.trim().slice(0,10)).join(' | ')`);
const moreTitle = await evaluate(`document.querySelector('.more > summary').textContent.trim()`);
const order = await evaluate(`Array.from(document.querySelectorAll('#step-2 .step-body > *')).map(n=>n.className||n.tagName).join(' > ')`);

console.log('海报面板初始隐藏:', before);
console.log('勾选后隐藏:', after);
console.log('面板标题:', head);
console.log('字段:', labels);
console.log('折叠块标题:', moreTitle);
console.log('第2步元素顺序:', order);
ws.close();
