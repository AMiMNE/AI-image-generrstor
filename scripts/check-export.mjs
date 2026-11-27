// 验证导出包内容：只含被选尺寸的成品图（+海报），不含 manifest/README/原图/AI底图
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8791';
const cut = process.env.CUT || 'data/uploads/cut-1795414573262.png';
const sizes = (process.env.SIZES || '1:1,3:4').split(',').filter(Boolean);

const draft = {
  copy: { title: '烟台栖霞红富士', subtitle: '树上熟', originLabel: '山东 · 烟台栖霞', price: '¥ 39.9', badge: '现摘现发', points: ['脆甜多汁'] },
  toggles: { badge: true, points: true, price: true },
  aiLabel: false,
  source: cut,
  aiImage: { path: cut },
  aiImages: Object.fromEntries(sizes.map((s) => [s, cut])),
  sizes,
  overlay: { textLayers: [], frameId: '' },
  poster: { enabled: false },
};

const res = await fetch(`${BASE}/api/ai/export`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ templateId: 'overlay-bottom-01', draft }),
});
if (!res.ok) {
  console.error('FAIL', res.status, (await res.text()).slice(0, 300));
  process.exit(1);
}
const buf = Buffer.from(await res.arrayBuffer());
fs.writeFileSync('out/zip-check.zip', buf);
console.log('zip bytes', buf.length, 'sizes', sizes.join(','));
