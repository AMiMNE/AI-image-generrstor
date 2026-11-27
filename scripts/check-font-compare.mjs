// 同一句字，三种字体并排，看差异
import fs from 'node:fs';

const base = 'data/ai/jobs/ai-mwwv5ltg-52718b/1x1.png';
const line = (id, text, y, fontFamily, extra = {}) => ({
  id,
  text,
  styleId: 'hand-white',
  x: 0.56,
  y,
  w: 0.36,
  fontFamily,
  size: 40,
  color: '#FFFFFF',
  bg: 'rgba(10, 20, 14, 0.55)',
  ...extra,
});

const draft = {
  copy: { title: '富硒西瓜', originLabel: '宁夏 · 中卫', price: '¥ 39.9', subtitle: '沙地直发', points: ['脆甜多汁'], badge: '现摘现发' },
  toggles: { badge: true, points: true, price: true },
  aiLabel: false,
  source: base,
  aiImage: { path: base, provider: 'mock', model: 'mock', seed: 1 },
  aiImages: {},
  sizes: ['1:1'],
  overlay: {
    textLayers: [
      line('t1', '默认 黑体', 0.04, 'CJK'),
      line('t2', '楷体 现摘现发', 0.15, 'kai', { color: '#F2B441' }),
      line('t3', '行楷 现摘现发', 0.27, 'xingkai', { border: { width: 3, color: '#F2B441' }, bg: 'rgba(10,20,14,0.15)' }),
    ],
    frameId: null,
  },
};

const res = await fetch('http://127.0.0.1:8790/api/ai/preview', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ templateId: 'overlay-clean-01', size: '1:1', draft }),
});
console.log('status', res.status, '| warn', decodeURIComponent(res.headers.get('x-warnings') || ''));
if (res.ok) {
  fs.writeFileSync('out/font-compare.png', Buffer.from(await res.arrayBuffer()));
  console.log('已存 out/font-compare.png');
} else {
  console.log((await res.text()).slice(0, 300));
}
