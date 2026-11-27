// 验证「信息区厚度 / 文字大小」两个系数：底部版 + 左侧版各出三档，比较画面与告警
import fs from 'node:fs';
import crypto from 'node:crypto';

const base = 'data/ai/jobs/ai-mwwv5ltg-52718b/1x1.png';
const copy = {
  title: '富硒西瓜',
  originLabel: '宁夏 · 中卫',
  price: '¥ 39.9',
  subtitle: '沙地直发 · 现摘现发',
  points: ['脆甜多汁，果肉细密', '坏果包赔，坏一赔二'],
  badge: '现摘现发',
};

const draft = (panelScale, textScale) => ({
  copy,
  toggles: { badge: true, points: true, price: true },
  aiLabel: false,
  source: base,
  aiImage: { path: base, provider: 'mock', model: 'mock', seed: 1 },
  aiImages: {},
  sizes: ['1:1'],
  overlay: { textLayers: [], frameId: null },
  layout: { panelScale, textScale },
});

const md5 = (b) => crypto.createHash('md5').update(b).digest('hex').slice(0, 8);

async function shot(tpl, tag, panelScale, textScale) {
  const res = await fetch('http://127.0.0.1:8790/api/ai/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId: tpl, size: '1:1', draft: draft(panelScale, textScale) }),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const file = `out/layout-${tpl}-${tag}.png`;
  fs.writeFileSync(file, buf);
  const warn = decodeURIComponent(res.headers.get('x-warnings') || '');
  console.log(`${tpl} panel=${panelScale} text=${textScale} → ${md5(buf)} ${warn ? '| ' + warn : ''}`);
  return md5(buf);
}

for (const tpl of ['overlay-bottom-01', 'overlay-left-01']) {
  const a = await shot(tpl, 'p070', 0.7, 1);
  const b = await shot(tpl, 'p100', 1, 1);
  const c = await shot(tpl, 'p130', 1.3, 1);
  console.log(`  ${tpl} 三档是否都不同: ${new Set([a, b, c]).size === 3 ? '✅' : '❌'}`);
}

// 文字放大到 1.4，检查有没有截断告警
await shot('overlay-bottom-01', 't140', 1, 1.4);
await shot('overlay-bottom-01', 't080', 1, 0.8);
