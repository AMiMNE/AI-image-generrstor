// 验证「生图之后还能改什么」：改文案/加字/换边框是否真的重新合成，而底图像素是否原封不动
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const API = 'http://127.0.0.1:8790';
const jobsRoot = 'data/ai/jobs';

// 找一个现成的任务图
const jobDirs = fs
  .readdirSync(jobsRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => ({ id: d.name, mtime: fs.statSync(path.join(jobsRoot, d.name)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime);

let base = null;
for (const j of jobDirs) {
  const dir = path.join(jobsRoot, j.id);
  const imgs = fs.readdirSync(dir).filter((f) => /\.(png|jpg|jpeg)$/i.test(f));
  if (imgs.length) {
    base = { job: j.id, file: path.join(dir, imgs[0]) };
    break;
  }
}
if (!base) {
  console.log('没有可用的任务图，先跑一次生成再测');
  process.exit(1);
}

const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
const before = md5(base.file);
console.log('底图:', base.file, '\nmd5(前):', before);

const draftBase = {
  copy: { title: '富硒西瓜', originLabel: '宁夏 · 中卫', price: '¥ 39.9', subtitle: '', points: [], badge: '' },
  toggles: { badge: true, points: true, price: true },
  aiLabel: false,
  source: 'data/uploads/cut-test.png',
  aiImage: { path: base.file.replace(/\\/g, '/'), provider: 'mock', model: 'mock-scene-v1', seed: 1 },
  aiImages: {},
  sizes: ['1:1'],
  overlay: { textLayers: [], frameId: null },
};

async function preview(label, draft, templateId = 'overlay-bottom-01', size = '1:1') {
  const res = await fetch(`${API}/api/ai/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId, size, draft }),
  });
  if (!res.ok) {
    console.log(`${label}: HTTP ${res.status}`, (await res.text()).slice(0, 120));
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const file = `out/boundary-${label}.png`;
  fs.writeFileSync(file, buf);
  console.log(`${label}: ${buf.length} bytes → ${file}  warnings=${decodeURIComponent(res.headers.get('X-warnings') || '')}`);
  return crypto.createHash('md5').update(buf).digest('hex');
}

const a = await preview('price-39', draftBase);
const b = await preview(
  'price-88',
  { ...draftBase, copy: { ...draftBase.copy, price: '¥ 88.8' } },
);
console.log('改价格后画面是否变化:', a && b && a !== b ? '变了 ✅' : '没变 ❌');

const c = await preview('addtext', {
  ...draftBase,
  overlay: {
    textLayers: [{ id: 't1', text: '当季鲜果', styleId: 'hand-white', x: 0.5, y: 0.06, w: 0.34 }],
    frameId: null,
  },
});
console.log('加一层文字后画面是否变化:', a && c && a !== c ? '变了 ✅' : '没变 ❌');

const d = await preview('clean-template', draftBase, 'overlay-clean-01');
console.log('换「无文案框」模板是否变化:', a && d && a !== d ? '变了 ✅' : '没变 ❌');

// 把 copy 全清空：overlay 模式下字应该全消失
const e = await preview('empty-copy', {
  ...draftBase,
  copy: { title: '', originLabel: '', price: '', subtitle: '', points: [], badge: '' },
});
console.log('清空 copy 与原始画面是否不同:', a && e && a !== e ? '不同（说明字是模板画的，能擦掉）✅' : '相同 ❌');

const after = md5(base.file);
console.log('\nmd5(后):', after);
console.log('底图像素是否被改动:', before === after ? '没变 ✅（说明改字不会动底图）' : '被改了 ❌');
