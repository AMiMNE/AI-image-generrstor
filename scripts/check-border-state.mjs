// 复现边框问题：不传 border / width=0 / width=6 三种情况各出一张
import fs from 'node:fs';
import crypto from 'node:crypto';

const base = 'data/ai/jobs/ai-mwwv5ltg-52718b/1x1.png';
const mk = (id, y, extra) => ({
  id,
  text: '当季鲜果',
  styleId: 'hand-white',
  x: 0.52,
  y,
  w: 0.36,
  size: 40,
  color: '#FFFFFF',
  bg: 'rgba(10, 20, 14, 0.6)',
  ...extra,
});

const draft = (layers) => ({
  copy: { title: '富硒西瓜', originLabel: '宁夏 · 中卫', price: '¥ 39.9', subtitle: '', points: [], badge: '' },
  toggles: { badge: true, points: true, price: true },
  aiLabel: false,
  source: base,
  aiImage: { path: base, provider: 'mock', model: 'mock', seed: 1 },
  aiImages: {},
  sizes: ['1:1'],
  overlay: { textLayers: layers, frameId: null },
});

async function shot(tag, layers) {
  const res = await fetch('http://127.0.0.1:8790/api/ai/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId: 'overlay-clean-01', size: '1:1', draft: draft(layers) }),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(`out/border-${tag}.png`, buf);
  const md5 = crypto.createHash('md5').update(buf).digest('hex').slice(0, 8);
  console.log(`${tag}: ${md5}  ${decodeURIComponent(res.headers.get('x-warnings') || '')}`);
  return md5;
}

const a = await shot('none', [mk('t1', 0.05, {})]);
const b = await shot('zero', [mk('t1', 0.05, { border: { width: 0, color: '#F2B441' } })]);
const c = await shot('six', [mk('t1', 0.05, { border: { width: 6, color: '#F2B441' } })]);
console.log('不传 vs width=0 是否一致:', a === b ? '一致 ✅（说明 0 等于无边框）' : '不一致 ❌');
console.log('width=0 vs width=6 是否不同:', b !== c ? '不同 ✅' : '相同 ❌');
