// 用 CDP 把页面真实走一遍：传图 → 写需求 → 出简报 → 生图 → 选图，最后截图。
// 用法：先起服务(8790)，再起 chrome --remote-debugging-port=9222，然后 node scripts/ui-drive.mjs
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const APP = process.env.APP || 'http://127.0.0.1:8790/';
const IMG = path.resolve(process.cwd(), 'data/products/apple.jpg');
const OUT = path.resolve(process.cwd(), 'out/ui-flow.png');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newTarget() {
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent(APP)}`, { method: 'PUT' });
  if (!res.ok) throw new Error(`创建标签页失败: ${res.status}`);
  return res.json();
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const waiters = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      return;
    }
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      if (waiters[i].method === msg.method) {
        waiters[i].resolve(msg.params);
        waiters.splice(i, 1);
      }
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const once = (method, timeout = 30000) =>
    new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`等待 ${method} 超时`)), timeout);
      waiters.push({ method, resolve: (p) => { clearTimeout(t); resolve(p); } });
    });
  return { ws, ready, send, once };
}

async function main() {
  const target = await newTarget();
  const cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 900,
    height: 1200,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await cdp.send('Page.navigate', { url: APP });
  await cdp.once('Page.loadEventFired');
  await sleep(1200);

  const evaluate = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result?.value;
  };

  const waitFor = async (expression, timeout = 60000) => {
    const t0 = Date.now();
    for (;;) {
      if (await evaluate(expression)) return true;
      if (Date.now() - t0 > timeout) throw new Error(`等待超时: ${expression}`);
      await sleep(700);
    }
  };

  // 1) 上传（等它真的解析完，别靠 sleep 猜）
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [IMG] });
  await waitFor("document.querySelector('#state-1')?.textContent === '已完成'", 60000);
  console.log('upload:', await evaluate("document.querySelector('#state-1').textContent"));

  // 2) 写需求
  await evaluate(`(() => {
    const d = document.querySelector('#demand');
    d.value = '苹果，放到餐厅木桌上，高端一点，把「现摘现发」写上';
    d.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#slogan').value = '现摘现发';
  })()`);
  await evaluate("document.querySelector('#btn-brief').click()");
  await waitFor("document.querySelector('#state-2')?.textContent === '已完成'", 90000);
  console.log('brief:', await evaluate("document.querySelector('#intent-mode')?.textContent || '—'"));

  // 3) 生图 + 等结果（不再有候选网格，出图即用）
  await evaluate("document.querySelector('#btn-generate').click()");
  await waitFor("Boolean(document.querySelector('#ai-result')?.src)", 120000);
  console.log('result: 已出图');
  console.log('state3:', await evaluate("document.querySelector('#state-3').textContent"));

  // 4) 打开装饰面板（可选步骤，点了才出）
  await evaluate("document.querySelector('#btn-open-decor').click()");
  await waitFor("document.querySelector('#decor-modal').open === true", 20000);
  await sleep(2500);
  console.log('modal:', await evaluate("document.querySelector('#decor-modal').open"));
  console.log('state4:', await evaluate("document.querySelector('#state-4').textContent"));

  // 5) 截图
  await evaluate('window.scrollTo(0, 0)');
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: 900, height: 2600, scale: 1 },
  });
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('screenshot:', OUT);
  cdp.ws.close();
}

main().catch((err) => {
  console.error('FAIL', err.message);
  process.exit(1);
});
