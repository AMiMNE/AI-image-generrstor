// 验证「换一批」是否真的轮换：点一次，对比前后 6 个标签
const DEBUG = process.env.CDP || 'http://127.0.0.1:9223';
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

function send(method, params = {}) {
  return new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
}

await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: APP });

for (let i = 0; i < 40; i += 1) {
  await new Promise((r) => setTimeout(r, 250));
  const ready = await evaluate(`Boolean(document.querySelector('#chips .chip'))`);
  if (ready) break;
}

const read = `Array.from(document.querySelectorAll('#chips .chip')).map(b=>b.textContent).join(' / ')`;
const before = await evaluate(read);
await evaluate(`document.querySelector('#btn-more-chips').click()`);
await new Promise((r) => setTimeout(r, 200));
const after = await evaluate(read);
const total = await evaluate(`document.querySelectorAll('#chips .chip').length`);
const btnVisible = await evaluate(`!document.querySelector('#btn-more-chips').hidden`);

console.log('显示数量:', total);
console.log('第一批  :', before);
console.log('换一批后:', after);
console.log('按钮可见:', btnVisible);
console.log('是否轮换:', before !== after ? 'YES' : 'NO');
ws.close();
